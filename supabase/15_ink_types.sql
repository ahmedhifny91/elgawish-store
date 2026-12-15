-- =====================================================================
-- أنواع الأحبار: فوتو وسبلميشن (كل نوع له ألوانه ورصيده)، وشراء المجموعة يكون لنوع محدد
-- =====================================================================
alter table public.inks add column if not exists ink_type text not null default 'فوتو';
grant insert (ink_type), update (ink_type) on public.inks to authenticated;

insert into public.inks (name, color, sort, ink_type)
select v.name, v.color, v.sort, 'سبلميشن'
from (values ('أسود', '#1f1f1f', 1), ('أزرق', '#00a3e0', 2), ('أحمر', '#d6246e', 3), ('أصفر', '#f2c500', 4)) v(name, color, sort)
where not exists (select 1 from public.inks where ink_type = 'سبلميشن');

drop function if exists public.ink_purchase(bigint, numeric, numeric, date, text, boolean);
create or replace function public.ink_purchase(p_ink bigint, p_count numeric, p_total numeric,
  p_date date default current_date, p_method text default 'نقداً', p_expense boolean default true, p_type text default null)
returns void language plpgsql security definer set search_path = public as $$
declare n int; unit numeric; r record; lbl text;
begin
  if not public.has_perm('materials.cost') then raise exception 'ليست لديك صلاحية لتنفيذ هذه العملية'; end if;
  if p_expense and not public.has_perm('expenses.edit') then raise exception 'ليست لديك صلاحية تسجيل المصروفات'; end if;
  if coalesce(p_count, 0) <= 0 or coalesce(p_total, -1) < 0 then raise exception 'يرجى إدخال العدد والسعر بشكل صحيح'; end if;

  if p_ink is null then
    if p_type is null then raise exception 'يرجى اختيار نوع الحبر'; end if;
    select count(*) into n from inks where active and in_set and ink_type = p_type;
    if n = 0 then raise exception 'لا توجد ألوان ضمن مجموعة الحبر %', p_type; end if;
    lbl := format('أحبار %s: مجموعة × %s', p_type, trim_scale(p_count));
  else
    select 1, format('حبر %s %s × %s', ink_type, name, trim_scale(p_count)) into n, lbl from inks where id = p_ink;
    if not found then raise exception 'اللون غير موجود'; end if;
  end if;
  unit := p_total / (p_count * n);

  for r in select * from inks where (p_ink is null and active and in_set and ink_type = p_type) or id = p_ink for update loop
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
revoke all on function public.ink_purchase(bigint, numeric, numeric, date, text, boolean, text) from public, anon;
grant execute on function public.ink_purchase(bigint, numeric, numeric, date, text, boolean, text) to authenticated;

-- نص النفاد يذكر النوع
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
    values (auth.uid(), 'update', 'inks', p_ink::text, format('نفاد عبوة حبر %s %s · المتبقي %s', r.ink_type, r.name, trim_scale(r.quantity - 1)));
  end if;
end $$;

-- تصنيف الطابعات الحالية: 'طباعة وأحبار' أصبح 'طباعة' (الأحبار لها قسمها)
update public.tools set category = 'طباعة' where category = 'طباعة وأحبار';
