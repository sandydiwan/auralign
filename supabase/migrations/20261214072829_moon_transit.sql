create table public.moon_transit (
  date date not null,
  moon_zodiac text not null check (moon_zodiac in (
    'Aries', 'Taurus', 'Gemini', 'Cancer', 'Leo', 'Virgo',
    'Libra', 'Scorpio', 'Sagittarius', 'Capricorn', 'Aquarius', 'Pisces'
  )),
  "timestamp" timestamptz not null,
  primary key (date, "timestamp"),
  check (date = ("timestamp" at time zone 'UTC')::date)
);

alter table public.moon_transit enable row level security;
revoke all on public.moon_transit from public, anon, authenticated;
grant select, insert on public.moon_transit to service_role;
