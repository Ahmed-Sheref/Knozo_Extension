# Weekly Reading — التنفيذ المحلي، 2026-11-28

## اختيار المقالات

الاختيار من محتوى صاحب الحساب فقط. المقال له summary غير فارغة وعمره سبعة أيام على الأقل؛ `WEEKLY_DIGEST_MIN_AGE_DAYS` يضبط الحد الأدنى. لا يوجد حد أقصى لعمر المقال. يستبعد finishedAt أو isRead، اختيار المستخدم عدم إدراجه، snoozedUntil المستقبلية، آخر توصية خلال 14 يومًا، وآخر فتح من البريد خلال `WEEKLY_DIGEST_OPEN_COOLDOWN_DAYS` الافتراضي 14.

الحد الأقصى ثلاثة، وقد تكون صفرًا أو واحدة أو اثنتين. الخوارزمية deterministic: الأقدم ثم المعرف، إزالة تكرار المعرف والرابط والعنوان، ثم تقليل تكرار الموقع والوسوم بين المختارات واستبعاد العناوين المتشابهة جدًا. يفحص التنفيذ حتى 500 مرشح مؤهل و500 مقال حديث لقياس الاهتمامات؛ eligibleCount هو العدد الكامل قبل حد المرشحين وإزالة التكرار. هذا حد أداء واضح وقد يحجب تنوع مقالات بعد أول 500. لا استدعاء AI ولا خصم quota.

السبب إما وسوم مشتركة مع مقالات حُفظت خلال آخر سبعة أيام، أو تاريخ الحفظ. لا يُخترع اهتمام جديد. وقت القراءة من readingMinutes المحفوظ إن وجد، وإلا تقدير النص الأصلي بمعدل 220 كلمة/دقيقة. تعرض البطاقة العنوان الأصلي والمصدر ومقتطف summary محفوظة حتى 180 حرفًا، ولا تنشئ ملخصًا جديدًا.

## حالات القراءة والروابط

فتح التفاصيل أو المصدر يكتب openedAt فقط. زر إنهاء القراءة يكتب finishedAt وisRead صراحةً. زر التأجيل يكتب snoozedUntil بعد 14 يومًا بالضبط؛ تكرار نفس الطلب أو الضغط أثناء فترة التأجيل لا يمددها. يمكن إنهاء المقال المؤجل. المقال المكتمل لا يقبل التأجيل. يبقى النص موجودًا وقابلًا للبحث، دون حذف أو إعادة ضبط حالات المستخدمين القديمة.

رابط الحملة يحمل content وdigest وتوقيع HMAC. يحفظ OAuth مسار العودة النسبي المسموح فقط. بعد تسجيل الدخول تعرض تفاصيل المقال الصحيح؛ يسجل POST محمي فتح البريد ويبدأ cooldown، ولا يعده مقروءًا. صاحب الجلسة والحملة والمقال يجب أن يتطابقوا. الروابط لا تحمل البريد أو userId. حالة المقال والحدث يكتبان في Mongo transaction، ما يتطلب replica set، مثل Atlas.

## Free وPro والبريد

Free يرى حتى ثلاث توصيات ومعاينة HTML الفعلية، دون إرسال أو تغيير lastPickedAt أو استهلاك AI. المعاينة بلا بريد موثق أو مفاتيح إرسال. القالب عربي RTL أو إنجليزي حسب تفضيلات القراءة، بعناوين المصدر الأصلية وأسباب ووقت وCTA مترجمة. لغة القراءة مستقلة عن لغة AI output. تفضيلات timezone محفوظة على الحساب.

الإرسال الآلي Pro فقط، ببريد Google موثق وopt-in صريح، وعند تفعيل WEEKLY_EMAIL_ENABLED. الجدول القائم الأحد الساعة 09:00 في timezone المستخدم؛ منع التكرار بفترة ستة أيام وclaim وprovider idempotency. لا ترسل رسالة فارغة. Preview متاح دائمًا؛ اختبار الإرسال Pro إلى EMAIL_TEST_RECIPIENT المعتمد فقط، ومعزول عن سجل التوصيات الآلي. لا تغيير للأسعار أو Polar IDs.

فشل معروف قبل الإرسال يحرر claim؛ نتيجة إرسال مبهمة تبقى claimed للمراجعة، تجنبًا للتكرار. accepted لا تعني delivered. webhook موقع ومكرر بأمان؛ bounce/complaint يحجبان الإرسال. صفحة إلغاء الاشتراك لا تعدل بمجرد GET؛ التأكيد POST.

## API والبيانات

واجهات الويب تحت `/web/api`: GET picks، GET weekly-email/preview، GET weekly-email/status، GET/POST weekly-preferences، GET/POST reading-preferences، POST reading-return، POST reading/:contentId/{finished|snoozed|digest_click}. الكتابة تتطلب جلسة وOrigin وCSRF؛ digest_click يتطلب التوقيع أيضًا. Idempotency-Key يثبت إعادة المحاولة. JWT للإضافة يستخدم GET/POST `/api/v1/User/reading-preferences`.

حقول Content الاختيارية: finishedAt وsnoozedUntil وlastDigestOpenedAt وreadingMinutes؛ User.language افتراضي en؛ WebOAuthState.returnTo. لا migration إجباري ولا تعديل جماعي؛ سجلات isRead القديمة تبقى محترمة لأن معناها التاريخي ملتبس. Server ينشئ indexes لمجموعة ReadingEvent، بما فيها مفتاح الحدث الفريد وTTL 180 يومًا. يلزم صلاحية إنشاء indexes في خطوة النشر المراجعة.

## القياس وحدوده

ReadingEvent يسجل generated مع eligible/selected counts، skipped مع السبب، send_attempt وdelivered وbounce/complaint/failure، digest_click وfinished وsnoozed وreturn وopt_out. لا pixels، ولا IP/email أو نص مقال في هذا السجل. معرفات المالك والمحتوى داخلية ولا تظهر في التقرير المجمع.

الأداة المقروءة فقط: `node scripts/report-weekly-reading.mjs FROM_ISO UNTIL_ISO`. تستخدم DATABASE وDATABASE_NAME من بيئة التشغيل، ولا تشغّلها على الإنتاج دون اختيار البيئة المقصودة. نافذة التقرير حتى 31 يومًا؛ يرفض أكثر من 100 ألف حدث. المعدلات تشمل delivered/attempts، clicked articles/selected، finished-after-click/clicked، snoozed/selected، no-eligible، single-recommendation، وopt-out users. العودة تقاس بعد 7 إلى أقل من 14 يومًا من أول حملة ناضجة للمستخدم في النافذة، باستخدام زيارات اللوحة فقط. Pro retention لقطة entitlement الحالية، وليست إعادة بناء للفوترة التاريخية. المقام الصفري null. الضغط ليس دليل قراءة أو قيمة تجارية؛ لا بيانات نتائج إنتاجية بعد.
