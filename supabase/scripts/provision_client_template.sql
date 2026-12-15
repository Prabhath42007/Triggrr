-- Run once per invited client. Edit all values before running.
do $$
declare
  client_email text := 'client@example.com';
  organization_name text := 'Example Client Ltd';
  organization_slug text := 'example-client';
  service_slugs text[] := array['ai-support-triage'];
  trial_days integer := 7;
  execution_limit bigint := 100;
  client_user_id uuid;
  new_organization_id uuid;
  service_slug text;
begin
  select id into client_user_id
  from auth.users
  where lower(email) = lower(client_email)
  limit 1;

  if client_user_id is null then
    raise exception 'Invite the client in Supabase Auth before provisioning: %', client_email;
  end if;

  insert into public.organizations (name, slug)
  values (organization_name, organization_slug)
  returning id into new_organization_id;

  insert into public.organization_members (organization_id, user_id, role)
  values (new_organization_id, client_user_id, 'owner');

  foreach service_slug in array service_slugs loop
    insert into public.client_services (
      organization_id, service_id, status, trial_started_at, trial_ends_at, usage_limit
    )
    select new_organization_id, s.id, 'trialing', now(),
           now() + make_interval(days => trial_days), execution_limit
    from public.services s
    where s.slug = service_slug;

    if not found then
      raise exception 'Unknown Triggrr service slug: %', service_slug;
    end if;
  end loop;
end;
$$;
