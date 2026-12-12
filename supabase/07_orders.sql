-- =====================================================================
-- الجاويش استور - الخطوة ٣: الأوردرات، الدفعات (عربون/باقي)، الفواتير
-- =====================================================================

-- بيانات المتجر اللي بتظهر في الفاتورة
create table if not exists public.store_settings (
  id             int primary key default 1 check (id = 1),
  store_name     text not null default 'الجاويش هاند ميد ستور',
  phone          text,
  address        text default 'أسوان',
  social         text,
  invoice_footer text default 'شكراً لاختياركم الجاويش 🤍',
  updated_at     timestamptz not null default now()
);
insert into public.store_settings (id) values (1) on conflict do nothing;

create table if not exists public.orders (
  id               bigint generated always as identity (start with 1001) primary key,
  customer_id      bigint references public.customers(id) on delete restrict,
  status           text not null default 'booked'
                   check (status in ('booked','in_progress','ready','out_for_delivery','delivered','cancelled')),
  order_date       date not null default current_date,
  due_date         date,
  delivery_method  text not null default 'delivery' check (delivery_method in ('delivery','pickup')),
  delivery_address text,
  delivery_fee     numeric(14,2) not null default 0 check (delivery_fee >= 0),
  discount         numeric(14,2) not null default 0 check (discount >= 0),
  subtotal         numeric(14,2) not null default 0,
  total            numeric(14,2) not null default 0,
  paid             numeric(14,2) not null default 0,
  materials_used   boolean not null default false,
  notes            text,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  created_by       uuid default auth.uid() references auth.users(id) on delete set null
);
create index if not exists orders_status_idx on public.orders (status, due_date);
create index if not exists orders_customer_idx on public.orders (customer_id);

create table if not exists public.order_items (
  id           bigint generated always as identity primary key,
  order_id     bigint not null references public.orders(id) on delete cascade,
  product_id   bigint references public.products(id) on delete set null,
  description  text not null,
  quantity     numeric(12,2) not null check (quantity > 0),
  unit_price   numeric(14,2) not null check (unit_price >= 0),
  line_total   numeric(14,2) generated always as (round(quantity * unit_price, 2)) stored,
  notes        text
);
create index if not exists order_items_order_idx on public.order_items (order_id);

create table if not exists public.payments (
  id          bigint generated always as identity primary key,
  order_id    bigint not null references public.orders(id) on delete cascade,
  kind        text not null default 'deposit' check (kind in ('deposit','balance','refund')),
  amount      numeric(14,2) not null check (amount > 0),
  method      text not null default 'cash',
  paid_at     timestamptz not null default now(),
  note        text,
  created_by  uuid default auth.uid() references auth.users(id) on delete set null
);
create index if not exists payments_order_idx on public.payments (order_id);
create index if not exists payments_date_idx on public.payments (paid_at);

-- تكلفة خامات الأوردر (بتتسجل لما الخامات تتصرف) — لحساب الربح
create table if not exists public.order_costs (
  order_id        bigint primary key references public.orders(id) on delete cascade,
  materials_cost  numeric(14,2) not null default 0,
  extra_cost      numeric(14,2) not null default 0,
  updated_at      timestamptz not null default now()
);

alter table public.stock_movements add column if not exists order_id bigint references public.orders(id) on delete set null;

drop trigger if exists orders_touch on public.orders;
create trigger orders_touch before update on public.orders for each row execute function public.touch_updated_at();

-- إعادة حساب إجماليات الأوردر
create or replace function public.recalc_order(p_order bigint)
returns void language sql security definer set search_path = public as $$
  update orders o set
    subtotal = coalesce((select sum(line_total) from order_items where order_id = o.id), 0),
    total    = greatest(coalesce((select sum(line_total) from order_items where order_id = o.id), 0) + o.delivery_fee - o.discount, 0),
    paid     = coalesce((select sum(case when kind = 'refund' then -amount else amount end) from payments where order_id = o.id), 0)
  where o.id = p_order
$$;
revoke all on function public.recalc_order(bigint) from public, anon, authenticated;

