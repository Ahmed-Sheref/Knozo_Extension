# سجل التحقق

## السؤال العربي على مقالات إنجليزية — 2026-11-29

البلاغ احتوى مقال Pay1 ومقال PaySky محفوظين بالإنجليزية، بينما السؤال «هل عندي حاجه تخص بوابه الدفع» أعاد عدم وجود إجابة. الفحص للقراءة فقط أثبت أن ATLAS_AUTOMATED_EMBEDDING_ENABLED كان false محليًا، مع فهرس READY/queryable ومصدر semanticText موجود في المقالتين. فُعّل المتغير في .env المحلي فقط؛ لا تغيير في بيانات المقالات أو إعدادات Azure. يجب إعادة تشغيل الخادم ليقرأ القيمة الجديدة.

استعلام عربي حي مع فلتر المستخدم أعاد المقالتين بدرجتي 0.721 و0.672، كما أعاد الاستعلام الإنجليزي المقالتين. تحقق إجابة حية واحدة من مسار الخدمة مع Auto أكد وجود إجابة عربية ومصدرين يتضمنان Pay1، باستخدام بديل لحجز الحصة لتجنب أي كتابة أو خصم على حساب المستخدم. لا يسجل الفحص نص المقال أو نص الإجابة أو بيانات الدخول.

عندما لا توجد نتائج ويكون البحث قد تراجع للكلمات فقط، ترجع خدمة السؤال ASK_RETRIEVAL_UNAVAILABLE بدل الادعاء أن المكتبة لا تحتوي المعلومة. المسار يعرض كودًا آمنًا و503، والواجهة تعرض رسالة عربية للسؤال العربي وتؤكد عدم خصم الحصة؛ البحث الدلالي المكتمل بلا نتائج يحتفظ بحالة عدم وجود إجابة. اختبارات مركزة: 20 ناجحًا، ومتصفح محلي تحقق من رسالة التعطل وإعادة المحاولة والإجابة العربية والمصدر. التشغيل الكامل بعد الإصلاح: 661 ناجحًا و4 متخطاة، دون إخفاق. الأدلة: .tmp/arabic-ask-tests.log و.tmp/arabic-ask-all-tests.log و.tmp/verify-arabic-ask-ui.mjs. الاختبار الحي لا يثبت جودة كل سؤال أو اكتمال تجربة المتصفح الفعلية للمستخدم بعد إعادة التشغيل.

## رجوع الدفع وعدادات الاستخدام وإغلاق نتيجة الحفظ — 2026-11-29

وُحّدت عدادات Ask AI والتلخيص والبحث بالمعنى في اللوحة والإضافة على المستخدم من الإجمالي، بدءًا من صفر. أُظهر زر الإغلاق الموجود أصلًا لنتيجة الحفظ المكتملة عبر p13.css فقط؛ يحتفظ ببيانات الحفظ ويتيح حفظ مقال تالٍ. لم يتغير popup.css أو v2.css ضمن هذا الإصلاح.

أُضيف POST مصادق ومحمي بـCSRF وتحديد المعدل لاستعادة حالة الاشتراك من بيانات Polar الموثقة للمستخدم الحالي فقط، عند الرجوع من الدفع أو تحديث الحالة. تُراجع الملكية والمنتج والفترات قبل معالجة الأحداث بسجل المعاملات والتكرار الموجود؛ معاملات رابط الرجوع لا تمنح Pro. الاستعلام محدود بأحدث 20 اشتراكًا للمستخدم. لا ينشئ أو يلغي اشتراكات لدى المزود.

التحقق: npm test نجح بـ658 اختبارًا مع 4 اختبارات متخطاة؛ npm run test:mongo شغّل الأربعة جميعًا بنجاح على قاعدة مؤقتة مستقلة. اختبارات الدفع المركزة نجحت بـ43 اختبارًا، وتشمل استعادة webhook مفقود والإلغاء المجدول والانتهاء. تحقق المتصفح للدفع نجح في 5 مجموعات، وللعدادات وإغلاق النتيجة ثم حفظ مقال ثانٍ في 6 حالات (320/480/560، فاتح وداكن). الأدلة: .tmp/billing-fixes-all-tests-unrestricted.log و.tmp/billing-fixes-isolated-mongo.log و.tmp/billing-reconciliation-tests.log و.tmp/billing-return-browser.log و.tmp/billing-receipt-ui.log. محاولة التشغيل داخل العزل فشلت بسبب EACCES لاتصالات Mongo المحلية؛ التشغيل خارج العزل نجح.

