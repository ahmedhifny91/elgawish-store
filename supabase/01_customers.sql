-- =====================================================================
-- الجاويش استور - الخطوة ١: المستخدمين والعملاء
-- شغّل الملف ده مرة واحدة من Supabase: SQL Editor > New query > Run
-- =====================================================================

-- ملف تعريف لكل مستخدم (الاسم اللي بيظهر في التطبيق)
create table if not exists public.profiles (
  id          uuid primary key references auth.users(id) on delete cascade,
  full_name   text not null default '',
  role        text not null default 'staff' check (role in ('admin','staff')),
  created_at  timestamptz not null default now()
);

-- إنشاء ملف تعريف تلقائياً لما تضيف مستخدم جديد من لوحة Supabase
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, full_name)
  values (new.id, coalesce(new.raw_user_meta_data->>'full_name', split_part(new.email, '@', 1)))
  on conflict (id) do nothing;
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ملفات تعريف للمستخدمين الموجودين بالفعل (لو أضفتهم قبل تشغيل الملف)
insert into public.profiles (id, full_name)
select id, split_part(email, '@', 1) from auth.users
on conflict (id) do nothing;

-- العملاء
create table if not exists public.customers (
  id          bigint generated always as identity primary key,
  name        text not null check (length(trim(name)) > 0),
  phone       text not null check (length(trim(phone)) > 0),
  phone2      text,
  city        text default 'أسوان',
  address     text,
  notes       text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  created_by  uuid default auth.uid() references auth.users(id) on delete set null
);

-- رقم التليفون ميتكررش لعميلين
create unique index if not exists customers_phone_key on public.customers (phone);
create index if not exists customers_name_idx on public.customers (name);

create or replace function public.touch_updated_at()
returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end $$;

drop trigger if exists customers_touch on public.customers;
create trigger customers_touch before update on public.customers
  for each row execute function public.touch_updated_at();

-- =====================================================================
-- الحماية: مفيش أي حد يشوف أو يعدل البيانات غير المستخدمين المسجلين
-- =====================================================================
alter table public.profiles  enable row level security;
alter table public.customers enable row level security;

drop policy if exists "profiles read"  on public.profiles;
drop policy if exists "profiles self update" on public.profiles;
create policy "profiles read" on public.profiles
  for select to authenticated using (true);
create policy "profiles self update" on public.profiles
  for update to authenticated using (id = auth.uid()) with check (id = auth.uid());

drop policy if exists "customers team access" on public.customers;
create policy "customers team access" on public.customers
  for all to authenticated using (true) with check (true);

-- صلاحيات الوصول للمستخدمين المسجلين بس (مطلوبة لو "Grant API access" مش متعلّم)
revoke all on public.profiles, public.customers from anon;
grant select, update on public.profiles to authenticated;
grant select, insert, update, delete on public.customers to authenticated;
grant all on public.profiles, public.customers to service_role;