create or replace function public.trg_recalc_order()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform public.recalc_order(coalesce(new.order_id, old.order_id));
  return null;
end $$;
revoke all on function public.trg_recalc_order() from public, anon, authenticated;

drop trigger if exists order_items_recalc on public.order_items;
create trigger order_items_recalc after insert or update or delete on public.order_items
  for each row execute function public.trg_recalc_order();
drop trigger if exists payments_recalc on public.payments;
create trigger payments_recalc after insert or update or delete on public.payments
  for each row execute function public.trg_recalc_order();

create or replace function public.trg_order_totals()
returns trigger language plpgsql as $$
begin
  if new.delivery_fee is distinct from old.delivery_fee or new.discount is distinct from old.discount then
    new.total := greatest(new.subtotal + new.delivery_fee - new.discount, 0);
  end if;
  return new;
end $$;
alter function public.trg_order_totals() set search_path = public;
drop trigger if exists orders_totals on public.orders;
create trigger orders_totals before update on public.orders for each row execute function public.trg_order_totals();

-- =====================================================================
-- الحماية
-- =====================================================================
alter table public.store_settings enable row level security;
alter table public.orders         enable row level security;
alter table public.order_items    enable row level security;
alter table public.payments       enable row level security;
alter table public.order_costs    enable row level security;

drop policy if exists "settings read" on public.store_settings;
drop policy if exists "settings write" on public.store_settings;
create policy "settings read"  on public.store_settings for select to authenticated using (true);
create policy "settings write" on public.store_settings for update to authenticated
  using (public.has_perm('users.manage')) with check (public.has_perm('users.manage'));

drop policy if exists "orders view" on public.orders;
drop policy if exists "orders insert" on public.orders;
drop policy if exists "orders update" on public.orders;
drop policy if exists "orders delete" on public.orders;
create policy "orders view"   on public.orders for select to authenticated using (public.has_perm('orders.view'));
create policy "orders insert" on public.orders for insert to authenticated with check (public.has_perm('orders.edit'));
create policy "orders update" on public.orders for update to authenticated using (public.has_perm('orders.edit')) with check (public.has_perm('orders.edit'));
create policy "orders delete" on public.orders for delete to authenticated using (public.has_perm('orders.delete'));

drop policy if exists "items view" on public.order_items;
drop policy if exists "items write" on public.order_items;
create policy "items view"  on public.order_items for select to authenticated using (public.has_perm('orders.view'));
create policy "items write" on public.order_items for all to authenticated using (public.has_perm('orders.edit')) with check (public.has_perm('orders.edit'));

drop policy if exists "payments view" on public.payments;
drop policy if exists "payments write" on public.payments;
create policy "payments view"  on public.payments for select to authenticated using (public.has_perm('orders.view'));
create policy "payments write" on public.payments for all to authenticated using (public.has_perm('payments.record')) with check (public.has_perm('payments.record'));

drop policy if exists "order costs view" on public.order_costs;
create policy "order costs view" on public.order_costs for select to authenticated using (public.has_perm('materials.cost'));

grant select on public.store_settings, public.orders, public.order_items, public.payments, public.order_costs to authenticated;
grant update (store_name, phone, address, social, invoice_footer) on public.store_settings to authenticated;
-- الإجماليات والمدفوع بيتحسبوا أوتوماتيك، محدش يكتبهم بإيده
grant insert (customer_id, status, order_date, due_date, delivery_method, delivery_address, delivery_fee, discount, notes),
      update (customer_id, status, order_date, due_date, delivery_method, delivery_address, delivery_fee, discount, notes)
  on public.orders to authenticated;
grant delete on public.orders to authenticated;
grant insert, update, delete on public.order_items, public.payments to authenticated;
grant all on public.store_settings, public.orders, public.order_items, public.payments, public.order_costs to service_role;