فحص حساب الاختبار الحالي للقراءة فقط وجد أن الاشتراك غير مسجل محليًا، ولا يوجد إشعار دفع حديث له. قراءة الاشتراكات من المزود أعادت 403 لقصور صلاحية المفتاح. طلبنا من المالك إصدار مفتاح Sandbox يتضمن subscriptions:read مع الصلاحيات الحالية وتحديثه محليًا وإعادة تشغيل الخادم. لم يُعدّل اشتراك الحساب يدويًا ولم تثبت استعادة الدفع الفعلي بعد؛ يلزم إعادة الفحص بعد تحديث المفتاح. لا نشر أو تحويل إلى Live.

## وصول رجوع نوشن المحلي — 2026-11-29

في البلاغ التالي نجح POST بدء الربط بـ200، ولم يظهر callback في سجل الخادم. فحص مباشر أكد أن السيرفر المحلي يعيد 200 على /health/live، بينما عنوان النفق المضبوط في NOTION_REDIRECT_URI أعاد 404 مع ERR_NGROK_3200 (endpoint offline)، ولم تكن واجهة النفق المحلية تعمل. هذا عطل مؤكد في مسار الرجوع، وليس دليلًا على رفض حساب نوشن جديد أو صفحة الترحيب.

محاولة تشغيل ngrok 3.37.1 كشفت فشل تحميل CRL بخطأ ASN.1. نُزل agent رسمي 3.39.13 داخل .tmp/tools/ngrok-current، وشُغل بنفس عنوان النفق والمنفذ، مع ملف override منفصل يستخدم crl_url عبر HTTPS وcrl_noverify=false. لم يتغير ملف ngrok الأصلي ولا .env أو بيانات الحسابات، ولم تُعطل مراجعة الشهادات. واجهة النفق تعرض اتصالًا إلى http://127.0.0.1:3000، وفحص /health/live من العنوان العام عاد 200 ببيانات JSON.

العملية الخلفية الحالية مسجلة محليًا في .tmp/notion-tunnel-process.json. هذا نفق تطوير عام مؤقت، لا نشر Azure. نجاح الوصول لا يثبت اكتمال OAuth حي أو قبول وجهة نوشن؛ طُلب من المالك إعادة المحاولة بعملية تفويض جديدة والتحقق من النتيجة. مراجع: https://ngrok.com/docs/errors/err_ngrok_3200 وhttps://ngrok.com/docs/gateway/agent/config/v3#crl_url.

## تشخيص ربط حساب نوشن جديد — 2026-11-29

البلاغ الحي يعرض رسالة فشل عامة بعد إغلاق نافذة التفويض تلقائيًا. لا يكفي ذلك لإثبات أن صفحة الترحيب أو عمر الحساب سبب الفشل. أضيف تشخيص محدود في background.js يميز فشل تحميل صفحة التفويض، ورابط رجوع غير مطابق، ومعاملات رجوع مرفوضة، وتغير جلسة الحساب؛ يخزن ويطبع أكوادًا ثابتة فقط دون URLs أو tokens أو رسالة المزود الخام. أضيف تسجيل آمن لفشل callback على الخادم، لأن مسار الفشل السابق لم يسجل الكود هناك. لا تغيير في شروط قبول الربط أو التحقق من nonce أو عزل الحسابات.

اختبارا العقد الجديدان يتحققان من قبول workspace بلا اسم أو باسم Welcome to Notion، دون وجهة حفظ سابقة. لا يحاكيان تفويض نوشن الحي أو يثبتان زوال البلاغ. يلزم إعادة محاولة المستخدم على النسخة المحدثة وجمع كود التشخيص قبل تحديد إصلاح السبب الجذري. الدليل .tmp/notion-new-account-diagnostics.log.

## ترتيب نهاية شاشة الحفظ — 2026-11-29

مسار KNOZO_UI_PART=footer نجح في 6 حالات: light/dark × 320/480/560، مع مراجعة Free وPro في كل حالة. تحقق من فتح الحفظ السابق وزر فحص حالة تحتاج مراجعة، وعدم إرسال POST مزامنة، وظهور بيانات الاشتراك قبل زر الحفظ، وتوافق ترتيب DOM/الكيبورد، وعدم overflow وبقاء ارتفاع الزر 44px، ثم إرسال طلب حفظ واحد. الدليل .tmp/capture-footer-polish.log، وصور .tmp/knowvia-ui/footer-*.png. اختبارات محلية بلا حسابات حقيقية أو نشر.

