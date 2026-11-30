# إعداد البيئة

## استخدام الموقع المنشور والإضافة — 2026-11-29

الموقع وAPI المنشوران يستخدمان https://knozo.tech. إعداد المصدر extension/api-config.js أصبح يشير للإنتاج، وبناء production الافتراضي يستخدم الدومين نفسه. لبناء نسخة تطوير محلية صريحة استخدم build-extension.mjs development؛ يكتب هذا localhost في النسخة الناتجة فقط. ملف .env المحلي يخص تشغيل جهاز التطوير، ولا يعيد ضبط api-config.js داخل إضافة محملة مسبقًا.

بعد تحديث الملفات، أغلق نافذة الإضافة وأعد تحميلها من chrome://extensions، ثم افتحها مجددًا. النسخة المبنية النهائية متاحة داخل .tmp/artifacts/extension-production-final-20261129؛ يمكن تحميل هذا المجلد عبر Load unpacked بعد تعطيل النسخة القديمة. فتح لوحة الإضافة يجب أن يصل إلى https://knozo.tech/web/، والحفظ يرسل إلى https://knozo.tech/api/v1. إعادة تسجيل الدخول عند الحاجة تتم على النسخة المحدثة.

ملف الإنتاج الحقيقي موجود على السيرفر في /etc/knozo/knozo.env، مستقل عن الملف المحلي، ولا يدخل Git. نشر الإصدارين الأولين تم بحزمة allowlist عبر SSH والتحقق من البصمات، وليس بواسطة git pull. رفع develop إلى GitHub لا ينشره تلقائيًا؛ سير العمل الحالي CI للاختبارات. الفرع الرئيسي master، ولا يُدمج تلقائيًا بمجرد push إلى develop.

## البحث بالمعنى والأسئلة بين اللغات — 2026-11-29

السؤال بالعربية عن مقال إنجليزي يحتاج البحث بالمعنى، لأن البحث بالكلمات وحده لا يطابق المعنى بين اللغات. فُحص الفهرس المحلي المتصل بـAtlas فعليًا وأعاد المقالات الإنجليزية للسؤال العربي، ثم فُعّل الإعداد التالي في .env المحلي:

```dotenv
ATLAS_AUTOMATED_EMBEDDING_ENABLED=true
```

أعد تشغيل الخادم بعد تغيير الملف، ثم حدّث صفحة الموقع. هذا لا يحدّث بيئة Azure تلقائيًا. يظل قالب .env.example معطلًا افتراضيًا إلى أن يتوفر فهرس autoEmbed جاهز بنفس النموذج وفلتر userId، ومصدر semanticText للمقالات. لغة الرد Auto تتبع لغة السؤال؛ اختيار لغة ثابتة يحدد لغة الرد.

## رجوع نوشن أثناء الاختبار المحلي — 2026-11-29

نجاح بدء الربط على localhost لا يكفي؛ يجب أن يكون النفق العام المضبوط في NOTION_REDIRECT_URI قيد التشغيل ويصل إلى نفس خادم المنفذ 3000. تعطل النفق كان سببًا مؤكدًا في انقطاع مسار الربط المحلي. عولجت مشكلة أداة النفق بتشغيل نسخة رسمية أحدث مع CRL عبر HTTPS دون تعطيل التحقق؛ ملفات التشغيل المؤقتة في .tmp وليست ضمن artifact النشر.

عند إعادة تشغيل الجهاز، تحتاج تشغيل النفق مجددًا أثناء التجربة. من جذر المشروع، وبعد التأكد أن الخادم المحلي يعمل، يمكن استخدام النسخة التي أُعدّت في هذه الجولة:

```powershell
& '.\.tmp\tools\ngrok-current\ngrok.exe' http http://127.0.0.1:3000 --url=https://unipotential-khalil-gladly.ngrok-free.dev --config="${env:LOCALAPPDATA}\ngrok\ngrok.yml,.tmp/notion-ngrok-override.yml"
```

