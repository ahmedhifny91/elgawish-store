-- =====================================================================
-- الجاويش استور: الأدوات والمستهلكات (طابعة، أحبار، قوالب…) + الأوردرات القديمة
-- =====================================================================

create table if not exists public.tools (
  id            bigint generated always as identity primary key,
  name          text not null,
  category      text,
  price         numeric(14,2) not null default 0 check (price >= 0),
  life_uses     numeric(12,2) not null default 1 check (life_uses > 0),  -- بتكفي كام أوردر / مرة
  per_use_cost  numeric(14,4) generated always as (price / life_uses) stored,
  auto_apply    boolean not null default false,  -- تتحسب على كل أوردر جديد أوتوماتيك
  active        boolean not null default true,
  bought_at     date default current_date,
  renewed_at    timestamptz not null default now(),  -- العدّاد بيبدأ من هنا
  notes         text,
  created_at    timestamptz not null default now()
);

create table if not exists public.order_tools (
  order_id   bigint not null references public.orders(id) on delete cascade,
  tool_id    bigint not null references public.tools(id) on delete cascade,
  uses       numeric(12,2) not null default 1 check (uses > 0),
  cost       numeric(14,2) not null default 0,
  created_at timestamptz not null default now(),
  primary key (order_id, tool_id)
);
create index if not exists order_tools_tool_idx on public.order_tools (tool_id);

alter table public.order_costs add column if not exists tools_cost numeric(14,2) not null default 0;

-- تكلفة الاستخدام بتتحسب وقت التسجيل (لو سعر الأداة اتغير بعدين الأوردرات القديمة متتأثرش)
create or replace function public.trg_order_tool_cost()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' or new.uses is distinct from old.uses then
    new.cost := round(new.uses * coalesce((select per_use_cost from tools where id = new.tool_id), 0), 2);
  end if;
  return new;
end $$;
revoke all on function public.trg_order_tool_cost() from public, anon, authenticated;
drop trigger if exists order_tools_cost on public.order_tools;
create trigger order_tools_cost before insert or update on public.order_tools
  for each row execute function public.trg_order_tool_cost();

create or replace function public.trg_order_tools_sum()
returns trigger language plpgsql security definer set search_path = public as $$
declare oid bigint := coalesce(new.order_id, old.order_id); s numeric;
begin
  select coalesce(sum(cost), 0) into s from order_tools where order_id = oid;
  if exists (select 1 from orders where id = oid) then
    insert into order_costs (order_id, tools_cost, updated_at) values (oid, s, now())
    on conflict (order_id) do update set tools_cost = excluded.tools_cost, updated_at = now();
  end if;
  return null;
end $$;
revoke all on function public.trg_order_tools_sum() from public, anon, authenticated;
drop trigger if exists order_tools_sum on public.order_tools;
create trigger order_tools_sum after insert or update or delete on public.order_tools
  for each row execute function public.trg_order_tools_sum();

-- الأدوات اللي بتتحسب أوتوماتيك على أي أوردر جديد (أي حد بيعمل أوردر يقدر يشغّلها)
create or replace function public.apply_auto_tools(p_order bigint)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.has_perm('orders.edit') then raise exception 'مش عندك صلاحية'; end if;
  insert into order_tools (order_id, tool_id, uses)
  select p_order, id, 1 from tools where auto_apply and active
  on conflict do nothing;
end $$;

-- صرف خامات الأوردر: p_deduct=false للأوردرات القديمة (تتحسب التكلفة بس من غير خصم المخزن)
drop function if exists public.consume_order_materials(bigint);
create or replace function public.consume_order_materials(p_order bigint, p_deduct boolean default true)
returns void language plpgsql security definer set search_path = public as $$
declare o record; r record; short text := ''; cost numeric := 0;
begin
  if not public.has_perm('orders.edit') then raise exception 'مش عندك صلاحية'; end if;
  select * into o from orders where id = p_order for update;
  if not found then raise exception 'الأوردر مش موجود'; end if;
  if o.materials_used then return; end if;

  if p_deduct then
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
  end if;

  for r in
    select m.id, m.quantity, sum(pm.quantity * oi.quantity) as need, coalesce(c.avg_cost, 0) as avg_cost
    from order_items oi
    join product_materials pm on pm.product_id = oi.product_id
    join materials m on m.id = pm.material_id
    left join material_costs c on c.material_id = m.id
    where oi.order_id = p_order
    group by m.id, m.quantity, c.avg_cost
  loop
    if p_deduct then
      update materials set quantity = quantity - r.need where id = r.id;
      insert into stock_movements (material_id, kind, quantity, balance, note, order_id)
      values (r.id, 'use', -r.need, r.quantity - r.need, format('أوردر #%s', p_order), p_order);
    end if;
    cost := cost + r.need * r.avg_cost;
  end loop;

  insert into order_costs (order_id, materials_cost, extra_cost, updated_at)
  select p_order, round(cost, 2), coalesce(sum(oi.quantity * p.extra_cost), 0), now()
  from order_items oi left join products p on p.id = oi.product_id where oi.order_id = p_order
  on conflict (order_id) do update set materials_cost = excluded.materials_cost, extra_cost = excluded.extra_cost, updated_at = now();

  update orders set materials_used = true where id = p_order;
end $$;

-- رجوع الخامات: تكلفة الأدوات تفضل زي ما هي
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
  update order_costs set materials_cost = 0, extra_cost = 0, updated_at = now() where order_id = p_order;
  delete from order_costs where order_id = p_order and tools_cost = 0;
  update orders set materials_used = false where id = p_order;
end $$;

-- الحماية
alter table public.tools enable row level security;
alter table public.order_tools enable row level security;

drop policy if exists "tools view" on public.tools;
drop policy if exists "tools write" on public.tools;
create policy "tools view"  on public.tools for select to authenticated using (public.has_perm('materials.cost') or public.has_perm('accounts.view'));
create policy "tools write" on public.tools for all to authenticated using (public.has_perm('materials.cost')) with check (public.has_perm('materials.cost'));

drop policy if exists "order tools view" on public.order_tools;
drop policy if exists "order tools write" on public.order_tools;
create policy "order tools view"  on public.order_tools for select to authenticated using (public.has_perm('materials.cost') or public.has_perm('accounts.view'));
create policy "order tools write" on public.order_tools for all to authenticated using (public.has_perm('materials.cost')) with check (public.has_perm('materials.cost'));

grant select, insert, update, delete on public.tools to authenticated;
grant select, delete on public.order_tools to authenticated;
grant insert (order_id, tool_id, uses), update (uses) on public.order_tools to authenticated;
grant all on public.tools, public.order_tools to service_role;

revoke all on function public.apply_auto_tools(bigint) from public, anon;
revoke all on function public.consume_order_materials(bigint, boolean) from public, anon;
grant execute on function public.apply_auto_tools(bigint) to authenticated;
grant execute on function public.consume_order_materials(bigint, boolean) to authenticated;
