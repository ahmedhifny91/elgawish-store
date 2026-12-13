-- الخطوة ٤: المصروفات التانية (صيانة، إيجار، …) + صلاحيات الحسابات
create table if not exists public.expenses (
  id            bigint generated always as identity primary key,
  category      text not null default 'أخرى',
  amount        numeric(14,2) not null check (amount > 0),
  expense_date  date not null default current_date,
  method        text not null default 'كاش',
  note          text,
  created_at    timestamptz not null default now(),
  created_by    uuid default auth.uid() references auth.users(id) on delete set null
);
alter table public.expenses enable row level security;
create policy "expenses view"  on public.expenses for select to authenticated using (public.has_perm('accounts.view') or public.has_perm('expenses.edit'));
create policy "expenses write" on public.expenses for all to authenticated using (public.has_perm('expenses.edit')) with check (public.has_perm('expenses.edit'));
grant select, insert, update, delete on public.expenses to authenticated;
grant all on public.expenses to service_role;
-- purchase_invoices و order_costs بقوا ظاهرين كمان للي عنده accounts.view