الأمر يقرأ مفاتيح ngrok من ملفه الأصلي، ولا ينقلها إلى المشروع. ابقِ النفق شغالًا أثناء إكمال تسجيل الدخول بنوشن. لا تُعد تسمية الحساب أو صفحة الترحيب علاجًا لخطأ endpoint offline. لم يُعدّل عنوان الرجوع المسجل لدى المزود في هذه الجولة.

هناك موقعان للتنفيذ: جهاز التطوير وAzure VM الحالي. APP_ENV يقبل development أو prelaunch أو production؛ prelaunch وproduction يعملان مع NODE_ENV=production. لا حاجة لخادم ثالث.

مصدر الإضافة extension/ خاص بالتطوير. أنشئ نسخة مستقلة:

```powershell
node scripts/build-extension.mjs development
node scripts/build-extension.mjs prelaunch
node scripts/build-extension.mjs production
```

النتيجة داخل .tmp/artifacts/extension-MODE. السكربت يرفض الكتابة فوق artifact قائم؛ مرر مسارًا جديدًا كوسيط ثالث لإعادة البناء. لا تُحمّل extension/ الخام على أنه production. الإعدادات العامة فقط تُكتب في api-config.js؛ لا تُقرأ .env تلقائيًا ولا تنقل مفاتيح backend. API_ORIGIN وWEB_ORIGIN اختياريان للبناء، وافتراضي النشر https://api.knozo.tech وhttps://knozo.tech. الروابط تذهب إلى /web/ على دومين اللوحة، وليس دومين API. نفس API_BASE يستخدم /api/v1. أذونات المحتوى الواسعة محفوظة لأن capture يحتاجها.

للتطوير: WEB_ORIGIN=http://localhost:3000 وAPI_ORIGIN=http://localhost:3000. يجب تسجيل OAuth callbacks الحقيقية لدى Google وNotion وTickTick وإدراج extension redirect المعتمد في ALLOWED_EXTENSION_REDIRECT_URIS. لا تخمّن ID الإضافة. EXTENSION_ORIGINS يحتوي chrome-extension://ID المعتمد فقط، مفصولًا بفواصل. الويب يستخدم same-origin /web/api وcookies HTTPOnly وSameSite=Lax؛ كلا الدومينين يُوجهان إلى العملية نفسها في Nginx. لا حاجة لمشاركة cookie بين api وdashboard.

في prelaunch: DATABASE_NAME اسم منفصل ينتهي _staging، مع مستخدم Atlas محدود بهذه القاعدة. تحقق بشريًا أن الاسم ليس قاعدة الإنتاج. PRELAUNCH_TESTER_EMAILS قائمة عناوين Google الموثقة الموافق عليها؛ تسجيل الدخول الجديد للإضافة والويب مقيد بها. عزل الشبكة في Nginx مطلوب أيضًا لتغطية الجلسات/التوكنات القديمة ومسار TickTick القديم. POLAR_ENVIRONMENT=sandbox وWEEKLY_EMAIL_ENABLED=false. لا تُنقل بيانات الإنتاج.

runtimeConfig يتحقق عند بدء الخادم من Mongo URI وJWT secret وطول المفتاح في النشر والـorigins وPORT وHOST وإعدادات prelaunch. HOST في النشر loopback فقط. rate limits مفعلة في النشر، وtrust proxy يثق بـloopback فقط؛ لا تضع proxy عام موثوقًا. راجع .env.example وبقية متطلبات R2 وتشفير provider tokens قبل النشر. خزّن المفاتيح خارج artifact بصلاحيات 600 ولا ترسلها في المحادثة.

لا توجد نتيجة مؤكدة لـDNS/TLS أو OAuth الخارجي حتى التحقق الفعلي. أي DNS diff يحتاج موافقة المالك؛ سجلات Resend تؤخذ من حسابه، ولا يُنشأ SPF مكرر.
