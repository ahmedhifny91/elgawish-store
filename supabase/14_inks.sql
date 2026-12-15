-- =====================================================================
-- الجاويش استور: أحبار الطابعة حسب اللون (رصيد بالعبوات + متوسط التكلفة)
-- شراء مجموعة × N يزيد كل لون داخل المجموعة N عبوة، أو لون منفرد × N.
-- زر "نفدت" يُنقص الرصيد عبوة واحدة.
-- تكلفة الحبر على الطلب = مجموع (متوسط سعر العبوة ÷ عدد الطلبات التي تكفيها العبوة) لكل لون نشط،
-- وتُضاف تلقائياً مع الأدوات التلقائية (apply_auto_tools) ضمن order_costs.tools_cost.
-- =====================================================================

create table if not exists public.inks (
  id                bigint generated always as identity primary key,
  name              text not null,
  color             text not null default '#000000',
  quantity          numeric(12,2) not null default 0 check (quantity >= 0),
  avg_cost          numeric(14,4) not null default 0 check (avg_cost >= 0),
  orders_per_bottle numeric(12,2) not null default 50 check (orders_per_bottle > 0),
  per_order_cost    numeric(14,4) generated always as (avg_cost / orders_per_bottle) stored,
  in_set            boolean not null default true,
  active            boolean not null default true,
  sort              int not null default 0,
  created_at        timestamptz not null default now()
);

create table if not exists public.ink_movements (
  id         bigint generated always as identity primary key,
  ink_id     bigint not null references public.inks(id) on delete cascade,
  kind       text not null check (kind in ('purchase','finish')),
  quantity   numeric(12,2) not null,
  unit_cost  numeric(14,4),
  balance    numeric(12,2),
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid()
);
create index if not exists ink_movements_ink_idx on public.ink_movements (ink_id, created_at desc);

create table if not exists public.order_inks (
  order_id   bigint primary key references public.orders(id) on delete cascade,
  cost       numeric(14,2) not null default 0,
  created_at timestamptz not null default now()
);

-- تكلفة الحبر تُحسب وقت التسجيل
create or replace function public.trg_order_ink_cost()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  new.cost := round(coalesce((select sum(per_order_cost) from inks where active), 0), 2);
  return new;
end $$;
revoke all on function public.trg_order_ink_cost() from public, anon, authenticated;
drop trigger if exists order_inks_cost on public.order_inks;
create trigger order_inks_cost before insert on public.order_inks
  for each row execute function public.trg_order_ink_cost();

-- tools_cost = الأدوات + الحبر
create or replace function public.trg_order_tools_sum()
returns trigger language plpgsql security definer set search_path = public as $$
declare oid bigint := coalesce(new.order_id, old.order_id); s numeric;
begin
  select coalesce((select sum(cost) from order_tools where order_id = oid), 0)
       + coalesce((select cost from order_inks where order_id = oid), 0) into s;
  if exists (select 1 from orders where id = oid) then
    insert into order_costs (order_id, tools_cost, updated_at) values (oid, s, now())
    on conflict (order_id) do update set tools_cost = excluded.tools_cost, updated_at = now();
  end if;
  return null;
end $$;
revoke all on function public.trg_order_tools_sum() from public, anon, authenticated;
drop trigger if exists order_inks_sum on public.order_inks;
create trigger order_inks_sum after insert or update or delete on public.order_inks
  for each row execute function public.trg_order_tools_sum();

create or replace function public.apply_auto_tools(p_order bigint)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.has_perm('orders.edit') then raise exception 'ليست لديك صلاحية لتنفيذ هذه العملية'; end if;
  insert into order_tools (order_id, tool_id, uses)
  select p_order, id, 1 from tools where auto_apply and active
  on conflict do nothing;
  if exists (select 1 from inks where active and per_order_cost > 0) then
    insert into order_inks (order_id) values (p_order) on conflict do nothing;
  end if;
end $$;

-- شراء أحبار: p_ink = null تعني مجموعة كاملة (كل لون داخل المجموعة)
create or replace function public.ink_purchase(p_ink bigint, p_count numeric, p_total numeric,
  p_date date default current_date, p_method text default 'نقداً', p_expense boolean default true)
returns void language plpgsql security definer set search_path = public as $$
declare n int; unit numeric; r record; lbl text;
begin
  if not public.has_perm('materials.cost') then raise exception 'ليست لديك صلاحية لتنفيذ هذه العملية'; end if;
  if p_expense and not public.has_perm('expenses.edit') then raise exception 'ليست لديك صلاحية تسجيل المصروفات'; end if;
  if coalesce(p_count, 0) <= 0 or coalesce(p_total, -1) < 0 then raise exception 'يرجى إدخال العدد والسعر بشكل صحيح'; end if;

  if p_ink is null then
    select count(*) into n from inks where active and in_set;
    if n = 0 then raise exception 'لا توجد ألوان ضمن المجموعة'; end if;
    lbl := format('أحبار: مجموعة × %s', trim_scale(p_count));
  else
    select 1, 'حبر ' || name || ' × ' || trim_scale(p_count) into n, lbl from inks where id = p_ink;
    if not found then raise exception 'اللون غير موجود'; end if;
  end if;
  unit := p_total / (p_count * n);

  for r in select * from inks where (p_ink is null and active and in_set) or id = p_ink for update loop
    update inks set
      avg_cost = case when r.quantity <= 0 then unit else (r.quantity * r.avg_cost + p_count * unit) / (r.quantity + p_count) end,
      quantity = r.quantity + p_count
    where id = r.id;
    insert into ink_movements (ink_id, kind, quantity, unit_cost, balance) values (r.id, 'purchase', p_count, unit, r.quantity + p_count);
  end loop;

  if p_expense and p_total > 0 then
    insert into expenses (category, amount, expense_date, method, note)
    values ('أدوات ومعدات', p_total, coalesce(p_date, current_date), coalesce(p_method, 'نقداً'), lbl);
  end if;
  if auth.uid() is not null then
    insert into activity_log (user_id, action, entity, record_id, summary)
    values (auth.uid(), 'insert', 'inks', coalesce(p_ink::text, 'set'), 'شراء ' || lbl || ' بقيمة ' || trim_scale(p_total) || ' ج.م');
  end if;
