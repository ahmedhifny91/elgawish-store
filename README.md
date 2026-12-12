# الجاويش استور - نظام الإدارة

نظام إدارة لمتجر الجاويش للمنتجات اليدوية (أسوان): العملاء، الخامات والمخزن، الأوردرات والفواتير، والحسابات.
الكود هنا على GitHub، والبيانات محفوظة في Supabase ومحمية بتسجيل الدخول.

| الخطوة | المحتوى | الحالة |
|---|---|---|
| ١ | تسجيل الدخول + العملاء | ✅ جاهزة |
| ٢ | الخامات والمخزن وحساب التكلفة وهامش الربح | قريباً |
| ٣ | الأوردرات والعربون والفواتير | قريباً |
| ٤ | الحسابات والداشبورد | قريباً |

---

## خطوات التشغيل لأول مرة (حوالي ١٥ دقيقة)

### ١) تجهيز Supabase
1. من [supabase.com/dashboard](https://supabase.com/dashboard) اعمل **New project** باسم `elgawish`، واختار المنطقة **Frankfurt (eu-central-1)** لأنها الأقرب لمصر.
2. افتح **SQL Editor > New query**، الصق محتوى الملف [`supabase/01_customers.sql`](supabase/01_customers.sql) ودوس **Run**.
3. من **Authentication > Sign In / Providers** اقفل **Allow new users to sign up**، علشان محدش غريب يقدر يعمل حساب.
4. من **Authentication > Users > Add user > Create new user** ضيف كل واحد فيكم:
   - الإيميل: اسم المستخدم + `@elgawish.app`، مثلاً `nourhan@elgawish.app` و `ahmed@elgawish.app`
   - كلمة سر قوية
   - علّم على **Auto Confirm User**
   
   في التطبيق بتكتب اسم المستخدم بس (`nourhan`) وكلمة السر.
5. من **Project Settings > API Keys** انسخ:
   - **Project URL**
   - **anon / publishable key** (المفتاح ده معمول إنه يبقى في التطبيق، والبيانات محمية بالدخول. أما مفتاح `service_role` أو `secret` فمتشاركهوش مع حد أبداً)

### ٢) ربط GitHub ونشر التطبيق
1. في المستودع: **Settings > Secrets and variables > Actions > تبويب Variables > New repository variable**، وضيف:
   - `VITE_SUPABASE_URL` = الـ Project URL
   - `VITE_SUPABASE_ANON_KEY` = الـ anon / publishable key
2. **Settings > Pages > Source**: اختار **GitHub Actions**.
   - ملاحظة: GitHub Pages ببلاش للمستودعات العامة بس. لو المستودع خاص والحساب مجاني، يا إما تخليه عام من **Settings > General > Change visibility** (آمن، لأن الكود مفيهوش أي بيانات عملاء)، يا إما تشترك في GitHub Pro.
3. من تبويب **Actions** شغّل **Deploy to GitHub Pages** (Run workflow). بعد دقيقتين التطبيق هيبقى على:
   `https://ahmedhifny91.github.io/elgawish-store/`

على الموبايل: افتح الرابط من Chrome واختار **Add to Home screen** علشان يبقى زي التطبيق.

---

## التشغيل على الكمبيوتر (للتطوير)
```bash
cp .env.example .env.local   # وحط فيه بيانات Supabase
npm install
npm run dev
```
