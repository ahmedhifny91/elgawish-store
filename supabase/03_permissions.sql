-- =====================================================================
-- الجاويش استور: المالك + المسمى الوظيفي + صلاحيات لكل مستخدم
-- =====================================================================

alter table public.profiles add column if not exists is_owner    boolean not null default false;
alter table public.profiles add column if not exists job_title   text    not null default 'موظف';
alter table public.profiles add column if not exists permissions text[]  not null default '{}';

-- المالك الوحيد: الحساب اللي كان أدمن (إيميل شخصي)
update public.profiles set is_owner = true, job_title = 'المالك'
where role = 'admin'
  and not exists (select 1 from public.profiles where is_owner);

alter table public.profiles drop column if exists role;

-- مالك واحد بس في السيستم
create unique index if not exists profiles_single_owner on public.profiles (is_owner) where is_owner;

-- محدش يعدّل ملفه أو صلاحياته من المتصفح؛ كل التعديلات عن طريق خدمة admin-users
drop policy if exists "profiles self update" on public.profiles;
revoke update on public.profiles from authenticated;

-- هل المستخدم الحالي عنده الصلاحية دي؟ (المالك عنده كل حاجة)
create or replace function public.has_perm(p text)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select is_owner or p = any(permissions) from public.profiles where id = auth.uid()), false)
$$;
revoke all on function public.has_perm(text) from public, anon;
grant execute on function public.has_perm(text) to authenticated, service_role;

-- العملاء حسب الصلاحيات
drop policy if exists "customers team access" on public.customers;
drop policy if exists "customers view"   on public.customers;
drop policy if exists "customers insert" on public.customers;
drop policy if exists "customers update" on public.customers;
drop policy if exists "customers delete" on public.customers;
create policy "customers view"   on public.customers for select to authenticated using (public.has_perm('customers.view'));
create policy "customers insert" on public.customers for insert to authenticated with check (public.has_perm('customers.edit'));
create policy "customers update" on public.customers for update to authenticated using (public.has_perm('customers.edit')) with check (public.has_perm('customers.edit'));
create policy "customers delete" on public.customers for delete to authenticated using (public.has_perm('customers.delete'));

-- المستخدم الجديد بيبدأ "موظف" بصلاحية مشاهدة العملاء بس، والمالك يعدّل
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, full_name, job_title, permissions)
  values (new.id,
          coalesce(new.raw_user_meta_data->>'full_name', split_part(new.email, '@', 1)),
          'موظف', array['customers.view'])
  on conflict (id) do nothing;
  return new;
end $$;