-- =====================================================================
-- أسعار المنتجات للبيع (لأي حد بيعمل أوردرات، من غير ما يشوف التكلفة)
-- =====================================================================
create or replace function public.product_prices()
returns table (product_id bigint, price numeric)
language sql stable security definer set search_path = public as $$
  select p.id,
         coalesce(p.sell_price,
           ceil((coalesce(sum(pm.quantity * coalesce(c.avg_cost, 0)), 0) + p.extra_cost) * (1 + p.margin_percent / 100) / 5) * 5)::numeric(14,2)
  from products p
  left join product_materials pm on pm.product_id = p.id
  left join material_costs c on c.material_id = pm.material_id
  where public.has_perm('orders.view') or public.has_perm('materials.view')
  group by p.id
$$;

-- صرف خامات الأوردر كلها + تسجيل التكلفة
create or replace function public.consume_order_materials(p_order bigint)
returns void language plpgsql security definer set search_path = public as $$
declare o record; r record; short text := ''; cost numeric := 0;
begin
  if not public.has_perm('orders.edit') then raise exception 'مش عندك صلاحية'; end if;
  select * into o from orders where id = p_order for update;
  if not found then raise exception 'الأوردر مش موجود'; end if;
  if o.materials_used then return; end if;

  for r in
    select m.id, m.name, m.unit, m.quantity, sum(pm.quantity * oi.quantity) as need
    from order_items oi
    join product_materials pm on pm.product_id = oi.product_id
    join materials m on m.id = pm.material_id
    where oi.order_id = p_order
    group by m.id, m.name, m.unit, m.quantity
  loop
    if r.quantity < r.need then
      short := short || format(E'\n• %s: محتاج %s %s والمتاح %s', r.name, round(r.need, 3), r.unit, round(r.quantity, 3));
    end if;
  end loop;
  if short <> '' then raise exception 'الخامات دي مش كفاية للأوردر:%', short; end if;

  for r in
    select m.id, m.quantity, sum(pm.quantity * oi.quantity) as need, coalesce(c.avg_cost, 0) as avg_cost
    from order_items oi
    join product_materials pm on pm.product_id = oi.product_id
    join materials m on m.id = pm.material_id
    left join material_costs c on c.material_id = m.id
    where oi.order_id = p_order
    group by m.id, m.quantity, c.avg_cost
  loop
    update materials set quantity = quantity - r.need where id = r.id;
    insert into stock_movements (material_id, kind, quantity, balance, note, order_id)
    values (r.id, 'use', -r.need, r.quantity - r.need, format('أوردر #%s', p_order), p_order);
    cost := cost + r.need * r.avg_cost;
  end loop;

  -- مصنعية وتغليف المنتجات
  insert into order_costs (order_id, materials_cost, extra_cost, updated_at)
  select p_order, round(cost, 2), coalesce(sum(oi.quantity * p.extra_cost), 0), now()
  from order_items oi left join products p on p.id = oi.product_id where oi.order_id = p_order
  on conflict (order_id) do update set materials_cost = excluded.materials_cost, extra_cost = excluded.extra_cost, updated_at = now();

  update orders set materials_used = true where id = p_order;
end $$;

-- رجوع خامات أوردر للمخزن (لو اتلغى بعد الصرف)
create or replace function public.return_order_materials(p_order bigint)
returns void language plpgsql security definer set search_path = public as $$
declare r record; q numeric;
begin
  if not public.has_perm('orders.edit') then raise exception 'مش عندك صلاحية'; end if;
  if not exists (select 1 from orders where id = p_order and materials_used) then return; end if;
  for r in select material_id, -sum(quantity) as qty from stock_movements
           where order_id = p_order group by material_id having sum(quantity) < 0 loop
    update materials set quantity = quantity + r.qty where id = r.material_id returning quantity into q;
    insert into stock_movements (material_id, kind, quantity, balance, note, order_id)
    values (r.material_id, 'return', r.qty, q, format('مرتجع أوردر #%s', p_order), p_order);
  end loop;
  delete from order_costs where order_id = p_order;
  update orders set materials_used = false where id = p_order;
end $$;

revoke all on function public.product_prices() from public, anon;
revoke all on function public.consume_order_materials(bigint) from public, anon;
revoke all on function public.return_order_materials(bigint) from public, anon;
grant execute on function public.product_prices() to authenticated;
grant execute on function public.consume_order_materials(bigint) to authenticated;
grant execute on function public.return_order_materials(bigint) to authenticated;