## التصميم المعتمد لشاشتي الإعدادات — 2026-11-29، التحديث الأحدث

- إعدادات الموقع: 4 سيناريوهات ناجحة، light/dark عند 360 و1440؛ ترتيب البطاقات، بيانات الحساب، شارة الاشتراك عند الانتقال بين Free وPro، اللغات، إزالة زر Settings theme وبقاء topbar theme، حالات اتصال/انقطاع المزود وفشل الفحص مع النصوص الأصلية، تسجيل الخروج والتنقل. الدليل .tmp/approved-settings-web.log.
- إعدادات الإضافة: 6 سيناريوهات ناجحة، light/dark عند 320 و480 و560؛ بطاقة dashboard أولًا، الترتيب المعتمد، ظهور المنصات داخل مجموعة الاتصالات، الخصوصية آخرًا، الحفظ وتفضيلات اللغة والتوقيت وتسجيل الخروج. الدليل .tmp/approved-settings-popup.log. راجعنا صور المقدمة والاتصالات والجزء السفلي في .tmp/knowvia-ui/release-settings-*.png.
- معاينة البريد والتفضيلات والتسليم البديل: تحقق المتصفح نجح دون إرسال حي. الدليل .tmp/approved-settings-email.log.
- التفضيلات والمعاينة الفعلية وقالب العربية على Mongo مستقل: 4 سيناريوهات عرض وثيمين، ثم رابط الحملة وOAuth والتأجيل والإنهاء؛ جميعها ناجحة. الدليل .tmp/approved-settings-reading.log.
- فحص حدود التعديل نجح: popup.css وv2.css دون تغيير عن بداية الجولة، p13.css إضافات في النهاية فقط، styles.css لم يتغير خارج الحذف المحدد والإضافة، معرفات HTML القديمة محفوظة باستثناء settings-account المستبدل وsettings-theme المسموح بحذفه، ذيل منطق weekly.js ومنطق capture في p13-layout.js مطابقان لنسخة البداية، والألوان الجديدة تستخدم المتغيرات فقط. الدليل .tmp/verify-approved-settings-scope.mjs؛ syntax وdiff --check ناجحان.

التحقق خاص بتغيير التنسيق والترتيب؛ لم يُكرر npm test الشامل لعدم وجود تعديل backend، ولا يدعي إصلاح فحص legacy الأقدم أو اختبار providers حية أو نشر إنتاج. جميع قيود القبول الإنتاجي السابقة ما زالت مسجلة أدناه.

## ترتيب إعدادات النافذة المنبثقة — 2026-11-29

نجح مسار المتصفح KNOZO_UI_PART=release في 6 حالات: light/dark بعروض 320 و480 و560. فُحص ترتيب المجموعات الفعلي، ووجود إعدادات ظهور المنصات داخل التطبيقات المتصلة، وأن الخصوصية تأتي بعد عناصر الإعدادات الظاهرة. نفس المسار تحقق من الحفظ وتغيير اللغة والتوقيت وتسجيل الخروج دون أخطاء JavaScript. الدليل .tmp/popup-settings-order.log واللقطات .tmp/knowvia-ui/release-settings-*.png. الفحص البصري لمواضع checkbox يستخدم label الظاهر بدل إحداثيات input المخفي للمفتاح المخصص. لا نشر أو تغيير لإعدادات لوحة الويب. هذه جولة ترتيب محدودة، ولا تلغي قيود فحص legacy الموثقة أدناه.

## أحدث نتيجة — Weekly Reading وSettings، 2026-11-28

هذه نتائج الجولة الأحدث، والأقسام التالية سجل تاريخي لا يعبر عن العدد الحالي. Node 24.22.3؛ mocks للـproviders وقواعد Mongo محلية مستقلة، دون dotenv أو مستخدمين حقيقيين أو إرسال بريد حي.

