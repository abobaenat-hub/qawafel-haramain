-- Link non-pilgrim agreement occupants to their source archive record.
-- Supervisors selected for an agreement remain outside pilgrim bookings and visa processing,
-- but their bed allocation is counted by travel_agreement_assignments.
alter table public.travel_agreement_assignments
  add column if not exists occupant_archive_id uuid
  references public.pilgrim_archive(id) on delete set null;

create index if not exists idx_travel_agreement_assignments_occupant_archive_id
  on public.travel_agreement_assignments(occupant_archive_id);
