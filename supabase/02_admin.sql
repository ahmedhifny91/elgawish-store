-- =====================================================================
-- الجاويش استور: تعيين الأدمن
-- شغّله مرة واحدة بعد ما تعمل يوزرك بإيميلك الشخصي
-- بيخلي أي يوزر إيميله مش @elgawish.app أدمن (يعني يوزرك أنت)
-- =====================================================================
insert into public.profiles (id, full_name)
select id, split_part(email, '@', 1) from auth.users
on conflict (id) do nothing;

update public.profiles p set role = 'admin'
from auth.users u
where u.id = p.id and u.email not like '%@elgawish.app';

select u.email, p.full_name, p.role
from public.profiles p join auth.users u on u.id = p.id;

-- صلاحية لخدمة إدارة المستخدمين (Edge Function)
grant all on public.profiles, public.customers to service_role;
