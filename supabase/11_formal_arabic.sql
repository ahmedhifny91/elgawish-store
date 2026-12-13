-- تحويل رسائل قاعدة البيانات للعربية الفصحى (طُبِّق عبر Supabase MCP بتاريخ 2026-12-13)
-- تم استبدال النصوص داخل الدوال (record_*, produce_product, consume/return_order_materials, apply_auto_tools, set_material_cost)
-- بإعادة إنشاء كل دالة من pg_get_functiondef بعد الاستبدال، إضافة إلى:
update public.payments set method = 'نقداً' where method = 'كاش';
update public.expenses set method = 'نقداً' where method = 'كاش';
alter table public.payments alter column method set default 'نقداً';
alter table public.expenses alter column method set default 'نقداً';
update public.expenses set category = 'كهرباء ومياه وغاز' where category = 'كهربا ومياه وغاز';
update public.expenses set category = 'إنترنت واتصالات' where category = 'إنترنت وموبايل';
update public.expenses set category = 'تغليف وحقائب' where category = 'تغليف وشنط';
update public.profiles set job_title = 'مدير' where job_title = 'أدمن';
update public.stock_movements set note = replace(note, 'أوردر #', 'طلب #') where note like '%أوردر #%';
