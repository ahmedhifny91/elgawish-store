-- فواتير PDF في مخزن خاص (invoices) + لينكات قصيرة صالحة ٣٠ يوم
-- العميل بيفتح: https://ahmedhifny91.github.io/elgawish-store/?i=CODE
-- والـ Edge Function "invoice-link" بتديله لينك مؤقت (٥ دقايق) للملف
create table if not exists public.invoice_links (
  code        text primary key check (code ~ '^[A-Za-z0-9]{8,16}$'),
  order_id    bigint not null references public.orders(id) on delete cascade,
  path        text not null,
  expires_at  timestamptz not null default now() + interval '30 days',
  created_at  timestamptz not null default now(),
  created_by  uuid default auth.uid() references auth.users(id) on delete set null
);
-- (شوف قاعدة البيانات للسياسات: bucket خاص + رفع وقراءة للي عنده orders.view)
