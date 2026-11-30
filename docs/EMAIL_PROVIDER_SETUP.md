# إعداد البريد — Knozo، 2026-11-28

## الموجود فعليًا

Resend SDK في mail/provider.js، وليس SMTP. المالك أكد وصول اختبار Postman وأرفق الرسالة من Knozo <no-reply@mail.knozo.tech>. الصور تؤكد domain Verified وDKIM وسجلات الإرسال. هذه قرينة إعداد المالك، وليست اختبار إرسال من النسخة المعدلة. هذه الجولة أرسلت صفر رسائل حقيقية، ولم تختبر webhook عام أو bounce حقيقيًا.

## المتغيرات على بيئة السيرفر

```
RESEND_API_KEY=<secret>
RESEND_WEBHOOK_SECRET=<signing secret>
RESEND_FROM_NAME=Knozo
RESEND_FROM_EMAIL=no-reply@mail.knozo.tech
EMAIL_TEST_RECIPIENT=<approved owner inbox>
WEEKLY_EMAIL_ENABLED=false
WEEKLY_DIGEST_MIN_AGE_DAYS=7
WEEKLY_DIGEST_OPEN_COOLDOWN_DAYS=14
```

EMAIL_FROM اختياري له أولوية على RESEND_FROM_NAME/EMAIL؛ احذفه إذا كان قديمًا أو اختر قيمة كاملة صحيحة. EMAIL_REPLY_TO اختياري لعنوان يستقبل ردودًا بالفعل. JWT_SECRET مطلوب لتوقيع رابط الحملة وإلغاء الاشتراك، وWEB_ORIGIN يجب أن يكون أصل HTTPS النهائي. لا توضع المفاتيح في الإضافة أو JavaScript المتصفح ولا ترسل قيمها في screenshots. تغيير environment في جهازك لا يضمن تغييره في خدمة السيرفر؛ يلزم إدراجه في بيئة التشغيل عند النشر.

## DNS وwebhook

احتفظ بقيم DKIM وCNAME المعروضة في حساب Resend حرفيًا. الصور الحالية تعرض resend._domainkey.mail وrsend.mail وsend.mail وDMARC عند _dmarc بقيمة v=DMARC1; p=none;. لا تستبدل قيم حسابك بقيم عامة من مثال. ربط www بالجذر مستقل عن توثيق إرسال mail.knozo.tech، ولا ينشئ صندوق استقبال. receiving غير مطلوب للإرسال.

webhook في `/api/v1/webhooks/resend`؛ تركيبه في index.js وRoutes/emailWebhookRoute.js. يجب أن يكون URL عامًا HTTPS بشهادة صحيحة؛ المسار الخام للتحقق من التوقيع يسبق JSON parser. فعل أحداث delivered وbounced وcomplained وfailed المدعومة، وضع signing secret في RESEND_WEBHOOK_SECRET. لا يكفي حفظ URL في لوحة المزود لإثبات وصوله؛ راجع نتيجة delivery في Resend ثم EmailDelivery في التطبيق بعد نشر النسخة الصحيحة.

## القبول قبل تفعيل الإرسال الآلي

راجع HTTPS وWEB_ORIGIN وGoogle callback، انشر نسخة مراجعة إلى بيئة اختبار مع قاعدة مستقلة ومفاتيح sandbox حيث يلزم. اعمل preview بحساب Free وPro؛ لا يتغير history. بعد ذلك نفذ اختبارًا واحدًا إلى الصندوق المعتمد، وافحص receipt ثم webhook delivered. تحقق من إعادة تشغيل webhook بنفس المعرف دون تكرار، ومن حفظ إلغاء الاشتراك ومنع غير Pro والمستخدم غير الموافق. لا تختبر bounce بإرسال إلى عناوين عشوائية ولا تطلق bulk mail. انتقل للتفعيل بعد مراجعة النتائج وموافقة المالك على النشر والتشغيل.

## ما يحتاج استكمالًا خارجيًا

فحص SSH نجح، لكنه أظهر Node 20.20.2 مقابل شرط المشروع >=24، والشهادة الموجودة تخص اسم Azure القديم؛ شهادة knozo.tech لم تثبت. المستخدم أفاد أن OAuth وstaging (النقطة السادسة) لم يكتملا. لا يثبت اختبار Postman أن مسار digest والـOAuth والـwebhook يعملون على النسخة الجديدة المنشورة. تحديث Node والشهادة وتهيئة Google وقاعدة staging والنشر تجري كتغيير منفصل مراجع؛ لم تنفذ تلقائيًا.
