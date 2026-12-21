alter table public.invoices add column if not exists kind text;
alter table public.invoices add column if not exists ref_id text;
