-- Triggrr Batch 1 OAuth, workflow token and usage-reservation hardening.
-- Apply AFTER 202612150001_batch1_core.sql.

-- OAuth state is bound to one user, organization, service and encrypted PKCE verifier.
alter table public.oauth_attempts
  add column if not exists integration_kind text,
  add column if not exists service_slug text,
  add column if not exists code_verifier_ciphertext text;

create index if not exists idx_oauth_attempts_expiry
  on public.oauth_attempts(expires_at);

-- Do not create duplicate active account connections for the same org/provider/account.
create unique index if not exists idx_integration_connections_org_provider_email
  on public.integration_connections(organization_id, provider, lower(account_email))
  where account_email is not null;

-- n8n receives an opaque per-deployment token. Only its SHA-256 hash is stored.
alter table public.automation_deployments
  add column if not exists workflow_token_hash text,
  add column if not exists workflow_token_prefix text;

alter table public.integration_connections
  add column if not exists account_label text;

create unique index if not exists idx_slack_workspace_unique
  on public.integration_connections(organization_id, account_label)
  where provider = 'slack_chat' and account_label is not null;

create unique index if not exists idx_automation_workflow_token_hash
  on public.automation_deployments(workflow_token_hash)
  where workflow_token_hash is not null;

-- Reservations expire so abandoned n8n executions do not consume quota forever.
alter table public.usage_reservations
  add column if not exists expires_at timestamptz not null default (now() + interval '2 hours');

create index if not exists idx_usage_reservations_service_expiry
  on public.usage_reservations(client_service_id, status, expires_at);

-- Actual OAuth tokens are Fernet-encrypted by FastAPI before storage.
-- The encryption key exists only in the FastAPI environment.
create table if not exists public.integration_secrets (
  integration_connection_id uuid primary key
    references public.integration_connections(id) on delete cascade,
  access_token_ciphertext text not null,
  refresh_token_ciphertext text,
  access_token_expires_at timestamptz not null,
  token_type text not null default 'Bearer',
  updated_at timestamptz not null default now()
);

create table if not exists public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  actor_user_id uuid references auth.users(id) on delete set null,
  action text not null,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_audit_logs_org_created
  on public.audit_logs(organization_id, created_at desc);

alter table public.integration_secrets enable row level security;
alter table public.audit_logs enable row level security;

-- Browsers and signed-in users cannot read OAuth secrets, OAuth state or workflow-token hashes.
revoke all on public.integration_secrets from anon, authenticated;
revoke all on public.oauth_attempts from anon, authenticated;
revoke all on public.audit_logs from anon, authenticated;

-- Replace table-wide deployment SELECT with safe column-level access.
revoke all on public.automation_deployments from anon, authenticated;
grant select (
  id,
  organization_id,
  client_service_id,
  n8n_workflow_id,
  status,
  deployed_at,
  created_at,
  updated_at
) on public.automation_deployments to authenticated;

grant usage on schema public to service_role;
grant all privileges on public.integration_secrets to service_role;
grant all privileges on public.audit_logs to service_role;
grant all privileges on public.oauth_attempts to service_role;
grant all privileges on public.automation_deployments to service_role;

