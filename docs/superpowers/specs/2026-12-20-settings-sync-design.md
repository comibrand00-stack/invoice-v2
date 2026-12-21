# مزامنة الإعدادات مع Supabase — تصميم مختصر

التاريخ: 2026-12-20
الملفات المتأثرة: `invoice.html`، ملف SQL جديد `supabase_settings_setup.sql`
مبنى على: فرع `settings-menu` (إعدادات الخط/الحجم/الصفوف + التقريب)

## الهدف

مزامنة إعدادات العرض (الخط، الحجم، الصفوف، ارتفاع الصف، التقريب) مع Supabase لتظهر على كل أجهزة المستخدم — **دون لمس** جداول `invoices` / `items` / `customers` القائمة (لا حذف ولا تعديل ولا إعادة إنشاء).

## الطرق المطروحة

1. **جدول جديد `app_settings`** (مختارة): مخزن مفتاح/قيمة معزول، `create table if not exists`، لا علاقة له بالجداول القائمة.
2. استخدام `invoice_store` القديم (تراثي): بدون SQL لكن يخلط الإعدادات بمخزن الترحيل.

**الاختيار: الطريقة 1** بحسب المستخدم.

## التفاصيل

### قاعدة البيانات (ملف `supabase_settings_setup.sql` — يُلصق مرة واحدة في SQL Editor)

```sql
create table if not exists public.app_settings (
  key text primary key,
  value jsonb not null,
  updated_at bigint not null default 0
);
alter table public.app_settings enable row level security;
drop policy if exists "app_settings_auth" on public.app_settings;
create policy "app_settings_auth" on public.app_settings
  for all to authenticated using (true) with check (true);
```

- آمن بالكامل: `if not exists` + لا أي عبارة حذف على الجداول القائمة.
- بدون realtime (تغييرات محلية تُطبَّق فوراً عند وصولها؛ لا حاجة لبثّ لحظي للإعدادات).
- يستخدم نفس نمط RLS المتبقّي لبقية الجداول.

### قيم المفتاح الواحد

`key = 'display_prefs_v1'` و`value` كائن واحد:

```json
{ "font":"Arial", "tableFont":14.5, "rows":34, "rowHeight":25, "zoom":100, "localAt":1699999999999 }
```

- سطر واحد فقط = تطابق ذرّي (لا حالة نصف محدثة).
- `localAt` = الطابع الزمني لآخر تغيير محلي (ms). عند المقارنة: **الأحدث يفوز**.

### منطق المزامنة في `invoice.html`

- **رفع:** بعد كل تغيير إعداد أو تقريب (نفس نقاط `saveSettings`/`saveZoom` الحالية): بناء القيمة مع `localAt = Date.now()` ثم `rowUpsert('app_settings', { key, value, updated_at })` — يمرّ تلقائياً عبر قائمة الانتظار في وضع بدون اتصال (سلوك `rowUpsert` الحالي كما هو).
- **قراءة:** بعد نجاح `sbLoad()` (أي عند الدخول والاتصال): جلب صف `display_prefs_v1`.
  - الصف موجود و`updated_at` **أقدم** من `localAt` المحلي → نرفع قيمتنا (رفع صامت).
  - الصف موجود **أحدث** → نطبّق قيمته محلياً (`applySettings` + `applyZoom` + `renderZoom` + `syncSettingsControls`) ونحفظها في `localStorage`.
  - لا صف → نرفع قيمتنا الحالية.
- **بدون اتصال / وضع أوفلاين:** لا تغيير — كل شيء يعمل من `localStorage` كالمعتاد، والرفع يُنفَّذ لاحقاً عبر `syncPending` عند الدخول.
- **الجداول الثلاثة القائمة:** الكود الجديد لا يستدعي أي دالة عليها — لا `rowDelete` ولا استعلام حذف في هذا المسار إطلاقاً.

### عدد الصفوف والصفحة

لا تغيير: `ROWS` يُقرأ من الإعدادات المحلية كما هو؛ عند تطبيق إعدادات بعيدة تُعاد بناء الصفوف بنفس `rebuildRows` الحالي إن اختلف العدد.

## ما ليس ضمن العمل

- realtime للإعدادات، إعدادات لكل مستخدم/جهاز منفصلة، مزامنة أي شيء آخر (ملفات الفواتير نفسها كما هي).

## ما تبقى للمطوّر

الملف SQL الجديد، دوال الرفع/القراءة، وربطها بنقاط الحفظ الحالية والإقلاع، مع التحقق: تغيير إعداد على جهاز A ثم فتح جهاز B يظهر الإعداد نفسه؛ حذف/عدم وجود الجدول لا يعطّل البرنامج (يسقط إلى localStorage)؛ ولا استعلام واحد يمسّ `invoices`/`items`/`customers`.
