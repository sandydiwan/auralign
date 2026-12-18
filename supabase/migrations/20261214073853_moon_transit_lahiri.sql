alter table public.moon_transit
  add column zodiac_system text not null default 'tropical'
  check (zodiac_system in ('tropical', 'sidereal_lahiri'));

alter table public.moon_transit
  alter column zodiac_system drop default;

create index moon_transit_system_date_timestamp_idx
  on public.moon_transit (zodiac_system, date, "timestamp" desc);
