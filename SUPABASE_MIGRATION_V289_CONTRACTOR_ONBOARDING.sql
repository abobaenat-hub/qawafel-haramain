-- Qawafil Al-Haramain V289: simplified contractor onboarding, controlled activation and performance reviews
alter table public.agent_applications
  alter column email set not null;

alter table public.agent_applications
  add constraint agent_applications_email_format_chk
  check (email ~* '^[A-Z0-9._%+-]+@[A-Z0-9.-]+\\.[A-Z]{2,}$');

alter table public.agent_applications
  alter column agent_type set default 'individual',
  alter column agent_type set not null;

alter table public.agents
  add column if not exists tier text not null default 'new',
  add column if not exists application_id uuid unique references public.agent_applications(id) on delete set null;

alter table public.agents
  add constraint agents_tier_chk
  check (tier in ('new','approved','distinguished'));

create table if not exists public.agent_performance_reviews (
  id uuid primary key default gen_random_uuid(),
  agent_id uuid not null references public.agents(id) on delete cascade,
  score integer not null check (score between 0 and 100),
  punctuality integer not null check (punctuality between 1 and 5),
  data_accuracy integer not null check (data_accuracy between 1 and 5),
  customer_service integer not null check (customer_service between 1 and 5),
  complaints_count integer not null default 0 check (complaints_count >= 0),
  notes text,
  reviewed_by uuid references auth.users(id) on delete set null,
  reviewed_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create index if not exists agent_performance_reviews_agent_date_idx
  on public.agent_performance_reviews(agent_id, reviewed_at desc);

alter table public.agent_performance_reviews enable row level security;

drop policy if exists agent_performance_reviews_admin_select on public.agent_performance_reviews;
create policy agent_performance_reviews_admin_select on public.agent_performance_reviews
for select to authenticated
using (exists (select 1 from public.staff_profiles s where s.user_id = auth.uid() and s.active = true));

drop policy if exists agent_performance_reviews_admin_insert on public.agent_performance_reviews;
create policy agent_performance_reviews_admin_insert on public.agent_performance_reviews
for insert to authenticated
with check (exists (select 1 from public.staff_profiles s where s.user_id = auth.uid() and s.active = true));

drop policy if exists agent_performance_reviews_admin_update on public.agent_performance_reviews;
create policy agent_performance_reviews_admin_update on public.agent_performance_reviews
for update to authenticated
using (exists (select 1 from public.staff_profiles s where s.user_id = auth.uid() and s.active = true))
with check (exists (select 1 from public.staff_profiles s where s.user_id = auth.uid() and s.active = true));

drop policy if exists agent_performance_reviews_admin_delete on public.agent_performance_reviews;
create policy agent_performance_reviews_admin_delete on public.agent_performance_reviews
for delete to authenticated
using (exists (select 1 from public.staff_profiles s where s.user_id = auth.uid() and s.active = true));

grant select, insert, update, delete on public.agent_performance_reviews to authenticated;


-- Restrict public applications to the short, unreviewed intake fields only.
drop policy if exists agent_applications_self_insert on public.agent_applications;
create policy agent_applications_public_insert on public.agent_applications
for insert to anon
with check (
  status = 'pending'
  and reviewed_by is null
  and reviewed_at is null
  and user_id is null
);

drop policy if exists agent_applications_admin_select on public.agent_applications;
create policy agent_applications_admin_select on public.agent_applications
for select to authenticated
using (exists (
  select 1 from public.staff_profiles s
  where s.user_id = auth.uid() and s.active = true
));

drop policy if exists agent_applications_admin_update on public.agent_applications;
create policy agent_applications_admin_update on public.agent_applications
for update to authenticated
using (exists (
  select 1 from public.staff_profiles s
  where s.user_id = auth.uid() and s.active = true
))
with check (exists (
  select 1 from public.staff_profiles s
  where s.user_id = auth.uid() and s.active = true
));

revoke insert on public.agent_applications from anon, authenticated, public;
grant insert (full_name, phone, email, governorate, city, agent_type, office_name, notes, status)
  on public.agent_applications to anon;
