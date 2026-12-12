-- وحدة الشراء (كيس فيه 100 قطعة، كيلو = 1000 جرام) + فواتير المشتريات
-- (اتطبق على قاعدة البيانات من خلال ربط Supabase؛ الملف هنا للتوثيق)
alter table public.materials add column if not exists purchase_unit text;
alter table public.materials add column if not exists purchase_factor numeric(14,3) check (purchase_factor is null or purchase_factor > 0);
grant insert (purchase_unit, purchase_factor), update (purchase_unit, purchase_factor) on public.materials to authenticated;

create table if not exists public.purchase_invoices (
  id            bigint generated always as identity primary key,
  supplier      text,
  invoice_no    text,
  invoice_date  date not null default current_date,
  total         numeric(14,2) not null default 0,
  note          text,
  created_at    timestamptz not null default now(),
  created_by    uuid default auth.uid() references auth.users(id) on delete set null
);
alter table public.purchase_costs add column if not exists invoice_id bigint references public.purchase_invoices(id) on delete set null;
alter table public.purchase_invoices enable row level security;
create policy "purchase invoices view" on public.purchase_invoices for select to authenticated using (public.has_perm('materials.cost'));
grant select on public.purchase_invoices to authenticated;
grant all on public.purchase_invoices to service_role;
-- الدالة public.record_purchase_invoice(supplier, invoice_no, date, note, lines jsonb): شوف قاعدة البيانات

-- تصحيح تكلفة الوحدة من شاشة تعديل الخامة: public.set_material_cost(material_id, unit_cost)
-- (بيحتاج صلاحيتين: materials.edit و materials.cost)
