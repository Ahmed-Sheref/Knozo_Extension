# نشر Azure قبل الإطلاق

## تحديث أحدث — نشر الإنتاج 2026-11-29

طلب المالك النشر ونُفذ على VM المعتمد. الموقع والـAPI يستخدمان https://knozo.tech؛ لا تغيير DNS ولا حاجة إلى api.knozo.tech حاليًا. التشغيل بواسطة systemd (knozo) وNode 24.22.3 في /opt، والبيئة في /etc/knozo/knozo.env خارج الإصدار. التقرير الكامل الحالي في PRODUCTION_DEPLOYMENT_2026-11-29.md؛ التعليمات والحالات التالية تاريخية وليست وصفًا للحالة المنشورة الآن. لم يُفعّل Polar Live أو الإرسال الأسبوعي التلقائي.

## الحالة الفعلية

لم يُعدّل VM ولم يُنفذ deploy. توجد مفاتيح SSH محلية، لكن عنوان SSH واسم المستخدم المعتمدان لم يتوفرا؛ لا يجوز تخمينهما من أسماء المفاتيح. فحص DNS العام: A للجذر knozo.tech = 158.158.33.120؛ api.knozo.tech غير موجود، وMX/TXT للجذر غير متاحين، و_dmarc غير موجود. اتصال TLS إلى الجذر أعاد ECONNREFUSED؛ للـAPI أعاد ENOTFOUND. لا توجد شهادة خارجية مؤكدة. سجّل الفحص في .tmp/readiness-public-infra.log.

السجل المقترح بعد تأكيد أن عنوان VM هو نفسه: api / A / 158.158.33.120، TTL حسب سياسة المالك. هذا اقتراح ينتظر الموافقة، وليس تغييرًا منفذًا. أبقِ A الجذر والسجلات الأخرى كما هي. سجلات DKIM/SPF تؤخذ حرفيًا من Resend بعد فحص لوحة DNS؛ لا تخمّنها.

## فحص الخادم قبل أي تعديل

استبدل SSH_TARGET باسم المستخدم والمضيف المعتمدين محليًا، دون نشر مفتاح أو كلمة مرور:

```bash
ssh SSH_TARGET 'bash -s' < deploy/server-audit.sh
```

السكربت قراءة فقط: Ubuntu/CPU/RAM/swap/disk وNode/npm وPM2/Nginx/UFW والـports والخدمات والشهادات. قد يحتاج sudo تفاعليًا؛ لا تعطل الحماية لتجاوز ذلك. راجع Nginx الحالي محليًا مع إخفاء أي secrets قبل المشاركة، وAtlas network allowlist وbackup policy من الحساب.

Node المطلوب >=24 (تم الاختبار على 24.22.3). إن كان أقدم، ثبت الإصدار الجديد بجانب القديم، اختبر npm ci والاختبارات على artifact، وثبّت PATH لـPM2 بعد التحقق؛ لا تحذف تثبيت Node القديم. لا تُنشئ VM أو نسخة تطبيق ثانية. عمليات UI/testing الثقيلة تتم محليًا، لا على VM محدود الذاكرة.

## artifact والبيئة

```powershell
node scripts/build-release.mjs prelaunch
```

السكربت ينتج .tmp/artifacts/release-prelaunch-* بقائمة ملفات مسموحة وartifact-manifest.json يحوي SHA256، دون .env أو .git أو node_modules أو backups أو snapshots. الإضافة المضمنة مبنية على HTTPS؛ backend يعتمد بعض ملفات extension/assets وimage-limits وbilling لذلك لا يُحذف مجلد extension من artifact. لا تُنشر شجرة العمل الكاملة.

خزّن البيئة خارج الإصدار في /etc/knozo/knozo.env بصلاحية 600 يقرأها مستخدم التطبيق. اضبط APP_ENV=prelaunch وNODE_ENV=production وHOST=127.0.0.1 وPORT=3000 وRATE_LIMIT_ENABLED=true وWEB_ORIGIN=https://knozo.tech وAPI_ORIGIN=https://api.knozo.tech. DATABASE_NAME قاعدة منفصلة تنتهي _staging؛ بيانات اعتماد Atlas محدودة بهذه القاعدة. لا تضبطها على قاعدة إنتاج ولو كان الاسم يسمح تقنيًا. POLAR_ENVIRONMENT=sandbox وWEEKLY_EMAIL_ENABLED=false. اضبط قائمة المختبرين وEXTENSION_ORIGINS وOAuth callbacks وإعدادات Resend من حساباتك.

