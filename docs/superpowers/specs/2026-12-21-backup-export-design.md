# تصدير النسخة الاحتياطية

التاريخ: 2026-12-21

## الهدف

زر في الإعدادات يصدّر ملف JSON واحداً بكل البيانات المحلية، ليكون نسخة احتياطية قابلة للاحتفاظ بها.

## التفاصيل

- الشكل: `{ app:'invoice-app', version:'20261221c', exportedAt:<ISO>, data:{...} }`
- `data` يضم كل المفاتيح المخزّنة إن وُجدت: `invoice_settings_v1` (منها الوحدات)، `invoice_zoom_v1`، `invoice_items_v1`، `invoice_history_v1`، `invoice_customers_v1`، `invoice_draft_v1`.
- اسم الملف: `invoice-backup-YYYY-MM-DD.json` (بتاريخ UTC).
- التنزيل: Blob → رابط مؤقت → عنصر `<a download>` → إزالة الرابط.
- الدوال: `buildBackup()`، `backupFilename(date)`، `exportBackup()` (الزر `#exportBackup` في نافذة الإعدادات).
- لا يمسّ Supabase ولا يعدّل أي بيانات.

## غير هدف

- الاستيراد/الاستعادة (مؤجّل بقرار المستخدم).
- تصدير CSV أو PDF (الطباعة متاحة أصلاً).
