# البحث الدلالي ومتعدد اللغات

## الواقع الحالي

يستخدم التطبيق Atlas Automated Embedding على semanticText مع voyage-4؛ Atlas يدير vectors وأبعادها، وليست هناك مصفوفة embeddings يدوية يتعين إعادة توليدها عبر مزود آخر. تم فحص metadata فعليًا دون قراءة مقالات: content_embedding_index من نوع vectorSearch بحالة READY وqueryable=true، ويحتوي autoEmbed على semanticText بالموديل voyage-4 وفلتر userId. لم يُنشأ أو يُبدل فهرس في Atlas أثناء العمل.

readiness يتحقق الآن أيضًا من model وmodality، ويحتفظ بـcache قصير. الاستعلام النصي لـ$vectorSearch يستخدم owner filter في الفهرس وإعادة تحقق بعد الاسترجاع. عند التعطل يبقى البحث بالكلمات. RRF يدمج النتائج دون تكرار مع word/meaning/both؛ لا تُرسل raw vectors أو scores للمستخدم. VECTOR_MIN_SCORE=0.35 لم يُعدّل دون قياس جودة.

## التحضير والـbackfill

semanticText يتكون من عنوان وملخص ووسوم وأول 2000 حرف من النص المنقى، دون صور. المقالات الطويلة قد تفقد معلومات متأخرة؛ هذه محدودية معلنة وليست جودة متحققة للمقال كاملًا.

```bash
node scripts/check-vector-search.js
node scripts/createVectorIndex.js --print
node scripts/backfillEmbeddings.js
# فقط على قاعدة staging مضبوطة وبعد مراجعة التكلفة:
node scripts/backfillEmbeddings.js --apply
# تابع من afterId المطبوع إذا لزم:
node scripts/backfillEmbeddings.js --apply --after=OBJECT_ID_FROM_PROGRESS
```

الـbackfill دفعات 50، يحمي updatedAt من الكتابة المتزامنة، لا يغير تاريخ المقال، ويعيد محاولة transient writes ثلاثًا مع progress وpause. إعادة التشغيل تعيد فحص النص الموجود وتتجنب الكتابات المكررة. عند الفشل يُوقف مع cursor آخر دفعة ناجحة؛ السجل ليس إثبات إتمام embedding غير المتزامن داخل Atlas. لم يُنفذ backfill على بيانات الإنتاج. الأدوات تحترم DATABASE_NAME.

## التقييم

tests/fixtures/semantic-evaluation.json يضم مقالات اصطناعية واستعلامات Arabic→English وEnglish→Arabic ومرادفات وعبارات مختلفة ومصطلحات تقنية ومزيج لغتين وضابطًا غير متعلق ومحتوى مفقودًا. scripts/evaluate-semantic-search.mjs دون --apply طبع dry-run فقط، ولم يكتب إلى Atlas. يتطلب --apply قاعدة DATABASE_NAME تنتهي _staging، وينشئ collection جديدة للبيانات الاصطناعية فقط وفهرسًا منفصلًا؛ لا يمس collections الإنتاج ولا يفعّل الراية. يخرج Recall@5 وMRR@5 وحالات انخفاض الثقة وتسرب المستأجرين. قد تنطبق تكلفة embedding صغيرة، ويُحفظ الاختبار للمراجعة دون drop.

الحالة: جاهزية الفهرس الخارجية متحققة؛ جودة الاسترجاع متعدد اللغات BLOCKED حتى تنفيذ التقييم على staging ومراجعة النتائج. الاختبارات المحلية للبحث العربي تثبت التطابق النصي فقط، وحقن نتائج vector في الاختبارات لا يثبت المعنى الحقيقي. لا تفعّل راية الدلالات للإطلاق اعتمادًا على هذه الاختبارات وحدها. لا تنسخ بيانات مستخدمين حقيقيين للتقييم.

## لغة AI

تفضيل aiOutputLanguage للمستخدم: Auto أو English أو Arabic عبر Settings في اللوحة والإضافة. Auto يجعل الملخص بلغة المصدر والإجابة بلغة السؤال. عدم اختيار تفضيل يحفظ السلوك القديم. تُخزن لغة الملخص مع المحتوى لاستخدامها عند retry. اختبارات التحقق من القيم والعزل ومحتوى تعليمات المزود محلية؛ جودة العربية الفعلية لدى Groq تحتاج اختبار staging دون بيانات إنتاج.