لم تُنشأ قاعدة staging عن بعد، ولم تُختبر صلاحياتها أو Atlas network rules. هذه خطوة لازمة قبل تشغيل الخادم. يمكن استخدام cluster الحالي دون نقل بيانات إنتاج.

## تجهيز الإصدار بعد نجاح الفحص والنسخ الاحتياطي

الأوامر التالية لا تُنفذ آليًا هنا. اختر RELEASE_ID وراجع المسارات الموجودة أولًا:

```bash
# على جهاز المالك: انقل المجلد الذي أنشأه build-release فقط
scp -r ARTIFACT_DIRECTORY SSH_TARGET:/srv/knozo/releases/RELEASE_ID
# على VM، من مجلد الإصدار المنقول:
cd /srv/knozo/releases/RELEASE_ID
node --version
npm ci --omit=dev --ignore-scripts
# فحص .env يتم بواسطة بدء التطبيق بعد تهيئة staging، لا على بيانات الإنتاج.
```

خذ نسخة من ecosystem والـsymlink الحالي وnginx config وملف البيئة إلى موقع backup محمي؛ تحقق من إمكانية قراءتها. لا تنسخ أسرار البيئة إلى artifact. حدّث symlink الحالي ذريًا بعد تسجيل الهدف السابق. deploy/ecosystem.config.cjs قالب لعملية واحدة باسم knozo؛ إن كانت العملية الحالية باسم آخر فعدّل الاسم بعد الفحص لتحديثها نفسها، لا لإضافة نسخة ثانية.

```bash
pm2 startOrRestart /srv/knozo/current/deploy/ecosystem.config.cjs --only knozo --update-env
curl --fail http://127.0.0.1:3000/health/live
curl --fail http://127.0.0.1:3000/health/ready
pm2 logs knozo --lines 50 --nostream
```

لا تستبدل config العامل قبل أن تُعرف إمكانية الرجوع. افحص الذاكرة وCPU وrestart counters بعد البدء؛ لا تختَر memory limit أو worker إضافيًا دون القياس.

## Nginx وHTTPS والتقييد

deploy/nginx.prelaunch.conf قالب يتطلب شهادات موجودة ومتحققًا منها، وملف /etc/nginx/knozo-testers.conf يحوي allow لقيم CIDR المعتمدة ثم deny all. لا تضع allow all. إعداد الشبكة هو ما يغطي أيضًا JWT والجلسات القديمة ومسار TickTick القديم؛ قيد Google وحده غير كافٍ.

وجّه كلا الدومينين إلى عملية Node الواحدة. احتفظ بالـwebhooks العامة المحددة وبـunsubscribe؛ التحقق من التوقيع/التوكن داخل التطبيق. تحقّق من شهادة كل اسم وACME location والتجديد. لا تستخدم مسار شهادة مفترضًا إن كان certbot الحالي يستخدم اسمًا مختلفًا؛ عدّل القالب بعد الفحص. أضف port 80 challenge/redirect وفق إعداد certbot القائم.

```bash
sudo nginx -t
# فقط إذا نجح وبعد حفظ config السابق:
sudo systemctl reload nginx
sudo certbot renew --dry-run
curl --fail https://knozo.tech/health/ready
curl --fail https://api.knozo.tech/health/ready
```

احتفظ بـSSH وافحص rule الحالية قبل أي UFW تعديل. المنافذ العامة اللازمة عادة 22 و80 و443 فقط؛ Node وMongoDB لا يُفتحان للعامة. إعداد PM2 startup/save يتم بعد نجاح الاختبارات والتحقق من المستخدم وPATH، دون إيقاف خدمات أخرى.

لا تحول النسخة إلى production ولا Polar Live قبل موافقة المالك وقبول التكاملات والنسخ الاحتياطي. التحويل إعدادات على التطبيق نفسه، لا تطبيقين متوازيين. راجع ROLLBACK_GUIDE وPRODUCTION_CHECKLIST.
