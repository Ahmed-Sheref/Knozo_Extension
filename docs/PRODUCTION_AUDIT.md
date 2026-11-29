# تدقيق جاهزية Knozo — 2026-11-28

## خط الأساس ونطاق الأدلة

المصدر هو شجرة العمل الحالية، وليس التقارير السابقة. الفرع develop متقدم 10 commits عن المرجع المحلي origin/develop؛ لم يُنفذ fetch. توجد تعديلات مرحلية وغير مرحلية وملفات جديدة وحذوفات سابقة محفوظة دون تغيير تاريخ Git.

حُفظ checkpoint خارج حزمة النشر في مجلد TEMP باسم knozo-checkpoint-20261128-140221: working.patch وstaged.patch وHEAD.txt وstatus.txt ونسخ الملفات غير المتتبعة. لا تُطبّق patches على شجرة العمل الحالية؛ تُستخدم على نسخة من HEAD المسجل للاسترجاع.

نُفذ npm test على Node 24.22.3 قبل التعديل: 623 اختبارًا، 619 ناجحًا، 0 فاشل، 4 متخطاة. السجل المحلي .tmp/readiness-baseline-unrestricted.log. التشغيل داخل العزل فشل بسبب منع اتصالات localhost؛ إعادة التشغيل المسموح بها نجحت. الاختبارات الافتراضية تشمل قواعد MongoDB مؤقتة محلية، لكنها لا تثبت Atlas أو مزودي الخدمات. الاختبارات الأربعة المشروطة باتصال MongoDB منفصل تحتاج npm run test:mongo. اختبارات المتصفح منفصلة عن npm test.

## البنية التي تم فحصها

Server.js يحمّل البيئة ثم يتصل بـMongoDB ويبدأ ثلاثة cron jobs. index.js يركب Express، raw Polar webhook قبل JSON، مسارات الإضافة الموثقة بـJWT، ولوحة /web بجلسات cookies مخزنة كـhash. OAuth الويب يستخدم state مرتبطًا بالمتصفح وnonce وPKCE واستهلاكًا ذريًا للحالة. الجلسات تتحقق من الانتهاء عند القراءة وlogout محمي بـCSRF. خدمات المحتوى والصور والبحث والتكاملات تستخدم owner filters؛ حُفظ جرد الاستعلامات ومسارات API في .tmp/readiness-query-inventory.txt وجرد البيئة في .tmp/readiness-env-inventory.txt.

الخطط والحصص موجودة؛ summary يستخدم reservations ومعاملة لحفظ النتيجة. البحث النصي وAtlas autoEmbed على semanticText يستخدمان voyage-4 وRRF وفلتر userId. لا يوجد استدعاء Voyage API منفصل في هذا التنفيذ. Polar لديه inbox للأحداث، تحقق توقيع، عزل sandbox/production، معاملات MongoDB ومنع الأحداث القديمة. النسخ إلى Notion وTickTick لديها claims وحالات uncertain لمنع تكرار الكتابات الغامضة، لكن dispatch بعد الحفظ best-effort.

الإضافة detached window بالفعل. الواجهة vanilla HTML/CSS/JS؛ إعداداتها لا تستخدم process.env. تمت مراجعة manifest، نقاط تحميل scripts، روابط اللوحة، إعدادات البريد والخطة، الملفات والخدمات والاختبارات والسكربتات وإعداد CI. لا يوجد AGENTS.md داخل المستودع في الجرد.

## مشكلات مؤكدة قبل الإصلاح

- api-config.js وروابط popup ثابتة على localhost وmanifest يحتفظ بعنوان DigitalOcean قديم؛ لا يوجد build للبيئة.
- rate limiting العام opt-in حتى في production، وNode يستمع على 0.0.0.0، ولا توجد readiness أو graceful shutdown.
- SendGrid هو مسار البريد الفعلي. Test email يكتب lastWeeklyEmailAt وlastPickedAt ويشارك claim التسليم الحقيقي.
- GET /web/unsubscribe يغيّر التفضيل دون تأكيد.
- Ask AI يستخدم consume قبل retrieval وAI؛ الفشل وعدم وجود مصادر يستهلكان الحصة.
- dispatch للتكاملات غير دائم. تعافي الكتابة الغامضة يتطلب الحفاظ على عدم التكرار، وليس إعادة POST عمياء.
- readiness للـvector index لا يتحقق من اسم الموديل الفعلي.
- زر Connections في Settings يفتح Library.
- .env.example لا يغطي إعدادات التطبيق الحالية.

## مخاطر تحتاج تحققًا خارجيًا

جاهزية Atlas autoEmbed والتغطية وجودة الاسترجاع بين اللغتين؛ وصول Resend للـinbox وتوثيق الدومين؛ checkout وwebhooks من Polar Sandbox الحقيقي؛ موارد VM وإصدار Node وNginx وTLS ومنافذ الشبكة؛ backup/restore drill. لا يجوز تصنيفها ناجحة من اختبارات محلية.

## تصنيف الملفات

ملفات التطبيق: Server/index وRoutes/Controllers/Models/auth/middleware/services/integrations/ai/mail/jobs/validators/utils وweb/extension. أدوات التطوير المطلوبة: tests/scripts وCI وlockfile. التوثيق: docs وملفات Markdown الجذرية. مخرجات محلية: .tmp وrepomix-output*.xml و*.bak ونسخ audit؛ تُحفظ ولا تدخل artifact. node_modules و.env محليان فقط. لم يُحذف ملف اعتمادًا على اسمه؛ الحذوفات الموجودة سابقة لهذا العمل.

## سجل المراحل

سيُحدث هذا الملف وتقارير الاختبار بعد كل مرحلة مع الملفات المتغيرة والأدلة والعوائق. الإطلاق التجاري غير مصرح به تلقائيًا. لا Live payments ولا bulk email ولا تعديل DNS أو بيانات الإنتاج.

## نتيجة جولة الإصلاح

تم تنفيذ بناء بيئي للإضافة، والتحقق عند بدء backend، وسياسة Origins وloopback؛ adapter Resend مع فصل Test/Preview/Weekly وتوقيع أحداث التسليم وPOST unsubscribe؛ حجز Ask وتحريره؛ outbox مضمن في معاملة المحتوى وعامل bounded؛ health/readiness وتوقف منظم؛ تحقق موديل Atlas وتفضيلات لغة AI؛ تصحيح Connections وتسجيل خروج الإضافة وحالة البريد وتباين/لمس الواجهة؛ وقوالب Azure/rollback وartifact allowlist. ملفات التغيير والأدلة مفصلة في TEST_REPORT، وحالة كل تكامل في تقاريره.

الاختبارات النهائية 642: 638 ناجحة و4 متخطاة نجحت منفصلة على MongoDB معزول. جميع المسارات الحالية المختارة للمتصفح نجحت، لكن harness الإضافة الافتراضي التاريخي لم يُصلح بالكامل، كما لم تُستكمل الإدارة الذاتية للبيانات. لم تُثبت الخدمات الخارجية: Atlas metadata جاهزة، Polar الحقيقي 403، Resend غير مهيأ، وAPI DNS/HTTPS غير عاملين. لم تُنفذ migrations أو اتصال SSH أو نشر أو تغييرات سجلات. قرار الإطلاق النهائي BLOCKED/FAILED وفق PRODUCTION_CHECKLIST؛ هذه الجولة ليست تحقيقًا كاملًا لكل معايير طلب الجاهزية.
