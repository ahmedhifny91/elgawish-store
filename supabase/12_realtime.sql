-- التحديث اللحظي بين الأجهزة: إضافة الجداول لـ supabase_realtime (RLS بيفضل مطبّق على اللي يوصل لكل مستخدم)
do $$
declare t text;
begin
  foreach t in array array['customers','materials','material_costs','stock_movements','purchase_invoices','purchase_costs','products','product_materials','orders','order_items','payments','order_costs','expenses','tools','order_tools','store_settings'] loop
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;