| الفحص | النتيجة | الدليل المحلي |
|---|---|---|
| npm test النهائي | 654 إجمالي، 650 ناجح، صفر فشل، 4 متخطاة | .tmp/weekly-reading-final-tests.log |
| npm run test:mongo | الأربعة المتخطاة نجحت منفصلة؛ صفر skipped | .tmp/weekly-reading-isolated-mongo.log |
| Mongo للقراءة والحملات والتسليم | 3 ناجحة، بما فيها campaign/owner وunique receipt event وhistory | .tmp/weekly-reading-mongo-final.log |
| حماية القراءة وتفضيلات اللغة/الاشتراك | اختباران ناجحان؛ session وOrigin/CSRF ورفض التوقيع المزور وعدم قبول userId من العميل | ضمن npm test وweekly-reading-route-tests.log |
| متصفح القراءة مع Mongo حقيقي | 4 حالات light/dark × 360/1440، وحالة signed CTA ثم OAuth callback ثم snooze/finished | .tmp/weekly-reading-browser.log |
| متصفح weekly-email | Pro opt-in/status/test fixture وFree preview وCSRF/mobile | .tmp/weekly-email-ui-current.log |
| الإضافة weekly-polish | 6 حالات؛ تحرير نص ورابط طويل، كيبورد القائمة، إنشاء قائمة، Notion، 500 ثم retry | .tmp/weekly-polish-extension.log |
| الإضافة release | 6 حالات؛ ثيمان × 320/480/560، الحفظ واللغات والتباين/اللمس والخروج | .tmp/weekly-extension-release.log |
| الإضافة part=2 / part=3 | 4 و6 حالات ناجحة | .tmp/weekly-extension-part2.log وweekly-extension-part3.log |
| الإضافة default legacy | 36 ناجحة و34 فاشلة ثم توقف filechooser timeout؛ غير مقبول نهائيًا | .tmp/weekly-extension-legacy.log |
| لوحة calm-design | 4 حالات light/dark × 360/1440 | .tmp/weekly-calm-current.log |
| التنسيق | 130 backend files، صفر يحتاج formatting | npm run format:backend:check |
| syntax وGit whitespace | ملفات JS المعدلة في web والإضافة سليمة؛ diff --check سليم | الفحص النهائي المحلي |
| بناء prelaunch للمراجعة | نجح دون .env/.git/مفتاح SSH؛ لا نشر | .tmp/artifacts/release-prelaunch-sfYszE |

الاختبارات تغطي العمر 7 أيام، cooldowns وsnooze بحدود 14 يومًا، 0/1/2/3 عناصر والتنوع والتكرار، سبب اهتمام له دليل، local scheduling، preview بلا entitlement أو mutation أو quota، عدم إرسال empty/opt-out/downgrade، signed return path ومنع off-site، فصل الفتح عن القراءة، صيانة search/content، والتسليم المكرر. اختبارات الوصول إلى مزود البريد تستخدم receipt محليًا ولا تثبت وصول بريد إنتاجي.

استثناء تشغيلي أثناء الفحص: امتلأ C لأن helper القديم يحتفظ بقواعد Mongo المؤقتة. فشل تشغيل إضافي بـOutOfDiskSpace؛ حُذفت فقط 47 قاعدة generated غير نشطة من هذه الجولة بعد التحقق من المسارات وملفات lock، مع حفظ mongod logs في .tmp/mongo-evidence؛ توفر نحو 10GB. أُصلح helper ليزيل قاعدة الاختبار الخاصة به بعد إيقاف mongod مع فحص حدود المسار وsymlink، وKNOZO_KEEP_TEST_DB=true للاحتفاظ التشخيصي. التشغيل النهائي npm test نجح بعد الإصلاح؛ TMP/TEMP اختبارات الجولة الأخيرة يشيران إلى .tmp/test-runtime على D.

## حدود القبول الحالية

