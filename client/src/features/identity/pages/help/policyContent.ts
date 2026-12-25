export interface PolicyDraft {
  key: string;
  ar: string;
  en: string;
  bodyAr: string;
  bodyEn: string;
}

export const policyDrafts: PolicyDraft[] = [
  {
    key: 'terms',
    ar: 'شروط الاستخدام',
    en: 'Terms of use',
    bodyAr:
      'تقدم منصة FAYQ كورسات برمجة مسجلة. تتطلب المشاهدة حساب طالب واشتراكًا ساريًا. يوضح كل عرض سعره ومدة اشتراكه قبل الشراء، وتتوفر المنصة باللغتين العربية والإنجليزية. ما زال مطلوبًا من المالك استكمال: اسم الجهة القانونية وبيانات التواصل الرسمية، وشروط الأهلية وموافقة ولي الأمر عند اللزوم، وحقوق استخدام المحتوى، وقواعد الحساب وتسوية المنازعات والقانون المختص.',
    bodyEn:
      'FAYQ offers recorded programming courses. Viewing requires a student account and active access. Each offer displays its price and access terms before purchase. Arabic and English are available. Owner input required: legal entity/contact details, eligibility and any parental-consent requirements, content-use rights, account rules, dispute handling and governing law.',
  },
  {
    key: 'privacy',
    ar: 'الخصوصية',
    en: 'Privacy',
    bodyAr:
      'تستخدم المنصة بيانات الحساب وسجلات الشحن والشراء والاشتراك وتقدّم التعلم وإجابات التقييمات لتقديم الخدمة. تُحفظ بيانات تسجيل الدخول في ملفات تعريف ارتباط آمنة (Cookies)، بينما تُحفظ تفضيلات اللغة والمظهر في المتصفح. وتتم حماية الفيديو عبر خدمة خارجية مستقلة. ما زال مطلوبًا من المالك تحديد: هوية مسؤول البيانات وطرق التواصل معه، وأسماء مزوّدي الخدمة الفعليين ومواقع المعالجة، ومدد الاحتفاظ والأساس القانوني وآليات طلبات البيانات وسياسة التعامل مع بيانات الطلاب دون سن الرشد.',
    bodyEn:
      "The platform uses account information, recharge/purchase/subscription records, learning progress and assessment answers to provide the service. Session credentials use cookies; language/theme preferences are stored in the browser. Video protection is an independent external service. Owner input required: data-controller identity/contact, actual providers and processing locations, retention schedules, legal basis, request procedures and handling of minors' information.",
  },
  {
    key: 'refunds',
    ar: 'الاسترداد',
    en: 'Refunds',
    bodyAr:
      'تتم المدفوعات بالجنيه المصري عبر رصيد المحفظة (شحن يدوي عبر إنستاباي أو فودافون كاش) أو أكواد الخصم وقسائم الرصيد. يحتفظ إيصال الشراء بالسعر وشروط الاشتراك المدفوعة وقت الشراء.',
    bodyEn:
      'Payments are processed in EGP via wallet balance (manual top-up via InstaPay or Vodafone Cash), discount coupons, or wallet vouchers. Purchase receipts retain paid price and access terms.',
  },
  {
    key: 'delivery',
    ar: 'سياسة التوصيل والشحن',
    en: 'Delivery Policy',
    bodyAr:
      'منصة FAYQ تقدم دورات برمجة رقمية مسجّلة فقط ولا توجد منتجات مادية أو رسوم شحن. يتم تفعيل الوصول داخل حساب الطالب فور تأكيد الدفع.',
    bodyEn:
      'FAYQ provides recorded digital programming courses only with no physical shipping or shipping fees. Access activates inside the student account immediately upon payment confirmation.',
  },
];

export interface PolicySection {
  heading: string;
  items: string[];
}

export interface PublishedPolicy {
  title: string;
  updated: string;
  intro: string;
  sections: PolicySection[];
}

