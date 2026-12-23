-- =====================================================================
-- تكلفة المنتج الكاملة: الخامات + الأدوات والمستهلكات + أحبار الطابعة + المصنعية
-- الأدوات والأحبار تُحدَّد على المنتج نفسه، فتدخل في السعر المقترح،
-- وتُحمَّل على الطلب تلقائياً حسب المنتجات وكمياتها.
-- التحميل التلقائي (tools.auto_apply) أصبح للطلبات الخاصة فقط (بلا منتجات مسجّلة) منعاً للازدواج.
-- =====================================================================

-- uses = عدد مرات الاستخدام للقطعة الواحدة (يقبل الكسور: 1/20 إذا كانت المرة الواحدة تنتج ٢٠ قطعة)
create table if not exists public.product_tools (
  product_id  bigint not null references public.products(id) on delete cascade,
  tool_id     bigint not null references public.tools(id) on delete restrict,
  uses        numeric(14,6) not null default 1 check (uses > 0),
  primary key (product_id, tool_id)
);
create index if not exists product_tools_tool_idx on public.product_tools (tool_id);

create table if not exists public.product_inks (
  product_id  bigint not null references public.products(id) on delete cascade,
  ink_type    text not null,
  uses        numeric(14,6) not null default 1 check (uses > 0),
  primary key (product_id, ink_type)
);

alter table public.product_tools enable row level security;
alter table public.product_inks  enable row level security;

drop policy if exists "product tools view" on public.product_tools;
drop policy if exists "product tools write" on public.product_tools;
create policy "product tools view"  on public.product_tools for select to authenticated
  using (public.has_perm('materials.view') or public.has_perm('orders.view'));
create policy "product tools write" on public.product_tools for all to authenticated
  using (public.has_perm('materials.edit')) with check (public.has_perm('materials.edit'));

drop policy if exists "product inks view" on public.product_inks;
drop policy if exists "product inks write" on public.product_inks;
create policy "product inks view"  on public.product_inks for select to authenticated
  using (public.has_perm('materials.view') or public.has_perm('orders.view'));
create policy "product inks write" on public.product_inks for all to authenticated
  using (public.has_perm('materials.edit')) with check (public.has_perm('materials.edit'));

grant select, insert, update, delete on public.product_tools, public.product_inks to authenticated;
grant all on public.product_tools, public.product_inks to service_role;

-- مصدر التحميل على الطلب: manual يدوي، product من المنتج، auto تلقائي
alter table public.order_tools add column if not exists source text not null default 'manual' check (source in ('manual','product','auto'));
alter table public.order_inks  add column if not exists source text not null default 'manual' check (source in ('manual','product','auto'));
alter table public.order_tools alter column uses type numeric(14,6);

-- =====================================================================
-- تكلفة القطعة بالتفصيل (دالة داخلية، لا يستدعيها المتصفح)
-- =====================================================================
create or replace function public.product_cost_parts()
returns table (product_id bigint, material_cost numeric, tools_cost numeric, ink_cost numeric, extra_cost numeric)
language sql stable security definer set search_path = public as $$
  select p.id,
    coalesce((select sum(pm.quantity * coalesce(c.avg_cost, 0)) from product_materials pm
              left join material_costs c on c.material_id = pm.material_id where pm.product_id = p.id), 0),
    coalesce((select sum(pt.uses * t.per_use_cost) from product_tools pt
              join tools t on t.id = pt.tool_id where pt.product_id = p.id), 0),
    coalesce((select sum(pi.uses * i.per_order_cost) from product_inks pi
              join inks i on i.ink_type = pi.ink_type and i.active where pi.product_id = p.id), 0),
    p.extra_cost
  from products p
$$;
revoke all on function public.product_cost_parts() from public, anon, authenticated;

-- تكلفة كل منتج (لمن لديه صلاحية التكلفة فقط)
drop function if exists public.product_costs();
create function public.product_costs()
returns table (product_id bigint, material_cost numeric, tools_cost numeric, ink_cost numeric, extra_cost numeric, total_cost numeric)
language sql stable security definer set search_path = public as $$
  select c.product_id, c.material_cost, c.tools_cost, c.ink_cost, c.extra_cost,
         c.material_cost + c.tools_cost + c.ink_cost + c.extra_cost
  from product_cost_parts() c
  where public.has_perm('materials.cost')
$$;
revoke all on function public.product_costs() from public, anon;
grant execute on function public.product_costs() to authenticated;

-- سعر البيع: المحدد يدوياً، أو المقترح من التكلفة الكاملة + هامش الربح (لأقرب ٥ جنيهات)
create or replace function public.product_prices()
returns table (product_id bigint, price numeric)
language sql stable security definer set search_path = public as $$
  select p.id,
         coalesce(p.sell_price,
           ceil((c.material_cost + c.tools_cost + c.ink_cost + c.extra_cost) * (1 + p.margin_percent / 100) / 5) * 5)::numeric(14,2)
  from products p join product_cost_parts() c on c.product_id = p.id
  where public.has_perm('orders.view') or public.has_perm('materials.view')
$$;

-- =====================================================================
-- تحميل الأدوات والأحبار على الطلب
-- =====================================================================

-- الحبر القادم من المنتجات تُحسب تكلفته في apply_auto_tools، وغيره بمعدل كل الأحبار النشطة
create or replace function public.trg_order_ink_cost()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.source <> 'product' then
    new.cost := round(coalesce((select sum(per_order_cost) from inks where active), 0), 2);
  end if;
  return new;
end $$;

-- تُستدعى عند إنشاء الطلب وعند تغيير أصنافه؛ لا تمس ما أُضيف يدوياً
create or replace function public.apply_auto_tools(p_order bigint)
returns void language plpgsql security definer set search_path = public as $$
declare ink numeric;
begin
  if not public.has_perm('orders.edit') then raise exception 'ليست لديك صلاحية لتنفيذ هذه العملية'; end if;
  delete from order_tools where order_id = p_order and source <> 'manual';
  delete from order_inks  where order_id = p_order and source <> 'manual';

  if exists (select 1 from order_items where order_id = p_order and product_id is not null) then
    insert into order_tools (order_id, tool_id, uses, source)
    select p_order, pt.tool_id, sum(pt.uses * oi.quantity), 'product'
    from order_items oi join product_tools pt on pt.product_id = oi.product_id
    where oi.order_id = p_order group by pt.tool_id
    on conflict do nothing;

    select round(sum(oi.quantity * pi.uses * i.per_order_cost), 2) into ink
    from order_items oi
    join product_inks pi on pi.product_id = oi.product_id
    join inks i on i.ink_type = pi.ink_type and i.active
    where oi.order_id = p_order;
    if ink > 0 then
      insert into order_inks (order_id, cost, source) values (p_order, ink, 'product') on conflict do nothing;
    end if;
  else
    insert into order_tools (order_id, tool_id, uses, source)
    select p_order, id, 1, 'auto' from tools where auto_apply and active
    on conflict do nothing;
    if exists (select 1 from inks where active and per_order_cost > 0) then
      insert into order_inks (order_id, source) values (p_order, 'auto') on conflict do nothing;
    end if;
  end if;
end $$;

-- التحديث اللحظي
do $$
declare t text;
begin
  foreach t in array array['product_tools','product_inks'] loop
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;
