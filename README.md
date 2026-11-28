Attempting to perform the InitializeDefaultDrives operation on the 'FileSystem' provider failed.
# رصيد

تطبيق عربي لإدارة بطاقات الائتمان وحركات الصرف والسداد والأقساط. هذه نسخة مستقلة من الكود، تبدأ بسجل فارغ. لا تحتاج إلى حساب رصيد أو مفاتيح API أو قاعدة بيانات لتشغيلها.

## رفع المشروع على حسابك في GitHub

1. فك ضغط `Raseed-source.zip` على الكمبيوتر.
2. أنشئ مستودعًا جديدًا في حسابك على GitHub، وارفع **محتويات** المجلد `Raseed-source` بحيث يظهر `index.html` في جذر المستودع، مع مجلد `icons` والملفات الأخرى. ارفع ملف `.nojekyll` أيضًا.
3. لو عايز تفتح التطبيق أونلاين، ادخل **Settings → Pages**، اختر **Deploy from a branch**، ثم فرع **main** ومجلد **/(root)** واحفظ. افتح الرابط الذي يظهر بعد النشر. بعض خطط GitHub تتطلب مستودعًا عامًا لاستخدام Pages.
4. تعدّل الكود من GitHub أو `github.dev`. لو عايز تشغيل واختبار أثناء التعديل، استخدم **Codespaces** أو خادم HTTP محلي.

## تشغيل محلي

من داخل المجلد، شغّل `python -m http.server 8000` ثم افتح `http://localhost:8000` في متصفح حديث. تشغيل المشروع من خادم HTTP يتيح تحميل وحدات JavaScript والتثبيت.

## أماكن التعديل

- `index.html` و`style.css` للهيكل والتصميم.
- `views.mjs` و`forms.mjs` للشاشات والنماذج.
- `engine.mjs` لحسابات الأرصدة والاستحقاقات والأقساط.
- `store.mjs` و`backup.mjs` للتخزين المحلي والنسخ الاحتياطية.

## مزامنة Google عبر Firebase

المزامنة تحفظ بيانات التطبيق في Cloud Firestore ضمن مشروع Firebase، وليست ملفًا ظاهرًا في Google Drive. استخدم حساب Google نفسه عند تسجيل الدخول من كل جهاز. يستمر التخزين المحلي ويتيح العمل مؤقتًا دون اتصال؛ وتصل التغييرات للأجهزة الأخرى عند اتصالها بالإنترنت. لا ترفع ملف البيانات أو النسخة الاحتياطية إلى GitHub.

### إعداد Firebase مرة واحدة

1. أنشئ مشروعًا في [Firebase Console](https://console.firebase.google.com/) وأضف تطبيق ويب. لا يلزم Google Analytics لهذا التطبيق.
2. من **Authentication → Sign-in method** فعّل **Google**. من **Settings → Authorized domains** أضف نطاق GitHub Pages مثل `michaelmahermiladg-png.github.io`.
3. أنشئ قاعدة **Cloud Firestore** على خطة Spark المجانية، واختر منطقة قريبة مثل `me-central1` (الدوحة) إن كانت متاحة. موقع القاعدة لا يمكن تغييره بعد إنشائها.
4. انسخ إعدادات تطبيق الويب من **Project settings → Your apps** إلى `firebaseConfig` في `cloud-config.mjs`.
5. انشر قواعد `firestore.rules` إلى مشروع Firebase. هذه القواعد تقصر قراءة وكتابة كل سجل على حساب Google الذي أنشأه.
6. ارفع ملفات البرنامج بعد الإعداد إلى GitHub Pages. افتح التطبيق على كل جهاز، ثم اختر **الإعدادات → ربط حساب Google** وسجّل بالحساب نفسه.

إعداد Firebase الموجود في واجهة المتصفح ليس كلمة مرور؛ حماية البيانات تعتمد على قواعد Firestore. احتفظ بمفاتيح الدخول ورموزها خارج المستودع. تقدم Firestore حصة مجانية، وقد تُطبق رسوم إذا تم تفعيل الفوترة أو تجاوزت الاستخدامات الحصة؛ راجع صفحة [الأسعار والحصة المجانية](https://firebase.google.com/docs/firestore/pricing).

احتفظ أيضًا بنسخة احتياطية دورية من شاشة الإعدادات. مستودع GitHub مخصّص لملفات البرنامج فقط، ولا ترفع بيانات المستخدم إليه.
