create table if not exists public.app_settings (
  key text primary key,
  value jsonb not null,
  updated_at bigint not null default 0
);
alter table public.app_settings enable row level security;
drop policy if exists "app_settings_auth" on public.app_settings;
create policy "app_settings_auth" on public.app_settings
  for all to authenticated using (true) with check (true);