- أُعيد تشغيل default extension harness القديم: 36 نجاحًا و34 فشلًا ثم توقف بسبب filechooser timeout. الفحص يكتب في projectSearchInput قبل فتحه، وrawText وهو hidden قبل Edit، ويتوقع نصوصًا مثل Connected · off وSynchronized وترتيب بطاقات سابق. ثُبتت تدفقات التحرير/القوائم/الحفظ الحالية باختبارات مستقلة أقوى، لكن لم يُنقل باقي harness كله ولم تُحذف أو تُضعف اختبارات قديمة. لا يفترض التقرير أن كل فشل قديم harmless، ولا يمنح قبولًا لكل سيناريو legacy.
- لم تُجرَ تجربة خارجية حقيقية لـGoogle/TickTick/Notion وPolar Sandbox أو Chrome MV3 reload/offline. provider requests في browser fixture بدائل محلية. العربية المثبتة تخص البريد والقراءة، لا ترجمة التطبيق بأكمله.
- لم يُرسل أي بريد حقيقي من النسخة المعدلة، ولم يُختبر webhook عام أو DNS/TLS النهائي end-to-end؛ نجاح Postman ووصول الرسالة من أدلة المالك السابقة فقط.
- SSH نجح، ولا نشر أو تغيير config/حزم على السيرفر. pm2 list بدأ daemon تلقائيًا دون تطبيقات؛ لا ندعي عدم وجود أي أثر جانبي.
- OAuth/staging غير مكتملين من جانب المالك، وNode السيرفر 20.20.2 مقابل >=24. الشهادة المرصودة لاسم Azure القديم. backup/restore drill وentitlement/Live acceptance السابقة تظل بوابات مفتوحة.
- لا commit أو push أو تفعيل Live أو bulk email أو migration إنتاج. Git كان يحتوي تعديلات سابقة كثيرة؛ لا تنسب diff كاملًا لهذه الجولة.

تاريخ التنفيذ 2026-11-28، Node 24.22.3. لا تُحمّل الاختبارات المحلية .env ولا تستخدم بيانات مستخدمين حقيقيين. حالة Git الأصلية محفوظة قبل المراحل، ولم تتغير commits أو branch أو staging المقصود للمستخدم.

| التحقق المنفذ | النتيجة |
|---|---|
| npm test قبل التعديل، خارج العزل | 623 اختبارًا: 619 نجح، 0 فشل، 4 skipped. |
| الحفظ وAsk وResend وweekly safety بعد الإصلاح | 67/67. |
| Notion/Ask/semantic focused | 121/121. |
| npm test بعد تغييرات اللغة والجلسات والمسارات | 641 اختبارًا: 637 نجح، 0 فشل، 4 skipped. |
| npm test النهائي بعد العامل وحالة التسليم | 642 اختبارًا: 638 نجح، 0 فشل، 4 skipped؛ السجل .tmp/readiness-acceptance.log. |
| npm run test:mongo | 4/4 على replica set محلي مؤقت؛ تغطي الحالات الأربع المشروطة. |
| verify-calm-design | 4 سيناريوهات 1440/360 light/dark ناجحة؛ لقطات الإعدادات فُحصت بصريًا. |
| KNOZO_UI_PART=3 verify-extension-ui | 6 سيناريوهات 320/360/560 light/dark ناجحة. |
| KNOZO_UI_PART=2 verify-extension-ui | 4 سيناريوهات 360/480 light/dark ناجحة: القوائم والتنقل والحالة والخطة. |
| KNOZO_UI_PART=release verify-extension-ui | 6 سيناريوهات 320/480/560 light/dark ناجحة: لمس/تباين، تحرير وحفظ، تفضيل العربية، روابط، logout. |
| verify-weekly-email | ناجح: تفضيلات/Pro test action/Free preview/CSRF/mobile والقالب؛ صفر رسائل فعلية. |
| verify-polar-billing | ناجح محليًا: الخطة، عودة checkout، إلغاء مجدول، errors، monthly/yearly وportal مع CSRF. |
| verify-extension-ui دون اختيار part | 37 check فاشلة ثم filechooser timeout؛ ليس اختبارًا ناجحًا. راجع PRODUCT_UX_AUDIT. |
| npm audit --omit=dev | 0 vulnerabilities وفق registry وقت التشغيل. |
| check-vector-search | metadata حقيقية: READY/queryable وموديل voyage-4 وفلتر userId. لا مقالات ولا كتابة. |
| check-polar-products | HTTP 403؛ غير متحقق خارجيًا. |
| check-resend | إعدادات RESEND_API_KEY أو EMAIL_FROM مفقودة؛ لم يرسل أي بريد. |
| evaluate-semantic-search دون --apply | dry-run فقط؛ لا قياسات جودة فعلية. |
| inspect-public-infra | الجذر A موجود، API DNS مفقود، HTTPS root ECONNREFUSED. لا تعديلات. |

سجلات الأدلة داخل .tmp/readiness-*.log/.json، ولقطات المتصفح في .tmp/calm-design و.tmp/knowvia-ui و.tmp/weekly-ui. هذه ملفات محلية مستثناة من Git ومن artifact. المحاولة الأولى داخل sandbox فشلت بسبب localhost EACCES؛ النتائج أعلاه من التشغيل المسموح خارج العزل. أي إعادة تشغيل لاحقة تُسجل أدناه؛ لا تستبدل baseline.

