-- =====================================================================
-- تكلفة المنتج بالدفعة: تُدخل كميات الدفعة كاملة وعدد القطع الناتجة، وتُحفظ الكميات للقطعة الواحدة
-- مع دقة ٦ أرقام للخامات (1/15 كانت تُحفظ 0.067)، وتقريب المصروف من المخزون إلى ٣ أرقام
-- =====================================================================
alter table public.products add column if not exists batch_qty numeric(12,2) not null default 1 check (batch_qty > 0);
alter table public.product_materials alter column quantity type numeric(16,6);

-- السعر المقترح: تقريب التكلفة إلى قرش أولاً حتى لا يرفع كسرٌ ضئيل السعر ٥ جنيهات
create or replace function public.product_prices()
returns table (product_id bigint, price numeric)
language sql stable security definer set search_path = public as $$
  select p.id,
         coalesce(p.sell_price,
           ceil(round((c.material_cost + c.tools_cost + c.ink_cost + c.extra_cost) * (1 + p.margin_percent / 100), 2) / 5) * 5)::numeric(14,2)
  from products p join product_cost_parts() c on c.product_id = p.id
  where public.has_perm('orders.view') or public.has_perm('materials.view')
$$;

create or replace function public.consume_order_materials(p_order bigint, p_deduct boolean default true)
returns void language plpgsql security definer set search_path = public as $$
declare o record; r record; short text := ''; cost numeric := 0;
begin
  if not public.has_perm('orders.edit') then raise exception 'ليست لديك صلاحية لتنفيذ هذه العملية'; end if;
  select * into o from orders where id = p_order for update;
  if not found then raise exception 'الطلب غير موجود'; end if;
  if o.materials_used then return; end if;

  if p_deduct then
    for r in
      select m.id, m.name, m.unit, m.quantity, round(sum(pm.quantity * oi.quantity), 3) as need
      from order_items oi
      join product_materials pm on pm.product_id = oi.product_id
      join materials m on m.id = pm.material_id
      where oi.order_id = p_order
      group by m.id, m.name, m.unit, m.quantity
    loop
      if r.quantity < r.need then
        short := short || format(E'\n• %s: المطلوب %s %s والمتاح %s', r.name, r.need, r.unit, round(r.quantity, 3));
      end if;
    end loop;
    if short <> '' then raise exception 'الخامات التالية غير كافية لتنفيذ الطلب:%', short; end if;
  end if;

  for r in
    select m.id, m.quantity, sum(pm.quantity * oi.quantity) as exact, round(sum(pm.quantity * oi.quantity), 3) as need, coalesce(c.avg_cost, 0) as avg_cost
    from order_items oi
    join product_materials pm on pm.product_id = oi.product_id
    join materials m on m.id = pm.material_id
    left join material_costs c on c.material_id = m.id
    where oi.order_id = p_order
    group by m.id, m.quantity, c.avg_cost
  loop
    if p_deduct and r.need > 0 then
      update materials set quantity = quantity - r.need where id = r.id;
      insert into stock_movements (material_id, kind, quantity, balance, note, order_id)
      values (r.id, 'use', -r.need, r.quantity - r.need, format('طلب #%s', p_order), p_order);
    end if;
    cost := cost + r.exact * r.avg_cost;
  end loop;

  insert into order_costs (order_id, materials_cost, extra_cost, updated_at)
  select p_order, round(cost, 2), coalesce(sum(oi.quantity * p.extra_cost), 0), now()
  from order_items oi left join products p on p.id = oi.product_id where oi.order_id = p_order
  on conflict (order_id) do update set materials_cost = excluded.materials_cost, extra_cost = excluded.extra_cost, updated_at = now();

  update orders set materials_used = true where id = p_order;
end $$;

create or replace function public.produce_product(p_product bigint, p_count numeric, p_note text default null)
returns void language plpgsql security definer set search_path = public as $$
declare r record; pname text; short text := '';
begin
  if not public.has_perm('materials.edit') then raise exception 'ليست لديك صلاحية صرف الخامات'; end if;
  if p_count is null or p_count <= 0 then raise exception 'يجب أن يكون العدد أكبر من صفر'; end if;
  select name into pname from products where id = p_product;
  if pname is null then raise exception 'المنتج غير موجود'; end if;
  for r in select m.id, m.name, m.unit, m.quantity, round(pm.quantity * p_count, 3) as need
           from product_materials pm join materials m on m.id = pm.material_id
           where pm.product_id = p_product for update of m loop
    if r.quantity < r.need then
      short := short || format(E'\n• %s: المطلوب %s %s والمتاح %s', r.name, r.need, r.unit, r.quantity);
    end if;
  end loop;
  if short <> '' then raise exception 'الخامات التالية غير كافية:%', short; end if;
  if not exists (select 1 from product_materials where product_id = p_product) then
    raise exception 'لم تُحدَّد خامات لهذا المنتج بعد';
  end if;
  for r in select material_id, round(quantity * p_count, 3) as need from product_materials
           where product_id = p_product and round(quantity * p_count, 3) > 0 loop
    perform public.record_use(r.material_id, r.need, coalesce(p_note, format('تصنيع %s × %s', p_count, pname)), p_product);
  end loop;
end $$;