export function publishedPolicy(kind: string, ar: boolean): PublishedPolicy | null {
  if (kind === 'terms') {
    return ar
      ? {
          title: 'الشروط والأحكام',
          updated: '17 ديسمبر 2026',
          intro:
            'مرحبًا بك في منصة FAYQ، وهي منصة تعليمية إلكترونية تعمل عبر الإنترنت في جمهورية مصر العربية وتقدّم دورات برمجة مسجّلة لطلاب المرحلة الثانوية (دون وجود مقر لاستقبال الزوار على أرض الواقع). باستخدامك للمنصة أو إنشائك لحساب أو إتمامك لأي عملية شراء، فإنك توافق على الالتزام بهذه الشروط والأحكام:',
          sections: [
            {
              heading: '1. نطاق الخدمة',
              items: [
                'توفّر منصة FAYQ دورات وباقات برمجة مسجّلة فقط (لا تشمل حصصًا مباشرة)، باللغتين العربية والإنجليزية.',
                'يتطلب الوصول إلى الدروس المدفوعة إنشاء حساب طالب نشط وامتلاك اشتراك سارٍ في الدورة أو الباقة.',
              ],
            },
            {
              heading: '2. الأهلية وموافقة ولي الأمر',
              items: [
                'المنصة موجهة لطلاب المرحلة الثانوية؛ وباستخدام الطالب للمنصة أو إتمامه لعمليات دفع، يُقر بأن ذلك يتم بعلم وموافقة ولي الأمر عند اللزوم قانونًا.',
                'يلتزم المستخدم بتقديم بيانات صحيحة ومحدّثة عند التسجيل (البريد الإلكتروني ورقم الهاتف).',
              ],
            },
            {
              heading: '3. الأسعار والدفع ومدة الاشتراك',
              items: [
                'تُعرض جميع الأسعار بوضوح بالجنيه المصري (EGP) قبل تأكيد الشراء.',
                'يتم السداد بالجنيه المصري عبر رصيد محفظة FAYQ (شحن يدوي عبر إنستاباي / InstaPay أو فودافون كاش / Vodafone Cash بعد التحقق من إيصال التحويل) أو باستخدام كوبونات الخصم وأكواد الرصيد.',
                'يُحدَّد نوع ومدة الوصول بوضوح في صفحة كل عرض (مدة محددة بالأيام أو حتى نهاية الترم أو العام الدراسي)، ويتوقف الوصول تلقائيًا بانتهاء المدة دون تجديد تلقائي.',
              ],
            },
            {
              heading: '4. استخدام الحساب وحماية المحتوى',
              items: [
                'الحساب شخصي ومخصص لاستخدام طالب واحد فقط؛ يُحظر مشاركة بيانات الدخول أو بيع الحساب أو تأجيره.',
                'جميع الفيديوهات والشروحات والمواد التعليمية والأسئلة محمية بحقوق الملكية الفكرية وبروابط تشغيل مؤقتة وعلامة مائية شخصية، ويُحظر تنزيلها أو تسجيل الشاشة أو إعادة نشرها بأي وسيلة.',
                'تحتفظ المنصة بحق إيقاف أو إنهاء الحساب فورًا ودون استرداد في حال ثبوت أي مخالفة لحقوق الملكية الفكرية أو إساءة استخدام.',
              ],
            },
            {
              heading: '5. الاستبدال والاسترجاع',
              items: [
                'تخضع جميع طلبات الاستبدال والاسترجاع لسياسة الاستبدال والاسترجاع المنشورة على المنصة.',
              ],
            },
            {
              heading: '6. القانون المختص والتواصل',
              items: [
                'تخضع هذه الشروط وتُفسَّر وفقًا لقوانين جمهورية مصر العربية، وتختص المحاكم المصرية بنظر أي نزاع ينشأ عنها.',
                'للتواصل الرسمي أو الشكاوى، يُرجى استخدام البريد الإلكتروني ورقم الهاتف الموضحين في صفحة المساعدة والدعم.',
              ],
            },
          ],
        }
      : {
          title: 'Terms & Conditions',
          updated: 'December 17, 2026',
          intro:
            'Welcome to FAYQ, an online educational platform operating in Egypt that offers recorded programming courses for secondary-school students (online-only platform with no physical walk-in office). By accessing the platform, creating an account, or completing a purchase, you agree to these Terms & Conditions:',
          sections: [
            {
              heading: '1. Scope of Service',
              items: [
                'FAYQ provides recorded programming courses and packages only (no live classes), available in Arabic and English.',
                'Accessing paid lessons requires an active student account and a valid subscription to the relevant course or package.',
              ],
            },
            {
              heading: '2. Eligibility & Parental Consent',
              items: [
                'FAYQ is designed for secondary-school students. Where required by law, students under the legal age of majority must use the platform and complete purchases with the knowledge and consent of a parent or legal guardian.',
                'You agree to provide accurate registration details (email address and mobile phone number).',
              ],
            },
            {
              heading: '3. Pricing, Payments & Access Duration',
              items: [
                'All prices are clearly displayed in Egyptian Pounds (EGP) before purchase confirmation.',
                'Payments are accepted in EGP via FAYQ wallet balance (manual top-up via InstaPay or Vodafone Cash after receipt verification), discount coupons, or FAYQ wallet credit.',
                'Each offer clearly states its access terms (fixed number of days, term/year deadline, or offer-specific access). Access stops automatically upon expiry with no automatic recurring billing.',
              ],
            },
            {
              heading: '4. Account Use & Intellectual Property',
              items: [
                'Each account is strictly personal to one student. Sharing login credentials, reselling, or transferring accounts is prohibited.',
                'All videos, course materials, and assessments are protected by intellectual property laws, short-lived signed playback links, and personal watermarking. Downloading, screen-recording, copying, or redistributing any content is strictly prohibited.',
                'FAYQ reserves the right to suspend or terminate any account immediately and without refund in case of copyright infringement or misuse.',
              ],
            },
            {
              heading: '5. Exchanges & Refunds',
              items: [
                'All exchange and refund requests are governed by our published Return & Refund Policy.',
              ],
            },
            {
              heading: '6. Governing Law & Contact',
              items: [
                'These Terms are governed by the laws of the Arab Republic of Egypt, and Egyptian courts have jurisdiction over any disputes.',
                'For official inquiries or complaints, please use the email and phone number listed on our Help & Support page.',
              ],
            },
          ],
        };
  }
  if (kind === 'refunds') {
    return ar
      ? {
          title: 'سياسة الاستبدال والاسترجاع',
          updated: '17 ديسمبر 2026',
          intro:
            'تُقدّم منصة FAYQ (منصة تعليمية إلكترونية تعمل عبر الإنترنت في جمهورية مصر العربية دون مقر لاستقبال الزوار) محتوى تعليميًا رقميًا مسجّلًا يُتاح داخل حساب الطالب فور تأكيد الشراء. وتوضّح هذه السياسة شروط الاستبدال والاسترجاع وفقًا لطبيعة المحتوى الرقمي وأحكام قانون حماية المستهلك المصري:',
          sections: [
            {
              heading: '1. شروط استحقاق الاسترجاع',
              items: [
                'يحق للطالب أو ولي الأمر طلب استرجاع كامل المبلغ المدفوع خلال 14 يومًا من تاريخ الشراء إذا لم يبدأ الطالب تشغيل أو مشاهدة أي درس مسجّل داخل الدورة أو الباقة المشتراة.',
                'في حالة الخصم المكرر أو الخطأ التقني في الدفع لنفس الطلب، يُرد المبلغ الزائد بالكامل.',
                'في حالة تعذّر الوصول الفني المؤكد من جانب المنصة وعدم حلّه خلال 3 أيام عمل من الإبلاغ عنه.',
              ],
            },
            {
              heading: '2. الحالات غير القابلة للاسترجاع',
              items: [
                'بعد بدء تشغيل أو مشاهدة أي جزء من الدروس المسجّلة في الدورة أو الباقة، نظرًا لطبيعة المحتوى الرقمي.',
                'بعد انتهاء مدة الاشتراك أو الموعد النهائي المحدد للعرض أو الباقة.',
                'في حالة إيقاف الحساب نتيجة مخالفة الشروط والأحكام (مثل مشاركة الحساب أو محاولة نسخ أو تسجيل الفيديوهات المحمية).',
              ],
            },
            {
              heading: '3. سياسة الاستبدال',
              items: [
                'يمكن طلب استبدال دورة أو باقة بأخرى مساوية لها في القيمة (أو سداد الفرق إن وُجد) خلال 7 أيام من تاريخ الشراء، بشرط عدم بدء مشاهدة أي درس من الدورة أو الباقة الأصلية.',
                'لا يجوز نقل الاشتراك من حساب طالب إلى حساب طالب آخر.',
              ],
            },
            {
              heading: '4. طريقة تقديم الطلب ومدة الاسترداد',
              items: [
                'لتقديم طلب استبدال أو استرجاع، تواصل مع فريق الدعم عبر البريد الإلكتروني أو رقم الهاتف في صفحة المساعدة والدعم مع إرفاق الاسم وبيانات الحساب وإيصال الدفع وسبب الطلب.',
                'تتم مراجعة الطلب والرد خلال 3 أيام عمل.',
                'في حالة الموافقة، يُرد المبلغ بالجنيه المصري خلال 7 إلى 14 يوم عمل إلى نفس وسيلة الدفع الأصلية.',
              ],
            },
          ],
        }
      : {
          title: 'Return & Refund Policy',
          updated: 'December 17, 2026',
          intro:
            'FAYQ (an online educational platform operating in Egypt with no physical walk-in office) delivers recorded digital courses inside the student account immediately upon purchase. This policy sets out our exchange and refund terms in line with the nature of digital content and the Egyptian Consumer Protection Law:',
          sections: [
            {
              heading: '1. Refund Eligibility',
              items: [
                'A student or parent/guardian may request a full refund within 14 days of purchase if no recorded lesson in the purchased course or package has been played or watched.',
                'Duplicate charges or verified billing errors for the same order are refunded in full.',
                'Confirmed platform-side technical failures that prevent access and remain unresolved within 3 business days of being reported.',
              ],
            },
            {
              heading: '2. Non-Refundable Cases',
              items: [
                'Once playback or viewing of any recorded lesson in the course or package has started, due to the nature of digital content.',
                'After the subscription duration or fixed access deadline has expired.',
                'If the account is suspended or terminated for violating our Terms & Conditions (such as account sharing or attempting to copy/record protected videos).',
              ],
            },
            {
              heading: '3. Exchange Policy',
              items: [
                'You may request an exchange to another course or package of equal value (or pay any price difference) within 7 days of purchase, provided no recorded lesson in the original course or package has been watched.',
                'Subscriptions cannot be transferred between different student accounts.',
              ],
            },
            {
              heading: '4. How to Request a Refund & Processing Time',
              items: [
                'Contact support using the official email or phone number on our Help & Support page with your name, registered account details, payment receipt, and reason for the request.',
                'Requests are reviewed within 3 business days.',
                'Approved refunds are issued in EGP within 7 to 14 business days back to the original payment method.',
              ],
            },
          ],
        };
  }
  if (kind === 'privacy') {
    return ar
      ? {
          title: 'سياسة الخصوصية',
          updated: '17 ديسمبر 2026',
          intro:
            'تلتزم منصة FAYQ (منصة تعليمية إلكترونية تعمل عبر الإنترنت في جمهورية مصر العربية دون مقر لاستقبال الزوار) بحماية خصوصية الطلاب وأولياء الأمور. توضّح هذه السياسة البيانات التي نجمعها وكيفية استخدامها وحمايتها:',
          sections: [
            {
              heading: '1. البيانات التي نجمعها',
              items: [
                'بيانات الحساب: الاسم، البريد الإلكتروني، رقم الهاتف المحمول، والبيانات الدراسية التي يختار الطالب إضافتها في ملفه.',
                'بيانات الدفع والاشتراكات: سجلات طلبات شحن المحفظة (إنستاباي / فودافون كاش)، وإيصالات التحويل المرفوعة للتحقق، وسجلات الشراء والاشتراكات.',
                'بيانات التعلّم: الدورات المشترك بها، تقدّم مشاهدة الدروس، إجابات التقييمات والاختبارات، والإشعارات داخل المنصة.',
                'بيانات تقنية وأمنية: بيانات الجلسات لحماية الحساب، ومعرّفات تقنية لازمة لتشغيل الفيديوهات المحمية بروابط مؤقتة وعلامة مائية شخصية.',
              ],
            },
            {
              heading: '2. كيف نستخدم بياناتك',
              items: [
                'تقديم الدورات المسجّلة، ومتابعة تقدّم الطالب، وتفعيل الاشتراكات والتحقّق من صلاحيتها.',
                'تأكيد عمليات الدفع الإلكتروني وتفعيل الاشتراكات، وإرسال رسائل استعادة كلمة المرور والتنبيهات المهمة.',
                'حماية المنصة والمحتوى من مشاركة الحسابات أو الاستخدام غير المصرّح به، وتقديم الدعم الفني.',
              ],
            },
            {
              heading: '3. ملفات تعريف الارتباط (Cookies) وتخزين المتصفح',
              items: [
                'تُحفظ بيانات جلسة تسجيل الدخول حصريًا داخل ملفات تعريف ارتباط آمنة (HttpOnly Cookies) ولا تُحفظ في التخزين المحلي للمتصفح (Local Storage).',
                'يُستخدم تخزين المتصفح فقط لحفظ التفضيلات غير الحساسة مثل اللغة المختارة والمظهر (الوضع الداكن أو الفاتح).',
              ],
            },
            {
              heading: '4. مشاركة البيانات ومزوّدو الخدمة',
              items: [
                'لا نبيع أو نؤجّر بيانات الطلاب لأي طرف ثالث.',
                'تُعالج البيانات فقط عبر مزوّدي البنية التحتية الأساسيين اللازمين لتشغيل المنصة (الاستضافة السحابية وتخزين الملفات، وخدمة إرسال البريد الإلكتروني لاستعادة كلمة المرور).',
              ],
            },
            {
              heading: '5. خصوصية الطلاب دون سن الرشد',
              items: [
                'المنصة موجّهة لطلاب المرحلة الثانوية؛ ويُشترط استخدام المنصة وإتمام عمليات الدفع بعلم وموافقة ولي الأمر عند اللزوم وفقًا للقانون المصري.',
              ],
            },
            {
              heading: '6. حماية البيانات والاحتفاظ بها وحقوقك',
              items: [
                'تُحفظ كلمات المرور بصورة مشفّرة، وتُحتفظ بسجلات المعاملات والتدقيق الأساسية وفقًا للمتطلبات التنظيمية وحماية الحساب.',
                'يحق لك أو لولي أمرك طلب تحديث بيانات الحساب أو حذفها أو الاستفسار عن أي أمر يتعلق بالخصوصية عبر التواصل معنا من خلال صفحة المساعدة والدعم.',
              ],
            },
          ],
        }
      : {
          title: 'Privacy Policy',
          updated: 'December 17, 2026',
          intro:
            'FAYQ (an online educational platform operating in Egypt with no physical walk-in office) is committed to protecting the privacy of students and parents. This policy explains what data we collect, how we use it, and how we protect it:',
          sections: [
            {
              heading: '1. Data We Collect',
              items: [
                'Account details: display name, email address, mobile phone number, and any academic profile information you choose to provide.',
                'Payment & subscription records: manual wallet recharge requests (InstaPay / Vodafone Cash), transfer receipts submitted for verification, order receipts, and subscription logs.',
                'Learning activity: enrolled courses, lesson viewing progress, quiz/assessment submissions, and in-app notifications.',
                'Technical & security data: session records to keep accounts secure and technical playback identifiers required to serve signed video links and personal watermarking.',
              ],
            },
            {
              heading: '2. How We Use Your Data',
              items: [
                'Delivering recorded courses, tracking student progress, and managing active course/package access.',
                'Confirming online payments and activating subscriptions, and sending password-recovery emails and essential account notices.',
                'Preventing unauthorized account sharing or content piracy, and providing customer support.',
              ],
            },
            {
              heading: '3. Cookies & Browser Storage',
              items: [
                'Authentication and session tokens are stored strictly in secure HttpOnly cookies and never in browser local storage.',
                'Browser storage is used only for non-sensitive preferences such as selected language and light/dark theme.',
              ],
            },
            {
              heading: '4. Data Sharing & Service Providers',
              items: [
                'We never sell or rent student personal data to third parties.',
                'Data is processed only by essential infrastructure providers needed to operate the platform (cloud hosting and storage, and email delivery for password recovery).',
              ],
            },
            {
              heading: '5. Students Under 18 (Minors)',
              items: [
                'FAYQ serves secondary-school students. Where required by Egyptian law, account registration and paid purchases by minors require the awareness and consent of a parent or legal guardian.',
              ],
            },
            {
              heading: '6. Security, Retention & Your Rights',
              items: [
                'Passwords are stored securely using cryptographic hashing, and essential transaction and audit records are retained strictly as needed for security and compliance.',
                'You or your parent/guardian may contact us via the Help & Support page to request updating or deleting your account data or to ask any privacy-related question.',
              ],
            },
          ],
        };
  }
  if (kind === 'delivery') {
    return ar
      ? {
          title: 'سياسة التوصيل والشحن (المحتوى الرقمي)',
          updated: '21 ديسمبر 2026',
          intro:
            'تُقدّم منصة FAYQ دورات برمجة وذكاء اصطناعي رقمية مسجّلة عبر الإنترنت فقط لطلاب المرحلة الثانوية في جمهورية مصر العربية. لا تبيع المنصة منتجات مادية، ولا توجد أي عمليات شحن أو توصيل عبر شركات البريد أو المناديب.',
          sections: [
            {
              heading: '1. طريقة التسليم (تسليم رقمي فوري)',
              items: [
                'يتم تسليم جميع الدورات والباقات رقميًا بالكامل عبر إتاحة المحتوى داخل حساب الطالب على منصة FAYQ مباشرة.',
                'بالنسبة لباقات الدورات التي تحتوي على شهور قادمة (حجز مسبق)، تُتاح الدروس المنشورة فورًا وتُفعَّل الدورات القادمة تلقائيًا داخل حساب الطالب فور نشرها خلال فترة الباقة.',
              ],
            },
            {
              heading: '2. رسوم الشحن والتوصيل',
              items: [
                'رسوم الشحن والتوصيل: 0 جنيه مصري (مجاني بالكامل — محتوى رقمي).',
                'السعر المعروض على صفحة الدورة أو الباقة وصفحة الدفع (Checkout) هو السعر النهائي المطلوب سداده بالجنيه المصري.',
              ],
            },
            {
              heading: '3. مدة التفعيل ونطاق التغطية',
              items: [
                'الشراء برصيد المحفظة: تفعيل فوري داخل حساب الطالب فور تأكيد الاشتراك.',
                'شحن المحفظة اليدوي (إنستاباي / InstaPay أو فودافون كاش / Vodafone Cash): يُضاف الرصيد إلى محفظة الطالب بعد مراجعة إيصال التحويل وتأكيد وصول المبلغ من الإدارة.',
                'قسائم الرصيد والكوبونات (بنسبة 100% أو رصيد محفظة متاح): تفعيل فوري داخل الحساب فور تأكيد الاشتراك.',
                'التغطية الجغرافية: الخدمة متاحة عبر الإنترنت على مدار الساعة (24/7) في جميع محافظات جمهورية مصر العربية.',
              ],
            },
            {
              heading: '4. في حالة تأخّر التفعيل أو وجود مشكلة فنية',
              items: [
                'إذا تم خصم المبلغ ولم يُفعَّل الاشتراك خلال 15 دقيقة من الدفع الإلكتروني، يُرجى التواصل مع فريق الدعم عبر صفحة المساعدة والدعم (support@fayqedu.com أو +201062419263) مع إرفاق رقم الطلب أو إيصال الدفع.',
                'في حالة وجود خصم مكرر أو تعذّر تقني مؤكّد، تسري سياسة الاستبدال والاسترجاع المنشورة على المنصة.',
              ],
            },
          ],
        }
      : {
          title: 'Delivery & Shipping Policy (Digital Courses)',
          updated: 'December 21, 2026',
          intro:
            'FAYQ delivers recorded online programming and AI courses exclusively in digital format to secondary-school students in Egypt. No physical goods are sold or shipped via couriers.',
          sections: [
            {
              heading: '1. Fulfillment Method (Instant Digital Access)',
              items: [
                'All courses and packages are delivered digitally by unlocking access directly inside the student’s FAYQ account.',
                'For 3-course packages containing upcoming monthly slots, already-published courses unlock immediately upon payment confirmation and upcoming slots unlock automatically as soon as they are published during the package period.',
              ],
            },
            {
              heading: '2. Shipping Fees',
              items: [
                'Shipping & delivery fee: 0 EGP (completely free — digital delivery).',
                'The total price displayed on the course/package page and checkout page is the final amount payable in Egyptian Pounds (EGP).',
              ],
            },
            {
              heading: '3. Activation Timeline & Coverage',
              items: [
                'Wallet purchases: instant activation inside the student account upon enrollment confirmation.',
                'Manual wallet recharge (InstaPay or Vodafone Cash): balance is credited to the student wallet after administration verifies the submitted transfer receipt.',
                'Vouchers & 100% discount coupons (or available wallet credit): instant activation upon enrollment confirmation.',
                'Coverage: accessible online 24/7 across all governorates of Egypt.',
              ],
            },
            {
              heading: '4. Delayed Activation or Technical Issues',
              items: [
                'If a payment succeeds and access does not unlock within 15 minutes, please contact Help & Support (support@fayqedu.com or +201062419263) with your order reference or payment receipt.',
                'Duplicate charges or confirmed platform-side access failures are handled under our published Return & Refund Policy.',
              ],
            },
          ],
        };
  }
  return null;
}
