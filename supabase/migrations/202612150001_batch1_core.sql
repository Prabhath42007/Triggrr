-- Triggrr Batch 1 core schema. Run once in Supabase SQL Editor.
-- OAuth tokens are NOT stored in these application tables.

create extension if not exists pgcrypto;

create table if not exists public.organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  slug text not null unique,
  status text not null default 'active' check (status in ('active', 'suspended', 'closed')),
  created_at timestamptz not null default now()
);

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text,
  full_name text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.organization_members (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null default 'member' check (role in ('owner', 'admin', 'member')),
  created_at timestamptz not null default now(),
  unique (organization_id, user_id)
);

create table if not exists public.services (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  name text not null,
  description text,
  is_available boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.client_services (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  service_id uuid not null references public.services(id),
  status text not null default 'trialing'
    check (status in ('trialing', 'active', 'suspended', 'expired', 'cancelled')),
  trial_started_at timestamptz,
  trial_ends_at timestamptz,
  usage_limit bigint,
  usage_count bigint not null default 0 check (usage_count >= 0),
  usage_reserved bigint not null default 0 check (usage_reserved >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, service_id)
);

create table if not exists public.integration_connections (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  provider text not null,
  account_email text,
  status text not null default 'pending'
    check (status in ('pending', 'connected', 'reauthorization_required', 'revoked', 'error')),
  granted_scopes text[] not null default '{}',
  n8n_credential_id text,
  connected_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.automation_deployments (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  client_service_id uuid not null references public.client_services(id) on delete cascade,
  n8n_workflow_id text,
  status text not null default 'pending'
    check (status in ('pending', 'active', 'paused', 'error', 'retired')),
  deployed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (client_service_id)
);

create table if not exists public.usage_reservations (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  client_service_id uuid not null references public.client_services(id) on delete cascade,
  idempotency_key text not null,
  status text not null default 'reserved'
    check (status in ('reserved', 'committed', 'released')),
  created_at timestamptz not null default now(),
  completed_at timestamptz,
  unique (organization_id, client_service_id, idempotency_key)
);

create table if not exists public.usage_events (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  client_service_id uuid not null references public.client_services(id) on delete cascade,
  reservation_id uuid unique references public.usage_reservations(id),
  event_type text not null default 'workflow_execution',
  outcome text not null default 'success' check (outcome in ('success', 'failure')),
  quantity bigint not null default 1 check (quantity > 0),
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.oauth_attempts (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  provider text not null,
  state_hash text not null unique,
  requested_scopes text[] not null default '{}',
  expires_at timestamptz not null,
  consumed_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_org_members_user on public.organization_members(user_id);
create index if not exists idx_client_services_org on public.client_services(organization_id);
create index if not exists idx_integrations_org on public.integration_connections(organization_id);
create index if not exists idx_deployments_org on public.automation_deployments(organization_id);
create index if not exists idx_usage_events_org_created on public.usage_events(organization_id, created_at desc);
create index if not exists idx_usage_reservations_org on public.usage_reservations(organization_id, status);

create or replace function public.handle_new_triggrr_user()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  insert into public.profiles (id, email, full_name)
  values (
    new.id, new.email,
    coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name')
  )
  on conflict (id) do update
    set email = excluded.email,
        full_name = excluded.full_name,
        updated_at = now();
  return new;
end;
$$;

revoke all on function public.handle_new_triggrr_user() from public;
drop trigger if exists on_auth_user_created_triggrr on auth.users;
create trigger on_auth_user_created_triggrr
after insert or update on auth.users
for each row execute procedure public.handle_new_triggrr_user();

create or replace function public.is_triggrr_org_member(target_org uuid)
returns boolean language sql stable security definer set search_path = public
as $$
  select exists (
    select 1
    from public.organization_members m
    join public.organizations o on o.id = m.organization_id
    where m.organization_id = target_org
      and m.user_id = auth.uid()
      and o.status = 'active'
  );
$$;

revoke all on function public.is_triggrr_org_member(uuid) from public;
grant execute on function public.is_triggrr_org_member(uuid) to authenticated;

alter table public.organizations enable row level security;
alter table public.profiles enable row level security;
alter table public.organization_members enable row level security;
alter table public.services enable row level security;
alter table public.client_services enable row level security;
alter table public.integration_connections enable row level security;
alter table public.automation_deployments enable row level security;
alter table public.usage_reservations enable row level security;
alter table public.usage_events enable row level security;
alter table public.oauth_attempts enable row level security;

grant select on public.organizations to authenticated;
grant select, update on public.profiles to authenticated;
grant select on public.organization_members to authenticated;
grant select on public.services to authenticated;
grant select on public.client_services to authenticated;
grant select on public.integration_connections to authenticated;
grant select on public.automation_deployments to authenticated;
grant select on public.usage_events to authenticated;
grant usage on schema public to service_role;
grant all privileges on all tables in schema public to service_role;
grant all privileges on all sequences in schema public to service_role;

create policy "members can read their organizations"
on public.organizations for select to authenticated
using (public.is_triggrr_org_member(id));

create policy "users can read their own profile"
on public.profiles for select to authenticated
using (id = auth.uid());

create policy "users can update their own profile"
on public.profiles for update to authenticated
using (id = auth.uid())
with check (id = auth.uid());

create policy "members can read organization membership"
on public.organization_members for select to authenticated
using (user_id = auth.uid() or public.is_triggrr_org_member(organization_id));

create policy "authenticated users can read service catalog"
on public.services for select to authenticated
using (is_available = true);

create policy "members can read client services"
on public.client_services for select to authenticated
using (public.is_triggrr_org_member(organization_id));

create policy "members can read their integrations"
on public.integration_connections for select to authenticated
using (public.is_triggrr_org_member(organization_id));

create policy "members can read their workflow deployments"
on public.automation_deployments for select to authenticated
using (public.is_triggrr_org_member(organization_id));

create policy "members can read their usage events"
on public.usage_events for select to authenticated
using (public.is_triggrr_org_member(organization_id));

-- Internal-only reservation functions. Backend authenticates with the server secret key.
create or replace function public.authorize_service_execution(
  p_organization_id uuid,
  p_service_slug text,
  p_idempotency_key text
)
returns jsonb language plpgsql security definer set search_path = public
as $$
declare
  v_service public.client_services%rowtype;
  v_reservation public.usage_reservations%rowtype;
begin
  if p_idempotency_key is null or length(trim(p_idempotency_key)) < 8 then
    return jsonb_build_object('allowed', false, 'reason', 'INVALID_IDEMPOTENCY_KEY');
  end if;

  select cs.* into v_service
  from public.client_services cs
  join public.services s on s.id = cs.service_id
  where cs.organization_id = p_organization_id
    and s.slug = p_service_slug
  for update of cs;

  if not found then
    return jsonb_build_object('allowed', false, 'reason', 'SERVICE_NOT_ASSIGNED');
  end if;

  select * into v_reservation
  from public.usage_reservations
  where organization_id = p_organization_id
    and client_service_id = v_service.id
    and idempotency_key = p_idempotency_key;

  if found then
    return jsonb_build_object(
      'allowed', v_reservation.status in ('reserved', 'committed'),
      'reason', case when v_reservation.status = 'released' then 'RESERVATION_RELEASED' else 'IDEMPOTENT_RETRY' end,
      'reservation_id', v_reservation.id,
      'reservation_status', v_reservation.status
    );
  end if;

  if v_service.status not in ('active', 'trialing') then
    return jsonb_build_object('allowed', false, 'reason', 'SERVICE_INACTIVE');
  end if;

  if v_service.status = 'trialing' and
     (v_service.trial_ends_at is null or v_service.trial_ends_at <= now()) then
    update public.client_services set status = 'expired', updated_at = now()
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

  insert into public.usage_reservations (organization_id, client_service_id, idempotency_key)
  values (p_organization_id, v_service.id, p_idempotency_key)
  returning * into v_reservation;

  return jsonb_build_object(
    'allowed', true, 'reason', 'AUTHORIZED',
    'reservation_id', v_reservation.id,
    'reservation_status', v_reservation.status
  );
exception
  when unique_violation then
    select * into v_reservation
    from public.usage_reservations
    where organization_id = p_organization_id
      and client_service_id = v_service.id
      and idempotency_key = p_idempotency_key;
    return jsonb_build_object(
      'allowed', v_reservation.status in ('reserved', 'committed'),
      'reason', 'IDEMPOTENT_RETRY',
      'reservation_id', v_reservation.id,
      'reservation_status', v_reservation.status
    );
end;
$$;

create or replace function public.commit_service_usage(p_reservation_id uuid)
returns jsonb language plpgsql security definer set search_path = public
as $$
declare
  v_reservation public.usage_reservations%rowtype;
begin
  select * into v_reservation
  from public.usage_reservations
  where id = p_reservation_id
  for update;

  if not found then return jsonb_build_object('success', false, 'reason', 'RESERVATION_NOT_FOUND'); end if;
  if v_reservation.status = 'committed' then return jsonb_build_object('success', true, 'reason', 'ALREADY_COMMITTED'); end if;
  if v_reservation.status <> 'reserved' then return jsonb_build_object('success', false, 'reason', 'RESERVATION_NOT_ACTIVE'); end if;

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
    v_reservation.organization_id, v_reservation.client_service_id,
    v_reservation.id, 'workflow_execution', 'success'
  ) on conflict (reservation_id) do nothing;

  return jsonb_build_object('success', true, 'reason', 'COMMITTED');
end;
$$;

create or replace function public.release_service_usage(p_reservation_id uuid)
returns jsonb language plpgsql security definer set search_path = public
as $$
declare
  v_reservation public.usage_reservations%rowtype;
begin
  select * into v_reservation
  from public.usage_reservations
  where id = p_reservation_id
  for update;

  if not found then return jsonb_build_object('success', false, 'reason', 'RESERVATION_NOT_FOUND'); end if;
  if v_reservation.status = 'released' then return jsonb_build_object('success', true, 'reason', 'ALREADY_RELEASED'); end if;
  if v_reservation.status <> 'reserved' then return jsonb_build_object('success', false, 'reason', 'RESERVATION_NOT_ACTIVE'); end if;

  update public.client_services
  set usage_reserved = greatest(usage_reserved - 1, 0), updated_at = now()
  where id = v_reservation.client_service_id;

  update public.usage_reservations
  set status = 'released', completed_at = now()
  where id = p_reservation_id;

  return jsonb_build_object('success', true, 'reason', 'RELEASED');
end;
$$;

revoke all on function public.authorize_service_execution(uuid, text, text) from public;
revoke all on function public.commit_service_usage(uuid) from public;
revoke all on function public.release_service_usage(uuid) from public;
grant execute on function public.authorize_service_execution(uuid, text, text) to service_role;
grant execute on function public.commit_service_usage(uuid) to service_role;
grant execute on function public.release_service_usage(uuid) to service_role;

insert into public.services (slug, name, description) values
  ('lead-management', 'Lead Management Automation', 'Capture, validate, route and follow up with new leads.'),
  ('ai-support-triage', 'AI Customer Support Triage', 'Classify support requests and automate safe, known replies.'),
  ('product-listing-engine', 'AI Product Listing Engine', 'Generate and publish platform-specific product listings.'),
  ('review-mining', 'AI Review Mining & Competitor Intelligence', 'Analyse customer reviews and competitor feedback.'),
  ('price-monitoring', 'Price Monitoring System', 'Track competitor prices and report meaningful changes.')
on conflict (slug) do update
set name = excluded.name, description = excluded.description;