## الملفات المتغيرة في هذه الجولة

config/runtime؛ originSecurity/rateLimiter/requireAuth/requireWebSession؛ index/Server؛ auth/jwt؛ Models/User/Content/EmailDelivery؛ خدمات weeklyEmail/emailEvent/AI preferences/Ask/summary/search/embedding/backfill/content/outbox؛ jobs periodic/weekly/summary؛ مسارات health/emailWebhook/User/web/weekly؛ mail/email/provider؛ extension api-config/billing-extension/p13-layout/p13.css/popup/ai-preferences/sync-status؛ web app/index/preferences/weekly/styles؛ Swagger user docs؛ .env.example؛ package/lock؛ scripts build/check/evaluate/checkpoint وverify UI/weekly؛ اختبارات runtime/Resend/weekly/outbox/AI/bearer/releaseRoutes وتحديث fixtures؛ deploy والقوالب؛ وثائق الجاهزية الإحدى عشرة. بعض هذه الملفات كانت معدلة أصلًا؛ لم تُستبدل إضافات المستخدم بالنسخة الموجودة في HEAD.

## checkpoints والمراحل

نقاط خارج artifact: baseline knozo-checkpoint-20261128-140221 ثم knozo-phase1-SLxdf7، phase2-T3lIYo، phase3-yhQ1GX، phase4-gDy2YC، phase5-CIAZgN، phase6-rpAifg، phase7-mnrD7Q، phase8-fDQnZc داخل TEMP. لكل منها HEAD وحالة Git وpatches والملفات غير المتتبعة. scripts/readiness-checkpoint.mjs يعيد إنشاء نقطة مماثلة دون commit. الحزم قابلة للمراجعة ولا تتضمن .env. مسائل كل مرحلة الخارجية موثقة في تقريرها وفي PRODUCTION_CHECKLIST.

## حدود القبول

## الحزمة النهائية والفحوص

الحزمة المحلية: .tmp/artifacts/knozo-prelaunch-20261128-144714.tar.gz، مصدرها release-prelaunch-N1Y9Z5 وعدد ملفات التطبيق 201 مع manifest منفصل. SHA256: 3903C5BA16C3B13C669B9CA69A174ED84F2A9F9B2A1BF4CCDB462F2662AF18BD. لم تُرفع أو تُنشر.

verify-release-secrets فحص 345 مسارًا في شجرة العمل إضافة إلى الحزمة ولم يجد قيم أسرار .env المحلية أو provider-token patterns المحددة، ولم يجد ملف بيئة متتبعًا. فُحصت ملفات JS/HTML/JSON داخل extension المبنية ولم يوجد localhost. هذا فحص للقيم الحالية وأنماط محدودة، وليس إثباتًا لخلو كل تاريخ Git من كل سر قديم. لم يتغير staged diff الأصلي: حذف repomix-output.xml فقط. format:backend:check فحص 123 ملفًا بلا اختلاف، وgit diff --check نجح. dependency audit أعاد صفر ثغرات معروفة؛ التحديث أزال SendGrid وnode-cron غير المستخدم، وأضاف Resend وPlaywright كاعتماد تطوير للسكربتات الموجودة.

المعاينة النصية وحالة التسليم لهما أزرار عاملة؛ اختبارات المتصفح الأخيرة تحققت من عدم إرسال Preview، ومن نص accepted الذي لا يدعي inbox delivery. اختبارات MongoDB تحققت أن حالة التسليم لحساب آخر لا تُكشف. اختيار العربية وManage connections اختُبرا أيضًا في سيناريوهات اللوحة الأربعة. تغيرت summary/weekly jobs إلى جدولة elapsed-time غير متداخلة، واختبار periodicWorker أثبت انتظار العملية الجارية عند stop.

## حدود القبول النهائية

لا تثبت اختبارات MongoDB المحلية عمل Atlas vector queries؛ لا تثبت fixtures وصول البريد أو دفع Sandbox أو ربط Notion/TickTick. لم تُختبر استعادة production أو إعادة تشغيل VM أو OAuth الحقيقي في هذه الجولة. لم تُنفذ أي رسوم أو bulk emails أو كتابة لبيانات الإنتاج. الإصدار غير معتمد للإطلاق التجاري.
