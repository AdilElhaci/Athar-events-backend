/**
 * Arabic text for every response code. Clients branch on `code`; `message` is for display.
 * (Arabic-only product, NFR-01; nestjs-i18n can replace this map if a second locale is ever added.)
 */
export const MESSAGES = {
  'common.ok': 'تمت العملية بنجاح.',
  'common.bad_request': 'الطلب غير صالح.',
  'common.validation': 'تحقق من البيانات المدخلة.',
  'common.forbidden': 'ليست لديك صلاحية لهذا الإجراء.',
  'common.not_found': 'لم يتم العثور على المطلوب.',
  'common.conflict': 'تعارض في البيانات.',
  'common.payload_too_large': 'حجم الملف أو الطلب أكبر من الحد المسموح.',
  'common.too_many_requests': 'محاولات كثيرة، يرجى المحاولة لاحقاً.',
  'common.internal': 'حدث خطأ غير متوقع، يرجى المحاولة لاحقاً.',
  'auth.unauthorized': 'يرجى تسجيل الدخول.',
  'auth.refresh_race': 'جارٍ تحديث الجلسة، أعد المحاولة.',
  'auth.session_expired': 'انتهت الجلسة، يرجى تسجيل الدخول مجدداً.',
  'auth.invalid_credentials': 'البريد الإلكتروني أو كلمة المرور غير صحيحة.',
  'auth.csrf': 'تعذّر التحقق من مصدر الطلب.',
  'auth.registration_started':
    'إذا كان البريد صالحاً لإنشاء حساب فستصلك رسالة خلال دقائق. إن كان لديك حساب، سجّل الدخول أو أعد تعيين كلمة المرور.',
  'auth.code_invalid': 'الرمز غير صحيح أو انتهت صلاحيته.',
  'auth.code_locked': 'تجاوزت عدد المحاولات، اطلب رمزاً جديداً.',
  'auth.registration_token_invalid': 'انتهت صلاحية خطوة التسجيل، ابدأ من جديد.',
  'auth.account_exists':
    'لا يمكن إكمال التسجيل بهذا البريد، جرّب تسجيل الدخول.',
  'auth.registered': 'تم إنشاء حسابك.',
  'auth.logged_in': 'تم تسجيل الدخول.',
  'auth.logged_out': 'تم تسجيل الخروج.',
  'auth.reset_requested':
    'إذا كان البريد مسجلاً لدينا فستصلك رسالة لإعادة تعيين كلمة المرور.',
  'auth.reset_token_invalid': 'رابط إعادة التعيين غير صالح أو انتهت صلاحيته.',
  'auth.password_reset': 'تم تغيير كلمة المرور، سجّل الدخول بها الآن.',
  'auth.invite_invalid': 'رابط الدعوة غير صالح أو انتهت صلاحيته.',
  'auth.invite_accepted': 'تم تفعيل حسابك، سجّل الدخول الآن.',
  'password.too_short': 'كلمة المرور يجب ألا تقل عن 8 أحرف.',
  'password.too_long': 'كلمة المرور يجب ألا تزيد على 128 حرفاً.',
  'contact.sent': 'وصلت رسالتك، وسيتواصل معك فريقنا قريباً.',
  'contact_message.status_updated': 'تم تحديث حالة الطلب.',
  'contact_message.deleted': 'تم حذف الطلب.',
  'auth.profile_updated': 'تم حفظ التغييرات.',
  'auth.password_changed': 'تم تغيير كلمة المرور، سجّل الدخول بها الآن.',
  'auth.current_password_invalid': 'كلمة المرور الحالية غير صحيحة.',
  'package.created': 'تمت إضافة الباقة.',
  'package.updated': 'تم حفظ الباقة.',
  'coupon.created': 'تمت إضافة الكوبون.',
  'coupon.updated': 'تم حفظ الكوبون.',
  'coupon.applied': 'تم تطبيق الكوبون.',
  'coupon.removed': 'أُزيل الكوبون.',
  'coupons.code_taken': 'هذا الرمز مستخدم لكوبون آخر.',
  'coupons.percent_range': 'نسبة الخصم يجب أن تكون بين 1 و99.',
  'coupons.invalid': 'الكوبون غير صالح.',
  'coupons.already_used': 'استخدمت هذا الكوبون من قبل في مناسبة أخرى.',
  'coupons.not_applicable': 'لا ينطبق هذا الكوبون على سعر هذه الباقة.',
  'coupons.payment_open':
    'لديك عملية دفع مفتوحة لهذه المناسبة، يمكنك تغيير الكوبون بعد انتهائها.',
  'coupons.no_longer_valid':
    'الكوبون المطبّق لم يعد صالحاً، أزله أو استخدم كوبوناً آخر ثم ادفع.',
  'article.created': 'تم إنشاء المقال.',
  'article.updated': 'تم حفظ المقال.',
  'article.deleted': 'تم حذف المقال.',
  'article.slug_taken': 'هذا الرابط مستخدم في مقال آخر.',
  'article.incomplete': 'أكمل جميع الحقول قبل نشر المقال.',
  'article.cover_invalid': 'صورة الغلاف غير موجودة، ارفعها من جديد.',
  'article.image_invalid': 'ارفع صورة بصيغة JPG أو PNG أو WebP.',
  'article.image_uploaded': 'تم رفع الصورة.',
  'testimonial.created': 'تمت إضافة الرأي.',
  'testimonial.updated': 'تم حفظ الرأي.',
  'testimonial.deleted': 'تم حذف الرأي.',
  'event.created': 'تم إنشاء مناسبتك.',
  'event.updated': 'تم حفظ التغييرات.',
  'event.corrected': 'تم حفظ التصحيح وتسجيله.',
  'events.package_inactive': 'هذه الباقة لم تعد متاحة، اختر باقة أخرى.',
  'events.starts_in_past': 'موعد المناسبة يجب أن يكون في المستقبل.',
  'events.send_after_start': 'موعد الإرسال يجب أن يسبق موعد المناسبة.',
  'events.send_in_past': 'موعد الإرسال يجب أن يكون في المستقبل.',
  'events.locked': 'لا يمكن تعديل المناسبة بعد اعتماد الدعوة أو جدولتها.',
  'events.package_locked': 'لا يمكن تغيير الباقة بعد بدء الدفع.',
  'events.closed': 'لا يمكن تعديل مناسبة ملغاة أو منتهية.',
  'events.already_paid': 'تم دفع هذه المناسبة مسبقاً.',
  'payments.unavailable':
    'تعذّر فتح صفحة الدفع الآن، حاول بعد قليل. لم يُخصم أي مبلغ.',
  'events.admission_window_invalid': 'بداية نافذة الدخول يجب أن تسبق نهايتها.',
  'guest.created': 'تمت إضافة الضيف.',
  'guest.updated': 'تم حفظ بيانات الضيف.',
  'guest.deleted': 'تم حذف الضيف.',
  'guests.phone_duplicate': 'هذا الرقم مضاف مسبقاً لضيف آخر في المناسبة.',
  'guests.allowance_exceeded':
    'اكتمل عدد الضيوف الأساسيين في الباقة، أضفه كضيف احتياطي أو احذف ضيفاً.',
  'guests.reserve_exceeded': 'اكتمل عدد الضيوف الاحتياطيين المسموح في الباقة.',
  'guests.locked_after_allocation':
    'لا يمكن حذف الضيف أو تغيير رقمه بعد تخصيص دعوته.',
  'guests.event_unpaid': 'لا يمكن إدخال الضيوف قبل إتمام دفع المناسبة.',
  'guests.list_locked': 'لا يمكن تعديل القائمة بعد جدولة الإرسال أو بدئه.',
  'guests.ready_requires_guest':
    'أضف ضيفاً أساسياً واحداً على الأقل قبل اعتماد القائمة.',
  'event.list_status_updated': 'تم تحديث حالة القائمة.',
  'imports.previewed': 'تمت قراءة الملف، راجع النتيجة قبل الاعتماد.',
  'imports.applied': 'تمت إضافة الضيوف من الملف.',
  'imports.unreadable': 'تعذّرت قراءة الملف. ارفع ملف Excel بصيغة xlsx.',
  'imports.missing_columns':
    'الملف لا يحتوي على عمودي الاسم والجوال في الصف الأول. استخدم القالب المعتمد.',
  'imports.too_many_rows': 'الملف يحتوي على أكثر من 2,000 صف.',
  'imports.expired': 'انتهت صلاحية المعاينة، ارفع الملف من جديد.',
  'imports.row.name_invalid': 'الاسم مفقود أو قصير جداً أو أطول من 120 حرفاً.',
  'imports.row.phone_missing': 'رقم الجوال مفقود.',
  'imports.row.phone_invalid': 'رقم الجوال ليس رقماً سعودياً صحيحاً.',
  'imports.row.kind_invalid': 'النوع يجب أن يكون «أساسي» أو «احتياطي».',
  'imports.row.note_too_long': 'الملاحظة أطول من 200 حرف.',
  'imports.row.formula': 'الخلية تحتوي على صيغة، أدخل القيمة نصاً.',
  'invitation.version_created':
    'تم حفظ نسخة الدعوة وإرسالها لصاحب المناسبة للاعتماد.',
  'invitation.approved': 'تم اعتماد الدعوة.',
  'invitation.overridden': 'تم اعتماد الدعوة من الإدارة وتسجيل السبب.',
  'invitation.missing': 'لم تُجهَّز الدعوة بعد.',
  'invitation.version_outdated':
    'تغيّرت الدعوة بعد فتح الصفحة. راجع النسخة الأحدث ثم اعتمدها.',
  'invitation.locked':
    'لا يمكن تعديل الدعوة بعد جدولة الإرسال. ألغِ الجدولة أولاً.',
  'invitation.variable_invalid':
    'النص لا يقبل أسطراً جديدة أو مسافات متتالية، ويجب أن يكون بين 2 و120 حرفاً.',
  'campaign.scheduled': 'تمت جدولة الإرسال.',
  'campaign.unscheduled': 'أُلغيت الجدولة.',
  'campaign.not_paid': 'لم تُدفع المناسبة بعد.',
  'campaign.list_not_ready': 'اعتمد قائمة الضيوف أولاً.',
  'campaign.not_approved': 'الدعوة غير معتمدة بعد.',
  'campaign.template_not_approved':
    'قالب الدعوة لم يعتمد من واتساب (Meta) بعد، فلا يمكن الجدولة.',
  'campaign.send_after_event': 'موعد الإرسال يجب أن يسبق موعد المناسبة.',
  'campaign.contact_consent_missing':
    'لم يُقرّ صاحب المناسبة بعد بأن أرقام الضيوف مصرّح بالتواصل معها.',
  'campaign.rsvp_close_invalid':
    'آخر موعد للرد يجب أن يكون بعد موعد الإرسال وقبل موعد المناسبة.',
  'rsvp_review.decided': 'تم تسجيل القرار.',
  'rsvp_review.not_found': 'لا يوجد رد بانتظار القرار.',
  'rsvp_review.no_vacant':
    'لا توجد دعوات شاغرة، فلا يمكن قبول ضيف أُرسل بديل عنه.',
  'rsvp_review.event_started': 'بدأت المناسبة، فلا يمكن قبول الرد.',
  'campaign.already_started': 'بدأ الإرسال أو انتهى، فلا يمكن تغيير الجدولة.',
  'campaign.not_scheduled': 'المناسبة غير مجدولة.',
  'campaign.paused': 'أُوقف الإرسال مؤقتاً.',
  'campaign.resumed': 'استُؤنف الإرسال.',
  'campaign.not_sending': 'الإرسال ليس جارياً الآن.',
  'campaign.not_paused': 'الإرسال ليس موقوفاً.',
  'campaign.event_started': 'بدأت المناسبة، فلا يمكن استئناف الإرسال.',
  'messages.not_resolvable': 'هذه الرسالة لا تحتاج إلى معالجة.',
  'messages.resolution_invalid': 'الرسالة فشلت فعلاً؛ يمكن إعادة إرسالها فقط.',
  'messages.event_started': 'بدأت المناسبة، فلا يمكن إعادة الإرسال.',
  'messages.guest_gone': 'الضيف محذوف أو بلا رقم جوال.',
  'messages.guest_replied': 'ردّ الضيف على الدعوة، فلا حاجة لإعادة إرسالها.',
  'messages.guest_not_accepted': 'الضيف لم يقبل الدعوة، فلا يُرسل له رمز دخول.',
  'messages.already_sent': 'لدى الضيف رسالة من النوع نفسه أُرسلت أو في الطريق.',
  'messages.window_closed':
    'مرّ أكثر من 23 ساعة على رد الضيف؛ يُرسل الرمز بقالب معتمد (غير متاح بعد).',
  'messages.kind_unsupported': 'لا يمكن إعادة إرسال هذا النوع من الرسائل.',
  'messages.resolved': 'تمت معالجة الرسالة.',
  'replies.sent': 'أُرسل الرد.',
  'replies.failed': 'لم يُرسل الرد، حاول مرة أخرى.',
  'replies.unknown':
    'لم نتأكد من وصول الرد. لا تُعِد الإرسال قبل التحقق من الضيف.',
  'replies.window_closed':
    'مرّت أكثر من 23 ساعة على آخر رسالة من هذا الضيف، ولا يسمح واتساب بالرد الحر بعدها.',
  'replies.no_phone': 'لا يوجد رقم جوال لهذا الضيف.',
  'replies.not_configured': 'واتساب غير مهيأ على الخادم.',
  'replies.file_invalid': 'يُرسل من الصندوق صور JPG أو PNG أو ملفات PDF فقط.',
  'replies.file_too_large':
    'الملف أكبر من المسموح: 5 ميجابايت للصورة و16 ميجابايت لملف PDF.',
  'replies.template_not_found':
    'القالب غير موجود أو غير معتمد في Meta، أو لا يمكن إرساله من الصندوق.',
  'replies.template_parameters':
    'عدد قيم المتغيرات لا يطابق القالب، أو فيها سطر جديد أو مسافات متتالية كثيرة.',
  'replies.template_sent': 'أُرسل القالب.',
  'payments.not_pending': 'هذه الدفعة ليست معلّقة، فلا حاجة لمطابقتها.',
  'payments.provider_unavailable':
    'تعذّر الوصول إلى ميسّر الآن، حاول بعد قليل.',
  'payments.reconciled': 'تمت مطابقة الدفعة مع ميسّر.',
  'payments.no_refund_needed': 'هذه الدفعة لا تحتاج إلى استرجاع.',
  'payments.refund_done': 'سُجّل استرجاع المبلغ.',
  'events.not_paid': 'المناسبة غير مدفوعة، فلا يوجد ما يُسترجع.',
  'events.refunded': 'سُجّل الاسترجاع وأُلغيت المناسبة.',
  'events.cancelled': 'أُلغيت المناسبة.',
  'events.not_cancellable': 'المناسبة ملغاة أو منتهية مسبقاً.',
  'users.self': 'لا يمكنك تعليق حسابك أو إعادة تفعيله بنفسك.',
  'users.invited': 'هذا مدير مدعو لم يفعّل حسابه بعد؛ يُدار من الخادم.',
  'users.already_suspended': 'الحساب معلّق مسبقاً.',
  'users.already_active': 'الحساب مفعّل مسبقاً.',
  'users.suspended': 'عُلّق الحساب وأُنهيت جلساته.',
  'users.reactivated': 'أُعيد تفعيل الحساب.',
  'replacements.sent': 'أُرسلت دعوات البدلاء.',
  'replacements.count_or_guests':
    'حدد عدد البدلاء أو اختر الضيوف، وليس الاثنين.',
  'replacements.campaign_not_started':
    'يُرسل البدلاء بعد بدء إرسال الدعوات الأساسية.',
  'replacements.event_started': 'بدأت المناسبة، فلا يمكن إرسال بدلاء.',
  'replacements.margin_exhausted': 'استُنفد عدد الإضافات المسموح في الباقة.',
  'replacements.no_declines_available':
    'لا توجد اعتذارات كافية لم يُرسل بدلها بعد.',
  'replacements.no_reserves': 'لا يوجد ضيوف احتياطيون كافون في القائمة.',
  'replacements.guest_invalid': 'أحد الضيوف المختارين ليس احتياطياً متاحاً.',
  'whatsapp.templates_unavailable':
    'تعذّر جلب قوالب واتساب من Meta الآن، حاول بعد قليل.',
  'whatsapp.not_configured':
    'ربط واتساب غير مكتمل على الخادم (رمز الوصول أو معرّف الحساب).',
  'whatsapp.unreachable': 'تعذّر الوصول إلى Meta الآن، حاول بعد قليل.',
  'whatsapp.template_created': 'أُرسل القالب إلى Meta للمراجعة.',
  'whatsapp.template_deleted': 'تم حذف القالب من Meta.',
  'whatsapp.app_id_missing':
    'إنشاء قالب بصورة يحتاج رقم تطبيق Meta (WHATSAPP_APP_ID) في إعدادات الخادم.',
  'whatsapp.template_sample_failed':
    'رفض Meta رفع الصورة النموذجية للقالب. تحقق من صلاحيات التوكن على التطبيق.',
  'whatsapp.template_reserved':
    'هذا قالب الدعوة المستخدم في الإرسال، ولا يُنشأ أو يُحذف من لوحة التحكم.',
  'whatsapp.template_variables_invalid':
    'متغيرات نص الرسالة غير صحيحة: رقّمها {{1}} ثم {{2}}… دون تخطٍّ، وأدخل مثالاً لكل متغير، ولا تبدأ النص أو تنهه بمتغير.',
  'whatsapp.template_header_invalid':
    'العنوان والتذييل نص ثابت في سطر واحد دون متغيرات.',
  'whatsapp.template_exists':
    'يوجد في Meta قالب بهذا الاسم وهذه اللغة، أو حُذف قبل أقل من 30 يوماً.',
  'whatsapp.template_create_failed': 'رفضت Meta إنشاء القالب.',
  'whatsapp.template_delete_failed': 'تعذّر حذف القالب من Meta.',
  'demo.unavailable': 'تجربة الدعوة غير متاحة الآن، حاول لاحقاً.',
  'demo.expired': 'انتهت مدة التجربة، ابدأ من جديد.',
  'demo.not_ready': 'افتح رمز الدخول في واتساب أولاً.',
  'push.unavailable': 'إشعارات المتصفح غير مفعّلة على الخادم بعد.',
  'push.endpoint_invalid':
    'هذا المتصفح لا يدعم الإشعارات، أو عنوان الاشتراك غير مقبول.',
  'push.enabled': 'تم تفعيل الإشعارات على هذا الجهاز.',
  'push.disabled': 'تم إيقاف الإشعارات على هذا الجهاز.',
  'push.test_sent': 'أُرسل إشعار تجريبي إلى أجهزتك.',
  'user.phone_invalid':
    'رقم الجوال غير صحيح. أدخل رقماً سعودياً مثل 05XXXXXXXX.',
  'whatsapp.campaigns.account_retrieved': 'تم جلب إعدادات رقم واتساب.',
  'whatsapp.campaigns.account_saved': 'تم حفظ رقم واتساب والتحقق منه.',
  'whatsapp.campaigns.account_deleted': 'تم فصل رقم واتساب.',
  'whatsapp.campaigns.account_not_configured':
    'لم يتم ربط رقم واتساب بعد. أضف بيانات الرقم من الإعدادات.',
  'whatsapp.campaigns.token_required': 'رمز الوصول (Access Token) مطلوب.',
  'whatsapp.campaigns.app_secret_required':
    'المفتاح السري للتطبيق (App Secret) مطلوب.',
  'whatsapp.campaigns.app_id_missing':
    'معرّف التطبيق (App ID) مطلوب لرفع صورة القالب.',
  'whatsapp.campaigns.number_in_use': 'هذا الرقم مربوط بحساب آخر.',
  'whatsapp.campaigns.managed_by_env':
    'رقم واتساب يُدار من إعدادات الدعوات (WHATSAPP_*) ولا يُعدّل من هنا.',
  'whatsapp.campaigns.meta_unreachable':
    'تعذر الوصول إلى واتساب الآن. حاول مرة أخرى بعد قليل.',
  'whatsapp.campaigns.verify_failed': 'تعذر التحقق من الرقم.',
  'whatsapp.campaigns.waba_failed':
    'تعذر الوصول إلى حساب واتساب للأعمال (WABA).',
  'whatsapp.campaigns.webhook_signature': 'توقيع الطلب غير صالح.',
  'whatsapp.campaigns.templates_retrieved': 'تم جلب القوالب.',
  'whatsapp.campaigns.templates_unavailable':
    'تعذر جلب القوالب من واتساب الآن.',
  'whatsapp.campaigns.template_created': 'تم إرسال القالب للمراجعة لدى واتساب.',
  'whatsapp.campaigns.template_deleted': 'تم حذف القالب.',
  'whatsapp.campaigns.template_exists': 'يوجد قالب بهذا الاسم واللغة.',
  'whatsapp.campaigns.template_create_failed': 'رفض واتساب إنشاء القالب.',
  'whatsapp.campaigns.template_delete_failed': 'رفض واتساب حذف القالب.',
  'whatsapp.campaigns.template_invalid': 'بيانات القالب غير صالحة.',
  'whatsapp.campaigns.template_header_invalid':
    'العنوان والتذييل سطر واحد بدون متغيرات.',
  'whatsapp.campaigns.template_variables_invalid':
    'المتغيرات يجب أن تكون مرقمة بالترتيب (1، 2، …)، مع مثال لكل متغير، ولا يبدأ النص أو ينتهي بمتغير.',
  'whatsapp.campaigns.template_not_found':
    'القالب غير موجود أو لم تتم الموافقة عليه.',
  'whatsapp.campaigns.template_not_sendable':
    'هذا القالب غير مدعوم للإرسال من هنا.',
  'whatsapp.campaigns.template_parameters': 'قيم المتغيرات ناقصة أو غير صالحة.',
  'whatsapp.campaigns.sample_required':
    'قالب العنوان المصوّر يحتاج صورة نموذجية.',
  'whatsapp.campaigns.sample_failed': 'تعذر رفع الصورة النموذجية إلى واتساب.',
  'whatsapp.campaigns.created': 'تم إنشاء مسودة حملة واتساب.',
  'whatsapp.campaigns.retrieved': 'تم جلب حملات واتساب.',
  'whatsapp.campaigns.retrieved_one': 'تم جلب حملة واتساب.',
  'whatsapp.campaigns.updated': 'تم تحديث الحملة.',
  'whatsapp.campaigns.deleted': 'تم حذف الحملة.',
  'whatsapp.campaigns.not_found': 'حملة واتساب غير موجودة.',
  'whatsapp.campaigns.not_editable':
    'يمكن تعديل أو حذف الحملات في حالة المسودة فقط.',
  'whatsapp.campaigns.invalid_transition':
    'هذا الإجراء غير مسموح في حالة الحملة الحالية.',
  'whatsapp.campaigns.no_template': 'اختر قالباً معتمداً للحملة أولاً.',
  'whatsapp.campaigns.no_audience': 'أضف أرقام المستلمين أولاً.',
  'whatsapp.campaigns.variables_missing': 'حدد قيمة لكل متغير في القالب.',
  'whatsapp.campaigns.header_image_missing': 'هذا القالب يحتاج صورة للعنوان.',
  'whatsapp.campaigns.header_image_saved': 'تم حفظ صورة العنوان.',
  'whatsapp.campaigns.header_upload_failed':
    'تعذر رفع صورة العنوان إلى واتساب.',
  'whatsapp.campaigns.image_invalid': 'الصورة يجب أن تكون JPEG أو PNG.',
  'whatsapp.campaigns.file_invalid':
    'نوع الملف غير مدعوم. المسموح: صورة JPEG/PNG أو PDF.',
  'whatsapp.campaigns.file_too_large': 'حجم الملف أكبر من المسموح.',
  'whatsapp.campaigns.excel_missing_file': 'أرفق ملف Excel.',
  'whatsapp.campaigns.excel_not_xlsx': 'الملف يجب أن يكون بصيغة ‎.xlsx.',
  'whatsapp.campaigns.excel_unreadable': 'تعذر قراءة ملف Excel.',
  'whatsapp.campaigns.excel_missing_column':
    'لم يتم العثور على عمود رقم الجوال (phone) في الصف الأول.',
  'whatsapp.campaigns.excel_too_many_rows':
    'الملف يحتوي على عدد صفوف أكبر من المسموح.',
  'whatsapp.campaigns.audience_imported': 'تم استيراد الأرقام.',
  'whatsapp.campaigns.audience_cleared': 'تم حذف جميع الأرقام.',
  'whatsapp.campaigns.audience_summary': 'تم جلب ملخص الجمهور.',
  'whatsapp.campaigns.recipients_retrieved': 'تم جلب المستلمين.',
  'whatsapp.campaigns.stats_retrieved': 'تم جلب إحصائيات الحملة.',
  'whatsapp.campaigns.phone_invalid':
    'رقم الجوال غير صالح. استخدم الصيغة الدولية مثل ‎+9665XXXXXXXX.',
  'whatsapp.campaigns.test_sent': 'تم إرسال الرسالة التجريبية.',
  'whatsapp.campaigns.launched': 'بدأ إرسال الحملة.',
  'whatsapp.campaigns.scheduled': 'تمت جدولة الحملة.',
  'whatsapp.campaigns.unscheduled': 'تم إلغاء الجدولة وإرجاع الحملة إلى مسودة.',
  'whatsapp.campaigns.schedule_in_past': 'وقت الجدولة يجب أن يكون في المستقبل.',
  'whatsapp.campaigns.schedule_too_far':
    'لا يمكن الجدولة لأكثر من 24 يوماً مقدماً.',
  'whatsapp.campaigns.paused': 'تم إيقاف الإرسال مؤقتاً.',
  'whatsapp.campaigns.resumed': 'تم استئناف الإرسال.',
  'whatsapp.campaigns.cancelled': 'تم إلغاء الحملة.',
  'whatsapp.campaigns.conversations_retrieved': 'تم جلب المحادثات.',
  'whatsapp.campaigns.conversation_retrieved': 'تم جلب المحادثة.',
  'whatsapp.campaigns.conversation_not_found': 'المحادثة غير موجودة.',
  'whatsapp.campaigns.media_not_found': 'الملف غير موجود.',
  'whatsapp.campaigns.reply_sent': 'تم إرسال الرسالة.',
  'whatsapp.campaigns.reply_unknown':
    'لم يؤكد واتساب الإرسال. تحقق من المحادثة قبل إعادة المحاولة.',
  'whatsapp.campaigns.reply_failed': 'تعذر إرسال الرسالة.',
  'whatsapp.campaigns.window_closed':
    'انتهت مهلة 24 ساعة منذ آخر رسالة من العميل. أرسل قالباً معتمداً.',
  'whatsapp.campaigns.opted_in': 'تم إلغاء إيقاف الرسائل لهذا الرقم.',
} as const;

export type ErrorCode = keyof typeof MESSAGES;

export const messageFor = (code: string): string =>
  (MESSAGES as Record<string, string>)[code] ?? MESSAGES['common.internal'];
