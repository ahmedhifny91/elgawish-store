-- =====================================================================
-- الجاويش استور - الخطوة ٢: الخامات، المخزن، المنتجات، والتكلفة
-- أسعار الشراء والتكلفة في جداول منفصلة، مايشوفهاش غير اللي عنده صلاحية materials.cost
-- =====================================================================

-- الخامات (من غير أسعار)
create table if not exists public.materials (
  id            bigint generated always as identity primary key,
  name          text not null check (length(trim(name)) > 0),
  category      text,
  unit          text not null default 'قطعة',
  quantity      numeric(14,3) not null default 0,
  min_quantity  numeric(14,3) not null default 0,
  supplier      text,
  notes         text,
  active        boolean not null default true,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create unique index if not exists materials_name_key on public.materials (lower(trim(name)));

-- تكلفة الخامة: متوسط مرجّح لسعر الوحدة + آخر سعر شراء
create table if not exists public.material_costs (
  material_id  bigint primary key references public.materials(id) on delete cascade,
  avg_cost     numeric(14,4) not null default 0,
  last_cost    numeric(14,4) not null default 0,
  updated_at   timestamptz not null default now()
);

-- حركة المخزن: شراء (+) / صرف (-) / جرد (تعديل) / مرتجع
create table if not exists public.stock_movements (
  id           bigint generated always as identity primary key,
  material_id  bigint not null references public.materials(id) on delete restrict,
  kind         text not null check (kind in ('purchase','use','adjust','return')),
  quantity     numeric(14,3) not null,           -- موجب = دخول، سالب = خروج
  balance      numeric(14,3) not null,           -- الرصيد بعد الحركة
  note         text,
  product_id   bigint,
  created_at   timestamptz not null default now(),
  created_by   uuid default auth.uid() references auth.users(id) on delete set null
);
create index if not exists stock_movements_material_idx on public.stock_movements (material_id, created_at desc);

-- تفاصيل سعر الشراء لكل حركة شراء
create table if not exists public.purchase_costs (
  movement_id  bigint primary key references public.stock_movements(id) on delete cascade,
  unit_cost    numeric(14,4) not null,
  total_cost   numeric(14,2) not null,
  supplier     text
);

-- المنتجات (اللي بتتعمل وتتباع)
create table if not exists public.products (
  id              bigint generated always as identity primary key,
  name            text not null check (length(trim(name)) > 0),
  category        text,
  description     text,
  extra_cost      numeric(14,2) not null default 0,   -- مصنعية/تغليف/أي تكلفة ثابتة للقطعة
  margin_percent  numeric(6,2)  not null default 30,  -- هامش الربح %
  sell_price      numeric(14,2),                      -- سعر البيع الفعلي (لو فاضي = المقترح)
  active          boolean not null default true,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

-- مكونات المنتج: كل منتج بيستهلك كام من كل خامة
create table if not exists public.product_materials (
  product_id   bigint not null references public.products(id) on delete cascade,
  material_id  bigint not null references public.materials(id) on delete restrict,
  quantity     numeric(14,3) not null check (quantity > 0),
  primary key (product_id, material_id)
);

alter table public.stock_movements drop constraint if exists stock_movements_product_fk;
alter table public.stock_movements add constraint stock_movements_product_fk
  foreign key (product_id) references public.products(id) on delete set null;

drop trigger if exists materials_touch on public.materials;
create trigger materials_touch before update on public.materials for each row execute function public.touch_updated_at();
drop trigger if exists products_touch on public.products;
create trigger products_touch before update on public.products for each row execute function public.touch_updated_at();

-- =====================================================================
-- الحماية
-- =====================================================================
alter table public.materials         enable row level security;
alter table public.material_costs    enable row level security;
alter table public.stock_movements   enable row level security;
alter table public.purchase_costs    enable row level security;
alter table public.products          enable row level security;
alter table public.product_materials enable row level security;

drop policy if exists "materials view" on public.materials;
drop policy if exists "materials write" on public.materials;
create policy "materials view"  on public.materials for select to authenticated
  using (public.has_perm('materials.view') or public.has_perm('orders.view'));
create policy "materials write" on public.materials for all to authenticated
  using (public.has_perm('materials.edit')) with check (public.has_perm('materials.edit'));

drop policy if exists "costs view" on public.material_costs;
create policy "costs view" on public.material_costs for select to authenticated using (public.has_perm('materials.cost'));

drop policy if exists "movements view" on public.stock_movements;
create policy "movements view" on public.stock_movements for select to authenticated using (public.has_perm('materials.view'));

drop policy if exists "purchase costs view" on public.purchase_costs;
create policy "purchase costs view" on public.purchase_costs for select to authenticated using (public.has_perm('materials.cost'));

drop policy if exists "products view" on public.products;
drop policy if exists "products write" on public.products;
create policy "products view"  on public.products for select to authenticated
  using (public.has_perm('materials.view') or public.has_perm('orders.view'));
create policy "products write" on public.products for all to authenticated
  using (public.has_perm('materials.edit')) with check (public.has_perm('materials.edit'));

drop policy if exists "recipe view" on public.product_materials;
drop policy if exists "recipe write" on public.product_materials;
create policy "recipe view"  on public.product_materials for select to authenticated
  using (public.has_perm('materials.view') or public.has_perm('orders.view'));
create policy "recipe write" on public.product_materials for all to authenticated
  using (public.has_perm('materials.edit')) with check (public.has_perm('materials.edit'));

-- المتصفح بيقرا بس؛ حركة المخزن والتكلفة بتتسجل عن طريق الدوال تحت
grant select on public.materials, public.material_costs, public.stock_movements,
                public.purchase_costs, public.products, public.product_materials to authenticated;
-- الكمية بتتغير بس عن طريق الشراء/الصرف/الجرد
grant insert (name, category, unit, min_quantity, supplier, notes, active),
      update (name, category, unit, min_quantity, supplier, notes, active) on public.materials to authenticated;
grant delete on public.materials to authenticated;
grant insert, update, delete on public.products, public.product_materials to authenticated;
grant all on public.materials, public.material_costs, public.stock_movements,
             public.purchase_costs, public.products, public.product_materials to service_role;

-- =====================================================================
-- العمليات (كلها بتتأكد من الصلاحية جوه قاعدة البيانات)
-- =====================================================================

-- شراء خامة: يزود المخزن ويحسب متوسط التكلفة
create or replace function public.record_purchase(p_material bigint, p_qty numeric, p_unit_cost numeric, p_supplier text default null, p_note text default null)
returns bigint language plpgsql security definer set search_path = public as $$
declare m record; c record; new_avg numeric; mv bigint;
begin
  if not public.has_perm('materials.edit') then raise exception 'مش عندك صلاحية تسجيل مشتريات'; end if;
  if p_qty is null or p_qty <= 0 then raise exception 'الكمية لازم تكون أكبر من صفر'; end if;
  if p_unit_cost is null or p_unit_cost < 0 then raise exception 'سعر الوحدة غير صحيح'; end if;
  select * into m from materials where id = p_material for update;
  if not found then raise exception 'الخامة مش موجودة'; end if;
  select * into c from material_costs where material_id = p_material;
  if m.quantity > 0 and c.avg_cost is not null then
    new_avg := (m.quantity * c.avg_cost + p_qty * p_unit_cost) / (m.quantity + p_qty);
  else
    new_avg := p_unit_cost;
  end if;
  update materials set quantity = quantity + p_qty,
                       supplier = coalesce(nullif(trim(p_supplier), ''), supplier)
  where id = p_material;
  insert into stock_movements (material_id, kind, quantity, balance, note)
  values (p_material, 'purchase', p_qty, m.quantity + p_qty, p_note) returning id into mv;
  insert into purchase_costs (movement_id, unit_cost, total_cost, supplier)
  values (mv, p_unit_cost, round(p_qty * p_unit_cost, 2), nullif(trim(p_supplier), ''));
  insert into material_costs (material_id, avg_cost, last_cost, updated_at)
  values (p_material, new_avg, p_unit_cost, now())
  on conflict (material_id) do update set avg_cost = excluded.avg_cost, last_cost = excluded.last_cost, updated_at = now();
  return mv;
end $$;

-- صرف خامة من المخزن
create or replace function public.record_use(p_material bigint, p_qty numeric, p_note text default null, p_product bigint default null)
returns bigint language plpgsql security definer set search_path = public as $$
declare m record; mv bigint;
begin
  if not public.has_perm('materials.edit') then raise exception 'مش عندك صلاحية صرف خامات'; end if;
  if p_qty is null or p_qty <= 0 then raise exception 'الكمية لازم تكون أكبر من صفر'; end if;
  select * into m from materials where id = p_material for update;
  if not found then raise exception 'الخامة مش موجودة'; end if;
  if m.quantity < p_qty then
    raise exception 'المخزن مش كفاية: % المتاح % % بس', m.name, m.quantity, m.unit;
  end if;
  update materials set quantity = quantity - p_qty where id = p_material;
  insert into stock_movements (material_id, kind, quantity, balance, note, product_id)
  values (p_material, 'use', -p_qty, m.quantity - p_qty, p_note, p_product) returning id into mv;
  return mv;
end $$;

-- جرد: تعديل الرصيد للكمية الفعلية
create or replace function public.record_adjust(p_material bigint, p_new_qty numeric, p_note text default null)
returns bigint language plpgsql security definer set search_path = public as $$
declare m record; mv bigint;
begin
  if not public.has_perm('materials.edit') then raise exception 'مش عندك صلاحية الجرد'; end if;
  if p_new_qty is null or p_new_qty < 0 then raise exception 'الكمية غير صحيحة'; end if;
  select * into m from materials where id = p_material for update;
  if not found then raise exception 'الخامة مش موجودة'; end if;
  if p_new_qty = m.quantity then return null; end if;
  update materials set quantity = p_new_qty where id = p_material;
  insert into stock_movements (material_id, kind, quantity, balance, note)
  values (p_material, 'adjust', p_new_qty - m.quantity, p_new_qty, coalesce(p_note, 'جرد')) returning id into mv;
  return mv;
end $$;

-- تصنيع منتج: يصرف كل خاماته مرة واحدة (أو يرفض لو أي خامة ناقصة)
create or replace function public.produce_product(p_product bigint, p_count numeric, p_note text default null)
returns void language plpgsql security definer set search_path = public as $$
declare r record; pname text; short text := '';
begin
  if not public.has_perm('materials.edit') then raise exception 'مش عندك صلاحية صرف خامات'; end if;
  if p_count is null or p_count <= 0 then raise exception 'العدد لازم يكون أكبر من صفر'; end if;
  select name into pname from products where id = p_product;
  if pname is null then raise exception 'المنتج مش موجود'; end if;
  for r in select m.id, m.name, m.unit, m.quantity, pm.quantity * p_count as need
           from product_materials pm join materials m on m.id = pm.material_id
           where pm.product_id = p_product for update of m loop
    if r.quantity < r.need then
      short := short || format(E'\n• %s: محتاج %s %s والمتاح %s', r.name, r.need, r.unit, r.quantity);
    end if;
  end loop;
  if short <> '' then raise exception 'الخامات دي مش كفاية:%', short; end if;
  if not exists (select 1 from product_materials where product_id = p_product) then
    raise exception 'المنتج ده لسه ملوش خامات متحددة';
  end if;
  for r in select material_id, quantity * p_count as need from product_materials where product_id = p_product loop
    perform public.record_use(r.material_id, r.need, coalesce(p_note, format('تصنيع %s × %s', p_count, pname)), p_product);
  end loop;
end $$;

-- تكلفة كل منتج (للي عنده صلاحية التكلفة بس)
create or replace function public.product_costs()
returns table (product_id bigint, material_cost numeric)
language sql stable security definer set search_path = public as $$
  select p.id, coalesce(sum(pm.quantity * coalesce(c.avg_cost, 0)), 0)::numeric(14,2)
  from products p
  left join product_materials pm on pm.product_id = p.id
  left join material_costs c on c.material_id = pm.material_id
  where public.has_perm('materials.cost')
  group by p.id
$$;

revoke all on function public.record_purchase(bigint, numeric, numeric, text, text) from public, anon;
revoke all on function public.record_use(bigint, numeric, text, bigint) from public, anon;
revoke all on function public.record_adjust(bigint, numeric, text) from public, anon;
revoke all on function public.produce_product(bigint, numeric, text) from public, anon;
revoke all on function public.product_costs() from public, anon;
grant execute on function public.record_purchase(bigint, numeric, numeric, text, text) to authenticated;
grant execute on function public.record_use(bigint, numeric, text, bigint) to authenticated;
grant execute on function public.record_adjust(bigint, numeric, text) to authenticated;
grant execute on function public.produce_product(bigint, numeric, text) to authenticated;
grant execute on function public.product_costs() to authenticated;