end $$;

-- نفاد عبوة
create or replace function public.ink_finish(p_ink bigint)
returns void language plpgsql security definer set search_path = public as $$
declare r record;
begin
  if not public.has_perm('materials.cost') then raise exception 'ليست لديك صلاحية لتنفيذ هذه العملية'; end if;
  select * into r from inks where id = p_ink for update;
  if not found then raise exception 'اللون غير موجود'; end if;
  if r.quantity < 1 then raise exception 'لا يوجد رصيد من هذا اللون'; end if;
  update inks set quantity = quantity - 1 where id = p_ink;
  insert into ink_movements (ink_id, kind, quantity, unit_cost, balance) values (p_ink, 'finish', -1, r.avg_cost, r.quantity - 1);
  if auth.uid() is not null then
    insert into activity_log (user_id, action, entity, record_id, summary)
    values (auth.uid(), 'update', 'inks', p_ink::text, 'نفاد عبوة حبر ' || r.name || ' · المتبقي ' || trim_scale(r.quantity - 1));
  end if;
end $$;

-- الحماية
alter table public.inks enable row level security;
alter table public.ink_movements enable row level security;
alter table public.order_inks enable row level security;

drop policy if exists "inks view" on public.inks;
drop policy if exists "inks write" on public.inks;
create policy "inks view"  on public.inks for select to authenticated using (public.has_perm('materials.cost') or public.has_perm('accounts.view'));
create policy "inks write" on public.inks for all to authenticated using (public.has_perm('materials.cost')) with check (public.has_perm('materials.cost'));

drop policy if exists "ink movements view" on public.ink_movements;
create policy "ink movements view" on public.ink_movements for select to authenticated using (public.has_perm('materials.cost') or public.has_perm('accounts.view'));

drop policy if exists "order inks view" on public.order_inks;
drop policy if exists "order inks write" on public.order_inks;
create policy "order inks view"  on public.order_inks for select to authenticated using (public.has_perm('materials.cost') or public.has_perm('accounts.view'));
create policy "order inks write" on public.order_inks for all to authenticated using (public.has_perm('materials.cost')) with check (public.has_perm('materials.cost'));

grant select, delete on public.inks to authenticated;
grant insert (name, color, quantity, avg_cost, orders_per_bottle, in_set, active, sort),
      update (name, color, quantity, avg_cost, orders_per_bottle, in_set, active, sort) on public.inks to authenticated;
grant select on public.ink_movements to authenticated;
grant select, delete on public.order_inks to authenticated;
grant insert (order_id) on public.order_inks to authenticated;
grant all on public.inks, public.ink_movements, public.order_inks to service_role;

revoke all on function public.ink_purchase(bigint, numeric, numeric, date, text, boolean) from public, anon;
revoke all on function public.ink_finish(bigint) from public, anon;
grant execute on function public.ink_purchase(bigint, numeric, numeric, date, text, boolean) to authenticated;
grant execute on function public.ink_finish(bigint) to authenticated;

-- سجل النشاط: إضافة/تعديل/حذف لون (تغيّر الرصيد ومتوسط التكلفة يُسجَّل من الدوال أعلاه)
do $$
declare d text := pg_get_functiondef('public.trg_activity_log'::regproc);
begin
  if position('when ''inks''' in d) = 0 then
    d := replace(d, '''quantity'',''balance''', '''quantity'',''balance'',''avg_cost'',''per_order_cost''');
    d := replace(d, '    when ''tools''     then', '    when ''inks''      then s := verb || '' لون الحبر: '' || (r->>''name'');' || chr(10) || '    when ''tools''     then');
    execute d;
  end if;
end $$;
drop trigger if exists activity_log on public.inks;
create trigger activity_log after insert or update or delete on public.inks
  for each row execute function public.trg_activity_log();

-- التحديث اللحظي
do $$
declare t text;
begin
  foreach t in array array['inks','ink_movements','order_inks'] loop
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;

-- الألوان الأربعة الأساسية (رصيد صفر)
insert into public.inks (name, color, sort)
select * from (values ('أسود', '#1f1f1f', 1), ('أزرق', '#00a3e0', 2), ('أحمر', '#d6246e', 3), ('أصفر', '#f2c500', 4)) v(name, color, sort)
where not exists (select 1 from public.inks);
