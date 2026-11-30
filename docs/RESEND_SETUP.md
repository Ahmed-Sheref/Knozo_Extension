# ترحيل البريد إلى Resend

## المنفذ والمتحقق محليًا

mail/provider.js هو adapter للمزود؛ business logic يستخدم sendWeeklyEmail ولا يستدعي SDK مباشرة. أُزيل @sendgrid/mail من package.json والـlockfile بعد نقل مسار التشغيل. scripts/check-sendgrid.js محفوظ كإشعار تقاعد دون اتصال بالمزود؛ التقارير القديمة تصف تاريخ المشروع ولا تُستخدم كإرشادات حالية.

الإعدادات: RESEND_API_KEY وEMAIL_FROM وEMAIL_REPLY_TO الاختياري وRESEND_WEBHOOK_SECRET وEMAIL_TEST_RECIPIENT. لا توجد قيمة مفترضة للمرسل أو صندوق الاختبار. يجب أن يساوي صندوق الاختبار بريد Google الموثق للحساب الذي ينفذ Test، لمنع إرسال محتوى حساب إلى عنوان آخر. لم تتوفر إعدادات Resend المطلوبة عند الفحص؛ لم تُرسل رسالة حقيقية.

- Test: endpoint POST /web/api/weekly-email/test أو /api/web/weekly-email/test مع JWT في مسار الإضافة. يستخدم Idempotency-Key مستقلًا وسجل EmailDelivery من kind=test. لا يكتب User.lastWeeklyEmailAt أو Content.lastPickedAt ولا يغير التفضيلات أو الحصة الأسبوعية.
- Preview: GET /web/api/weekly-email/preview، HTML ونص من القالب الحقيقي دون إرسال أو كتابة. الواجهة تعرض النص بأمان عبر textContent.
- Weekly: claim ذري للمستخدم، مفتاح idempotency ثابت لمحاولة التسليم، تاريخ التسليم والاختيارات يتغيران بعد قبول المزود. سجلات accepted غير المكتملة تُستكمل عند بدء الخادم أو دورة cron. قبول المزود لا يعني وصول inbox.
- retries: ثلاث محاولات محدودة للـ429/5xx/transport، مع نفس payload والمفتاح وtimeout لكل طلب. الأخطاء الدائمة لا تعاد؛ الحالات الغامضة تبقى للمراجعة بدل إرسال تلقائي قد يكرر الرسالة.
- الجدولة معطلة ما لم WEEKLY_EMAIL_ENABLED=true؛ prelaunch يرفض تفعيلها. لا يوجد تصريح بإرسال جماعي.

## Webhook وإلغاء الاشتراك

المسار https://api.knozo.tech/api/v1/webhooks/resend يقرأ raw bytes قبل JSON ويتحقق بواسطة Resend SDK/Svix من التوقيع والتوقيت. أحداث delivered وbounced وcomplained وfailed وsuppressed تحدث السجل؛ bounce/complaint يمنعان إرسالًا لاحقًا دون تبديل تفضيل المستخدم. المعالجة قابلة للتكرار؛ فشل الحفظ أو وصول الحدث قبل حفظ providerId يعيد 503 ليُعاد الحدث.

GET /web/unsubscribe يعرض تأكيدًا فقط. POST ينفذ إلغاءً idempotent باستخدام JWT محدود الغرض والـaudience والـissuer والانتهاء. الرسائل الفعلية تحمل List-Unsubscribe وList-Unsubscribe-Post. اترك هذا المسار والـwebhooks متاحين في Nginx حتى عند تقييد بقية prelaunch.

## المطلوب من المالك

تحديث إعداد المرسل: يدعم adapter الآن RESEND_FROM_EMAIL مع RESEND_FROM_NAME الاختياري، إلى جانب EMAIL_FROM الكامل المتوافق مع الإعداد السابق. إذا كان EMAIL_FROM غير فارغ فإنه يأخذ الأولوية؛ استخدم طريقة واحدة لتجنب اختلاف المرسل. check-resend.mjs يستخدم نفس resolver، ولا يلزم إضافة SDK أو منطق إرسال جديد في frontend.

دليل قدمه المالك: صور Gmail تظهر وصول رسالة Postman بعنوان Knozo - Test Email من no-reply@mail.knozo.tech، وصورة Resend السابقة تعرض mail.knozo.tech بحالة Verified والإرسال مفعّلًا. هذا يثبت اختبار الإرسال المباشر لذلك العنوان، وليس تشغيل Test/Weekly داخل Knozo أو استقبال webhook. لم يرسل الوكيل رسالة إضافية. اختيار المالك للمرسل هو RESEND_FROM_NAME=Knozo وRESEND_FROM_EMAIL=no-reply@mail.knozo.tech؛ لا يعني توثيق هذا subdomain توثيق knozo.tech الجذري للإرسال.

المتبقي للبريد داخل التطبيق: EMAIL_TEST_RECIPIENT لصندوق معتمد يطابق بريد Google الموثق للحساب، ثم إعادة تشغيل backend واختبار مسار Test داخل التطبيق. اترك WEEKLY_EMAIL_ENABLED=false أثناء التجارب. عند توفر API عام بـHTTPS، أضف webhook إلى /api/v1/webhooks/resend لأحداث email.delivered وemail.bounced وemail.complained وemail.failed وemail.suppressed، وضع signing secret محليًا في RESEND_WEBHOOK_SECRET. لا تستخدم API key مكان signing secret.

1. أضف knozo.tech إلى Resend واقرأ سجلات التوثيق من حسابك. لا يُفترض DKIM selector أو قيمة DNS.
2. أضف DKIM بالقيمة والاسم اللذين يعرضهما Resend، وسجلات return-path/SPF المطلوبة على الاسم المحدد. افحص SPF الموجود أولًا؛ لا تنشئ سجلين SPF على الاسم نفسه ولا تستبدل MX للبريد الوارد.
3. لا يوجد TXT أو MX على الجذر ولا _dmarc بحسب الفحص الحالي؛ تأكد من لوحة DNS، ثم اقترح DMARC أوليًا بسياسة p=none. عنوان تقارير rua يحتاج صندوقًا حقيقيًا معتمدًا؛ لم يُخترع هنا.
4. انتظر تأكيد verified من Resend، ثم خزّن مفتاح الإرسال والمرسل الموثق وصندوق الاختبار المعتمد محليًا، وأضف secret للـwebhook. sending-only key قد لا يستطيع domains.list؛ تحقق من لوحة Resend عند 403.
5. نفذ node scripts/check-resend.mjs، ثم Test واحد من الحساب المعتمد. تحقق من EmailDelivery والحدث delivered والـinbox؛ اختبر bounce بعنوان اختبار يوافق عليه المالك. لا ترسل إلى مستخدمين حقيقيين.

الحالة: READY لاختبارات adapter والتوقيع والفصل المحلي؛ BLOCKED لوصول الرسائل الحقيقي وتوثيق الدومين. اختبارات resendProvider وweeklyEmailSafety وoutboxMongo وreleaseRoutes تغطي الفشل والتكرار والمعاينة والإلغاء والأحداث دون إرسال فعلي.

مراجع التنفيذ: [Resend Send Email](https://resend.com/docs/api-reference/emails/send-email)، [التحقق من Webhooks](https://resend.com/docs/webhooks/verify-webhooks-requests)، [Idempotency Keys](https://resend.com/docs/dashboard/emails/idempotency-keys). نافذة idempotency لدى المزود 24 ساعة؛ لا تُعد محاولة غامضة قديمة تلقائيًا بعد هذه النافذة.