-- Recreate atomic execution authorization with stale-reservation cleanup.
create or replace function public.authorize_service_execution(
  p_organization_id uuid,
  p_service_slug text,
  p_idempotency_key text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_service public.client_services%rowtype;
  v_reservation public.usage_reservations%rowtype;
  v_expired_count integer := 0;
begin
  if p_idempotency_key is null or length(trim(p_idempotency_key)) < 8 then
    return jsonb_build_object('allowed', false, 'reason', 'INVALID_IDEMPOTENCY_KEY');
  end if;

  select cs.* into v_service
  from public.client_services cs
  join public.services s on s.id = cs.service_id
  join public.organizations o on o.id = cs.organization_id
  where cs.organization_id = p_organization_id
    and s.slug = p_service_slug
    and o.status = 'active'
  for update of cs;

  if not found then
    return jsonb_build_object('allowed', false, 'reason', 'SERVICE_OR_ORGANIZATION_NOT_ACTIVE');
  end if;

  update public.usage_reservations
  set status = 'released', completed_at = now()
  where client_service_id = v_service.id
    and status = 'reserved'
    and expires_at <= now();
  get diagnostics v_expired_count = row_count;

  if v_expired_count > 0 then
    update public.client_services
    set usage_reserved = greatest(usage_reserved - v_expired_count, 0),
        updated_at = now()
    where id = v_service.id;
    v_service.usage_reserved := greatest(v_service.usage_reserved - v_expired_count, 0);
  end if;

  select * into v_reservation
  from public.usage_reservations
  where organization_id = p_organization_id
    and client_service_id = v_service.id
    and idempotency_key = p_idempotency_key;

  if found then
    return jsonb_build_object(
      'allowed', v_reservation.status = 'reserved' and v_reservation.expires_at > now(),
      'reason', case
        when v_reservation.status = 'committed' then 'ALREADY_COMMITTED'
        when v_reservation.status = 'released' then 'RESERVATION_RELEASED'
        when v_reservation.expires_at <= now() then 'RESERVATION_EXPIRED'
        else 'IDEMPOTENT_RETRY'
      end,
      'reservation_id', v_reservation.id,
      'reservation_status', v_reservation.status
    );
  end if;

  if v_service.status not in ('active', 'trialing') then
    return jsonb_build_object('allowed', false, 'reason', 'SERVICE_INACTIVE');
  end if;

  if v_service.status = 'trialing' and
     (v_service.trial_ends_at is null or v_service.trial_ends_at <= now()) then
    update public.client_services
    set status = 'expired', updated_at = now()
    where id = v_service.id;
    return jsonb_build_object('allowed', false, 'reason', 'TRIAL_EXPIRED');
  end if;

  if v_service.usage_limit is not null and
     (v_service.usage_count + v_service.usage_reserved) >= v_service.usage_limit then
    return jsonb_build_object('allowed', false, 'reason', 'USAGE_LIMIT_REACHED');
  end if;

  update public.client_services
  set usage_reserved = usage_reserved + 1, updated_at = now()
  where id = v_service.id;

  insert into public.usage_reservations (
    organization_id, client_service_id, idempotency_key, expires_at
  ) values (
    p_organization_id, v_service.id, p_idempotency_key, now() + interval '2 hours'
  )
  returning * into v_reservation;

  return jsonb_build_object(
    'allowed', true,
    'reason', 'AUTHORIZED',
    'reservation_id', v_reservation.id,
    'reservation_status', v_reservation.status,
    'expires_at', v_reservation.expires_at
  );
exception
  when unique_violation then
    select * into v_reservation
    from public.usage_reservations
    where organization_id = p_organization_id
      and client_service_id = v_service.id
      and idempotency_key = p_idempotency_key;
    return jsonb_build_object(
      'allowed', v_reservation.status = 'reserved' and v_reservation.expires_at > now(),
      'reason', 'IDEMPOTENT_RETRY',
      'reservation_id', v_reservation.id,
      'reservation_status', v_reservation.status
    );
end;
$$;

create or replace function public.commit_service_usage(p_reservation_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_reservation public.usage_reservations%rowtype;
begin
  select * into v_reservation
  from public.usage_reservations
  where id = p_reservation_id
  for update;

  if not found then
    return jsonb_build_object('success', false, 'reason', 'RESERVATION_NOT_FOUND');
  end if;

  if v_reservation.status = 'committed' then
    return jsonb_build_object('success', true, 'reason', 'ALREADY_COMMITTED');
  end if;

  if v_reservation.status <> 'reserved' then
    return jsonb_build_object('success', false, 'reason', 'RESERVATION_NOT_ACTIVE');
  end if;

  if v_reservation.expires_at <= now() then
    update public.client_services
    set usage_reserved = greatest(usage_reserved - 1, 0), updated_at = now()
    where id = v_reservation.client_service_id;
    update public.usage_reservations
    set status = 'released', completed_at = now()
    where id = p_reservation_id;
    return jsonb_build_object('success', false, 'reason', 'RESERVATION_EXPIRED');
  end if;

  update public.client_services
  set usage_reserved = greatest(usage_reserved - 1, 0),
      usage_count = usage_count + 1,
      updated_at = now()
  where id = v_reservation.client_service_id;

  update public.usage_reservations
  set status = 'committed', completed_at = now()
  where id = p_reservation_id;

  insert into public.usage_events (
    organization_id, client_service_id, reservation_id, event_type, outcome
  ) values (
    v_reservation.organization_id,
    v_reservation.client_service_id,
    v_reservation.id,
    'workflow_execution',
    'success'
  )
  on conflict (reservation_id) do nothing;

  return jsonb_build_object('success', true, 'reason', 'COMMITTED');
end;
$$;

create or replace function public.release_service_usage(p_reservation_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_reservation public.usage_reservations%rowtype;
begin
  select * into v_reservation
  from public.usage_reservations
  where id = p_reservation_id
  for update;

  if not found then
    return jsonb_build_object('success', false, 'reason', 'RESERVATION_NOT_FOUND');
  end if;

  if v_reservation.status = 'released' then
    return jsonb_build_object('success', true, 'reason', 'ALREADY_RELEASED');
  end if;

  if v_reservation.status <> 'reserved' then
    return jsonb_build_object('success', false, 'reason', 'RESERVATION_NOT_ACTIVE');
  end if;

  update public.client_services
  set usage_reserved = greatest(usage_reserved - 1, 0), updated_at = now()
  where id = v_reservation.client_service_id;

  update public.usage_reservations
  set status = 'released', completed_at = now()
  where id = p_reservation_id;

  return jsonb_build_object('success', true, 'reason', 'RELEASED');
end;
$$;

revoke all on function public.authorize_service_execution(uuid, text, text) from public, anon, authenticated;
revoke all on function public.commit_service_usage(uuid) from public, anon, authenticated;
revoke all on function public.release_service_usage(uuid) from public, anon, authenticated;
grant execute on function public.authorize_service_execution(uuid, text, text) to service_role;
grant execute on function public.commit_service_usage(uuid) to service_role;
grant execute on function public.release_service_usage(uuid) to service_role;
