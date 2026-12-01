// The security deck, EN and AR. Every claim traces to docs/06-security/security-architecture.md,
// the ADRs it names, or a figure from `npm run stats --json`.
//
// The owner asked for the planned-but-not-built items too, so §10 names them and says plainly which
// controls are implemented-but-conditional on deployment configuration. A deck that only lists
// strengths is a deck nobody can act on.

export const build = (d, S, lang) => {
  const ar = lang === 'ar';
  // Western numerals in Arabic too — see the kit header.
  const n = (x) => x.toLocaleString('en-US');

  // ── Cover ────────────────────────────────────────────────────────────────
  d.cover(
    ar
      ? {
          kicker: 'إيجى كاش · ECMS',
          title: 'أمن النظام',
          subtitle:
            'الأمن خصيصة من خصائص المنصة، لا ميزة فى كل مديول؛ يُبنى مرة واحدة فى الطبقة الأولى ويرثه كل مديول.',
          meta: `الإصدار ${S.version}  ·  ${n(S.figures.permissionKeys)} مفتاح صلاحية  ·  ${n(S.figures.refusalSpecs)} ملف اختبار يُثبت رفضًا\nمتوافق مع OWASP ASVS المستوى الثانى  ·  كل رقم هنا محسوب من المستودع (npm run stats)`,
        }
      : {
          kicker: 'EGYCASH · ECMS',
          title: 'Security in ECMS',
          subtitle:
            'Security is a platform property, not a feature per module: built once in Layer 1 and inherited by every module.',
          meta: `Version ${S.version}  ·  ${n(S.figures.permissionKeys)} permission keys  ·  ${n(S.figures.refusalSpecs)} test files that prove a refusal\nAligned with OWASP ASVS L2  ·  every figure computed from the repository (npm run stats)`,
        },
  );

  // ── 1. The posture ───────────────────────────────────────────────────────
  {
    const o = ar
      ? { kicker: '1 · الموقف', title: 'مبنى مرة واحدة، ومورّث' }
      : { kicker: '1 · POSTURE', title: 'Built once, inherited everywhere' };
    const s = d.frame(o);
    d.band(
      s,
      ar
        ? 'الرفض هو الحالة الافتراضية فى كل طبقة؛ المسار لا يُركَّب أصلًا بدون إعلان صلاحية، والنواة تتحقق من ذلك عند الإقلاع.'
        : 'Deny by default at every layer. A route does not mount without a permission declaration, and the kernel validates that at boot.',
      { y: d.top(o) },
    );
    d.cards(
      s,
      ar
        ? [
            {
              h: 'الطبقة ١ · المنصة',
              b: 'الهوية، الصلاحيات، الملفات، التدقيق، التشفير، الإشعارات. تُكتب مرة واحدة.',
            },
            {
              h: 'الطبقة ٢ · المديولات',
              b: `${n(S.figures.businessModules)} مديول أعمال. لا يستورد أحدها الآخر، ولا يستورد أحدها الطبقة الرابعة.`,
            },
            {
              h: 'الطبقة ٣ · المشترك',
              b: 'الأدوات النقية وقاعدة المستودعات التى تطبّق نطاق البيانات على كل استعلام.',
            },
            {
              h: 'الطبقة ٤ · البنية التحتية',
              b: 'قاعدة البيانات، Redis، الطوابير، النقل. لا يصل إليها مديول أبدًا.',
            },
            {
              h: 'القواعد يفرضها الـ lint',
              b: `${n(S.figures.layerRules)} قواعد فى eslint.config.js؛ تجاوُز الطبقة يُسقط الـ CI، لا يُترك للمراجعة.`,
            },
            {
              h: 'الوصلات تفشل مُغلقة',
              b: 'مديول يسأل المنصة عن حقيقة يملكها غيره؛ غياب المصدر يعنى «لا» لا «نعم».',
            },
          ]
        : [
            {
              h: 'Layer 1 · Platform',
              b: 'Identity, authorization, files, audit, crypto, notifications. Written once.',
            },
            {
              h: 'Layer 2 · Modules',
              b: `${n(S.figures.businessModules)} business modules. None imports another; none imports Layer 4.`,
            },
            {
              h: 'Layer 3 · Shared',
              b: 'Pure helpers and the base repository that applies the data scope to every query.',
            },
            {
              h: 'Layer 4 · Infrastructure',
              b: 'Database, Redis, queues, transport. A module never reaches it.',
            },
            {
              h: 'Lint enforces the rules',
              b: `${n(S.figures.layerRules)} rules in eslint.config.js. A layer violation fails CI; it is not left to review.`,
            },
            {
              h: 'Seams fail closed',
              b: 'A module asks the platform for a fact another owns. No source means "no", never "yes".',
            },
          ],
      { y: d.top(o) + 1.15, cols: 3, h: 1.85 },
    );
  }

  // ── 2. Authentication ────────────────────────────────────────────────────
  {
    const o = ar
      ? {
          kicker: '2 · الهوية',
          title: 'تسجيل الدخول',
          note: 'ADR-006 للجلسات، ADR-035 لمفاتيح المرور، ADR-039 لنافذة الخمول',
        }
      : {
          kicker: '2 · AUTHENTICATION',
          title: 'Signing in',
          note: 'ADR-006 for sessions, ADR-035 for passkeys, ADR-039 for the inactivity window',
        };
    const s = d.frame(o);
    d.lines(
      s,
      ar
        ? [
            {
              tone: 'ok',
              h: 'كلمات المرور',
              b: 'تجزئة argon2id، وسياسة كلمات مرور قابلة للضبط من شاشة الإعدادات',
            },
            {
              tone: 'ok',
              h: 'رمز الوصول',
              b: '١٥ دقيقة، يُحفظ فى ذاكرة الصفحة فقط؛ لا localStorage ولا sessionStorage',
            },
            {
              tone: 'ok',
              h: 'رمز التجديد',
              b: 'كوكى httpOnly بـ SameSite=Strict لمدة ٧ أيام، ويُدوَّر عند كل تجديد',
            },
            {
              tone: 'ok',
              h: 'المصادقة الثنائية',
              b: 'TOTP، ومفاتيح المرور (WebAuthn) ببصمة أو بالوجه وتُحسب عاملًا ثانيًا',
            },
            {
              tone: 'ok',
              h: 'حدود المحاولات',
              b: '١٠ محاولات لكل معرّف و٣٠ محاولة فاشلة لكل عنوان خلال ٥ دقائق، ثم إغلاق متزايد',
            },
            {
              tone: 'ok',
              h: 'نافذة الخمول',
              b: 'إعداد لا متغيّر نشر؛ ٣٠ دقيقة افتراضيًا، والجلسة تُلغى لا تُرفض، والسبب يُسجَّل',
            },
            {
              tone: 'ok',
              h: 'الجلسات',
              b: 'شاشة تعرض كل جلسة وتتيح إلغاءها، وكل حدث هوية يُدقَّق',
            },
            {
              tone: 'no',
              h: 'الدخول الموحَّد OIDC',
              b: 'نقطة امتداد مُصمَّمة وغير مبنية؛ انظر القسم السادس',
            },
          ]
        : [
            {
              tone: 'ok',
              h: 'Passwords',
              b: 'argon2id hashing, with a password policy configurable from the settings screen',
            },
            {
              tone: 'ok',
              h: 'Access token',
              b: '15 minutes, held in page memory only — never localStorage or sessionStorage',
            },
            {
              tone: 'ok',
              h: 'Refresh token',
              b: 'httpOnly SameSite=Strict cookie, 7 days, rotated on every renewal',
            },
            {
              tone: 'ok',
              h: 'Second factor',
              b: 'TOTP, and passkeys (WebAuthn) by fingerprint or Face ID, counting as the second factor',
            },
            {
              tone: 'ok',
              h: 'Rate limits',
              b: '10 attempts per identifier and 30 failed per address per 5 minutes, then lockout with backoff',
            },
            {
              tone: 'ok',
              h: 'Inactivity window',
              b: 'A setting, not a deployment variable. 30 minutes by default; the session is revoked, not merely refused, and the reason is recorded',
            },
            {
              tone: 'ok',
              h: 'Sessions',
              b: 'A screen lists every session and revokes it. Every auth event is audited',
            },
            {
              tone: 'no',
              h: 'OIDC SSO',
              b: 'A designed-in extension point, not built — see section 6',
            },
          ],
      { y: d.top(o), h: 0.56, gap: 0.08 },
    );
  }

  // ── 3. Stolen refresh token ──────────────────────────────────────────────
  {
    const o = ar
      ? { kicker: '3 · الهوية', title: 'لو سُرق رمز التجديد' }
      : { kicker: '3 · AUTHENTICATION', title: 'When a refresh token is stolen' };
    const s = d.frame(o);
    d.band(
      s,
      ar
        ? 'الرمز المستعمَل مرتين دليل سرقة لا خطأ عابر؛ فالعائلة كلها تُلغى، لا الرمز وحده.'
        : 'A token used twice is evidence of theft, not a glitch. The whole family is revoked, not just that token.',
      { y: d.top(o), tone: 'amber' },
    );
    d.flow(
      s,
      ar
        ? [
            'الرمز يُستعمل مرة ثانية',
            'العائلة كلها تُلغى',
            'الجلسات تدخل قائمة الحظر فى Redis',
            '401 AUTH_SESSION_REVOKED',
            'صف تدقيق وتنبيه حرج',
          ]
        : [
            'Token reused',
            'Whole family revoked',
            'Sessions denylisted in Redis',
            '401 AUTH_SESSION_REVOKED',
            'Audit row + critical alert',
          ],
      { y: d.top(o) + 1.2 },
    );
    d.cards(
      s,
      ar
        ? [
            {
              h: 'لماذا العائلة كلها',
              b: 'رمز التجديد يُدوَّر عند كل استخدام، فالرمز القديم لا يصلح لشىء عند صاحبه الشرعى. استعماله مرة ثانية يعنى أن نسخة منه عند غيره، والنسخة الوحيدة الآمنة هى أن لا تبقى نسخة تعمل.',
            },
            {
              h: 'ما يراه المسؤول',
              b: 'سبب الإلغاء مكتوب: refresh-reuse معناها «أُخذت الجلسة»، وidle-timeout معناها «ترك مكانه». الفرق بين الاثنين هو كل ما يحتاجه قارئ السجل.',
            },
            {
              h: 'ومن يراه',
              b: 'التنبيه إشعار حرج يتجاوز ساعات الهدوء ويصل كل من يملك رؤية سجل التدقيق على مستوى المنظمة، لا رسالة فى ملف يقرأها أحد لاحقًا.',
            },
          ]
        : [
            {
              h: 'Why the whole family',
              b: 'The refresh token rotates on every use, so the old one is worthless to its rightful owner. A second use means somebody else holds a copy — and the only safe response is that no copy keeps working.',
            },
            {
              h: 'What an administrator sees',
              b: 'The revocation reason is recorded: refresh-reuse means "the session was taken", idle-timeout means "they stepped away". Telling those two apart is all a log reader needs.',
            },
            {
              h: 'And who sees it',
              b: 'The alert is a critical notification that bypasses quiet hours and reaches everyone with organization-wide audit visibility — not a line in a file somebody reads later.',
            },
          ],
      { y: d.top(o) + 2.6, cols: 3, h: 2.1 },
    );
  }

  // ── 4. Authorization ─────────────────────────────────────────────────────
  {
    const o = ar
      ? {
          kicker: '4 · الصلاحيات',
          title: 'أربع طبقات، والرفض افتراضى فى كلٍّ منها',
          note: 'ADR-004',
        }
      : {
          kicker: '4 · AUTHORIZATION',
          title: 'Four layers, each denying by default',
          note: 'ADR-004',
        };
    const s = d.frame(o);
    d.table(s, {
      y: d.top(o),
      head: ar ? ['الطبقة', 'ما تتحقق منه'] : ['Layer', 'What it checks'],
      rows: ar
        ? [
            [
              'وسيط المسار',
              "authenticate ثم authorize('applicant.edit') — ولا مسار يُركَّب بدون إعلان صلاحية",
            ],
            [
              'الخدمة',
              'قواعد العمل والتحقق على مستوى السجل الواحد، مثل حُرّاس الانتقال بين الحالات',
            ],
            ['المستودع', 'نطاق البيانات يُطبَّق تلقائيًا على كل استعلام، فى BaseRepository وحدها'],
            ['الواجهة', 'بوابات <Can> لتجربة الاستخدام فقط؛ السلطة تبقى على الخادم'],
          ]
        : [
            [
              'Route middleware',
              "authenticate → authorize('applicant.edit') — and no route mounts without a permission declaration",
            ],
            ['Service', 'Business rules and record-level checks, such as state-transition guards'],
            [
              'Repository',
              'The data scope, applied automatically to every query, in BaseRepository alone',
            ],
            ['Frontend', '<Can> gates for UX only. The server remains the authority'],
          ],
      widths: [2.9, 8.9],
      fontSize: 12.5,
    });
    d.band(
      s,
      ar
        ? 'كل رفض 403 يُدقَّق، لأن تجريب الصلاحيات إشارة فى ذاته؛ و404 حيث يكون وجود السجل نفسه معلومة حسّاسة.'
        : 'Every 403 is audited, because permission probing is itself a signal — and 404 where the existence of a record is the sensitive part.',
      { y: d.top(o) + 2.15 },
    );
    d.stats(
      s,
      ar
        ? [
            { v: n(S.figures.permissionKeys), k: 'مفتاح صلاحية' },
            { v: n(S.figures.platformPermissionKeys), k: 'منها تملكه المنصة' },
            { v: n(S.figures.permissionResources), k: 'مورد صلاحيات فى المديولات' },
            { v: n(S.figures.refusalSpecs), k: 'ملف اختبار يُثبت رفضًا' },
          ]
        : [
            { v: n(S.figures.permissionKeys), k: 'permission keys' },
            { v: n(S.figures.platformPermissionKeys), k: 'owned by the platform' },
            { v: n(S.figures.permissionResources), k: 'module permission resources' },
            { v: n(S.figures.refusalSpecs), k: 'test files proving a refusal' },
          ],
      { y: d.top(o) + 3.25, h: 1.4 },
    );
  }

  // ── 5. Data scopes ───────────────────────────────────────────────────────
  {
    const o = ar
      ? {
          kicker: '5 · الصلاحيات',
          title: 'نطاق البيانات',
          note: 'المفتاح يقول «ماذا»، والنطاق يقول «عن مَن»',
        }
      : {
          kicker: '5 · AUTHORIZATION',
          title: 'Data scopes',
          note: 'The key says what; the scope says about whom',
        };
    const s = d.frame(o);
    d.flow(
      s,
      ar
        ? ['ما أنشأتُه', 'قسمى', 'إدارتى', 'فرعى', 'المنظمة كلها']
        : ['What I created', 'My section', 'My department', 'My branch', 'The organization'],
      { y: d.top(o), h: 1.0 },
    );
    d.cards(
      s,
      ar
        ? [
            {
              h: 'مكان واحد يفرضه',
              b: 'النطاق يُطبَّق فى BaseRepository وحدها، فكل مستودع يرثه بالشكل نفسه. مستودع لا يستقبل مدخلات خامًا أبدًا، بل مرشّحات مكتوبة النوع، وهذا هو ما يسدّ ثغرة حقن عوامل NoSQL من أصلها.',
            },
            {
              h: 'الممنوح لا يُوسَّع',
              b: 'المنح على مستوى الفرع يقرأ الفرع كاملًا، وعلى مستوى الإدارة يقرأ أقسامها كلها. مَن مُنح على نطاق أضيق لا يرى أوسع منه بأى مسار، ولو كتب الرابط بنفسه.',
            },
            {
              h: 'والكتابة كذلك',
              b: 'الكتابة تُحكَم على الفرع الذى يقع فيه السجل، قبل أن تُكتب لا بعدها. ومفتاح على نطاق «ما أنشأتُه» لا يكتب لأحد غير نفسه.',
            },
          ]
        : [
            {
              h: 'One place enforces it',
              b: 'The scope is applied in BaseRepository alone, so every repository inherits it identically. A repository never accepts raw input — only typed filters, which is what closes NoSQL operator injection at the source.',
            },
            {
              h: 'A grant is never widened',
              b: 'A branch grant reads the whole branch; a department grant reads its sections. Somebody granted a narrower scope cannot reach a wider one by any path, including typing the URL.',
            },
            {
              h: 'Writes too',
              b: 'A write is judged on the branch the record is filed under, before it is written rather than after. A key held at own scope writes for nobody but its holder.',
            },
          ],
      { y: d.top(o) + 1.25, cols: 3, h: 2.35 },
    );
    d.band(
      s,
      ar
        ? 'IDOR لا يُحارَب بالمراجعة؛ يُحارَب بأن يكون الترشيح فى مكان واحد يستحيل تجاوزه.'
        : 'IDOR is not fought by review. It is fought by putting the filter in one place nothing can bypass.',
      { y: d.top(o) + 4.0, h: 0.8 },
    );
  }

  // ── 6. Data protection ───────────────────────────────────────────────────
  {
    const o = ar
      ? { kicker: '6 · حماية البيانات', title: 'البيانات الشخصية والملفات' }
      : { kicker: '6 · DATA PROTECTION', title: 'Personal data and files' };
    const s = d.frame(o);
    d.lines(
      s,
      ar
        ? [
            { tone: 'ok', h: 'فى النقل', b: 'TLS فى كل مكان، تنتهى عند Railway، مع HSTS' },
            {
              tone: 'ok',
              h: 'فى التخزين',
              b: 'تشفير أقراص المزوّد، وبيانات الموصّلات مشفَّرة على مستوى التطبيق بـ AES-256-GCM قبل حفظها',
            },
            {
              tone: 'ok',
              h: 'الأرقام القومية',
              b: 'مُقنَّعة افتراضيًا فى كل قائمة (298*******4567)، وكشفها كاملًا مفتاح منفصل من فئة viewSensitive',
            },
            {
              tone: 'ok',
              h: 'السجلات',
              b: 'الأرقام القومية والهواتف والعناوين تُحجب من سجلات النظام بمسارات حجب Pino، ولا تظهر فى رابط أبدًا',
            },
            {
              tone: 'ok',
              h: 'الملفات',
              b: 'لا خدمة ملفات ثابتة؛ نقطة مُصرَّح بها وروابط موقَّعة قصيرة العمر، وتحقّق من النوع والحجم لكل فئة، ومجموع تحقق للسلامة',
            },
            {
              tone: 'warn',
              h: 'فحص الفيروسات',
              b: 'ClamAV على كل رفع عندما يُضبط CLAMAV_HOST؛ الملف محجوب عن كل مسار تحميل حتى يجيب الخادم، وفاحص لم يُجب لا يعطى «سليم» أبدًا',
            },
          ]
        : [
            { tone: 'ok', h: 'In transit', b: 'TLS everywhere, terminated at Railway, with HSTS' },
            {
              tone: 'ok',
              h: 'At rest',
              b: 'Provider disk encryption, and connector credentials encrypted at application level with AES-256-GCM before storage',
            },
            {
              tone: 'ok',
              h: 'National IDs',
              b: 'Masked by default in every list (298*******4567); showing one in full is a separate viewSensitive-class key',
            },
            {
              tone: 'ok',
              h: 'Logs',
              b: 'National IDs, phones and addresses are redacted from system logs by Pino redaction paths, and never appear in a URL',
            },
            {
              tone: 'ok',
              h: 'Files',
              b: 'No static serving. An authorized endpoint and short-lived signed URLs, per-category mime and size validation, and a checksum for integrity',
            },
            {
              tone: 'warn',
              h: 'Virus scanning',
              b: 'ClamAV on every upload when CLAMAV_HOST is set. A file is withheld from every download path until the daemon answers, and a scanner that could not answer never yields clean',
            },
          ],
      { y: d.top(o), h: 0.62, gap: 0.1 },
    );
    d.band(
      s,
      ar
        ? 'التقنيع هو الافتراض، والكشف هو الاستثناء المُمنوح والمُدقَّق؛ وهذا الترتيب هو ما يجعل النسيان آمنًا.'
        : 'Masking is the default and disclosure is the granted, audited exception. That order is what makes forgetting safe.',
      { y: d.top(o) + 4.45, h: 0.85 },
    );
  }

  // ── 7. The threat table ──────────────────────────────────────────────────
  {
    const o = ar
      ? { kicker: '7 · الضوابط', title: 'التهديد، والضابط الذى يقابله' }
      : { kicker: '7 · CONTROLS', title: 'The threat, and the control that answers it' };
    const s = d.frame(o);
    d.table(s, {
      y: d.top(o),
      head: ar ? ['التهديد', 'الضابط'] : ['Threat', 'Control'],
      rows: ar
        ? [
            [
              'حقن عوامل NoSQL',
              'تحقّق Zod عند الحدّ، ومستودعات لا تستقبل غير مرشّحات مكتوبة النوع، وexpress-mongo-sanitize حزامًا ثانيًا',
            ],
            [
              'XSS',
              'هروب React، وdangerouslySetInnerHTML ممنوع بالـ lint، وCSP عبر Helmet، ورمز الوصول لا يدخل مخزنًا أبدًا',
            ],
            [
              'CSRF',
              'كوكى التجديد SameSite=Strict مع قائمة CORS، وكل تغيير حالة يطلب رمز Bearer لا كوكى',
            ],
            [
              'SSRF',
              'كل طلب خارج يمرّ من باب واحد (ADR-033): قائمة مضيفين مسموحين، ورفض أى عنوان يحلّ إلى شبكة خاصة، وإعادة حكم على كل تحويل',
            ],
            ['الإسناد الجَماعى', 'كل DTO مخطّط Zod صريح بـ strict()، فالمفاتيح غير المعروفة تُحذف'],
            [
              'IDOR',
              'ترشيح النطاق فى BaseRepository، مع تحقّق المِلكية على مستوى السجل فى الخدمات',
            ],
            ['القوة الغاشمة', 'حدود معدّل فى Redis لكل صنف مسار، وإغلاق حسابات، وتنبيهات'],
            [
              'الاعتماديات',
              'ملف قفل، وتدقيق يُسقط الـ CI على أى ثغرة عالية أو حرجة، وانقطاع السجل ليس نجاحًا',
            ],
            ['تسريب الأسرار', 'مسح كل ملف مُتتبَّع قبل التثبيت؛ شكل اعتماد واحد يُسقط الـ CI'],
          ]
        : [
            [
              'NoSQL operator injection',
              'Zod validation at the edge, repositories that accept typed filters only, and express-mongo-sanitize as belt and braces',
            ],
            [
              'XSS',
              'React escaping, dangerouslySetInnerHTML lint-banned, CSP via Helmet, and the access token never in a storage API',
            ],
            [
              'CSRF',
              'Refresh cookie SameSite=Strict with a CORS allowlist; every state change requires a Bearer token, not a cookie',
            ],
            [
              'SSRF',
              'Every outbound request leaves through one door (ADR-033): a host allowlist, refusal of any destination resolving to a private address, redirects re-judged per hop',
            ],
            [
              'Mass assignment',
              'Every DTO is an explicit Zod schema with strict() — unknown keys are stripped',
            ],
            [
              'IDOR',
              'Scope filtering in BaseRepository, with record-level ownership checks in services',
            ],
            ['Brute force', 'Redis rate limiting per route class, account lockouts, and alerting'],
            [
              'Dependency risk',
              'A lockfile, and an audit that fails CI on any high or critical advisory. A registry outage is not a pass',
            ],
            [
              'Secrets leakage',
              'Every tracked file is scanned before install; one credential shape fails CI',
            ],
          ],
      widths: [2.85, 8.95],
      fontSize: 10.5,
    });
    d.band(
      s,
      ar
        ? 'لا شىء فى العمود الأيسر عادةٌ يُتَّبع؛ كل سطر منه إما قاعدة فى الـ lint، أو تحقّق عند الحدّ، أو بوابة تُسقط الـ CI.'
        : 'Nothing in the right-hand column is a habit to follow. Every line of it is a lint rule, a check at the boundary, or a gate that fails CI.',
      { y: d.top(o) + 4.0, h: 0.85 },
    );
  }

  // ── 8. Audit ─────────────────────────────────────────────────────────────
  {
    const o = ar
      ? { kicker: '8 · التدقيق', title: 'ما يُسجَّل، ومن يُنبَّه', note: 'ADR-012' }
      : { kicker: '8 · AUDIT', title: 'What is recorded, and who is told', note: 'ADR-012' };
    const s = d.frame(o);
    d.cards(
      s,
      ar
        ? [
            {
              h: 'كل تعديل، بلا استثناء',
              b: '100% من عمليات التعديل تُدقَّق، مع الفاعل وعنوانه ورقم الطلب. والقيَم القديمة والجديدة معها، إلا ما كان بيانات شخصية حسّاسة فلا يُكتب فى الوضوح.',
            },
            {
              h: 'وكل حدث أمنى',
              b: 'الدخول، والفشل فيه، ورفض الصلاحيات، والتصدير، وتحميل الملفات. التصدير مفتاح مُمنوح ومُدقَّق تحديدًا لأن خروج البيانات بالجملة يجب أن يكون قرارًا لا عادة.',
            },
            {
              h: 'ومفاتيح الطوارئ',
              b: 'استخدام مفتاح طوارئ (مثل file.purge) يكتب صفًا ويرفع إشارة من الطلب نفسه لا من مسح لاحق. تنبيه واحد لكل شخص فى الساعة، وكل استخدام يحفظ صفه كاملًا.',
            },
          ]
        : [
            {
              h: 'Every mutation, no exception',
              b: '100% of mutations are audited with the actor, their IP and the request id — and the before and after values, except where those are sensitive personal data, which is never written in the clear.',
            },
            {
              h: 'And every security event',
              b: 'Logins, failures, permission denials, exports, file downloads. Export is a granted, audited key precisely because bulk data egress should be a decision rather than a habit.',
            },
            {
              h: 'And break-glass keys',
              b: 'Using a break-glass key such as file.purge writes a row and raises a signal from the request itself, not from a later sweep. One alert per person per hour; every use keeps its full row.',
            },
          ],
      { y: d.top(o), cols: 3, h: 2.3 },
    );
    d.lines(
      s,
      ar
        ? [
            {
              tone: 'ok',
              h: 'تنبيهات تعمل فى العامل',
              b: 'إعادة استخدام رمز تجديد، وتكرار 403 لشخص واحد، وعواصف الإغلاق، وقفزات التصدير، ونمو الرسائل الميتة',
            },
            {
              tone: 'ok',
              h: 'ووصولها مضمون',
              b: 'كل تنبيه صف تدقيق وحدث، والإشعارات تسلّمه إشعارًا حرجًا يتجاوز ساعات الهدوء',
            },
          ]
        : [
            {
              tone: 'ok',
              h: 'Alerts run in the worker',
              b: 'Refresh-token reuse, repeated 403s for one person, lockout storms, export spikes, dead-letter growth',
            },
            {
              tone: 'ok',
              h: 'And they arrive',
              b: 'Each alert is an audit row and an event; notifications deliver it as a critical notification that bypasses quiet hours',
            },
          ],
      { y: d.top(o) + 2.55, h: 0.62, gap: 0.12 },
    );
    d.band(
      s,
      ar
        ? 'سجل التدقيق ليس أرشيفًا يُقرأ بعد الحادثة؛ هو ما يرفع التنبيه وقت وقوعها.'
        : 'The audit log is not an archive to read after the incident. It is what raises the alert during it.',
      { y: d.top(o) + 4.0, h: 0.8 },
    );
  }

  // ── 9. CI as a security gate ─────────────────────────────────────────────
  {
    const o = ar
      ? { kicker: '9 · الخط الآلى', title: 'بوابات لا يمرّها نسيان' }
      : { kicker: '9 · PIPELINE', title: 'Gates that forgetting cannot pass' };
    const s = d.frame(o);
    d.lines(
      s,
      ar
        ? [
            {
              tone: 'ok',
              h: 'لا أسرار فى الشجرة',
              b: 'يُمسح كل ملف مُتتبَّع قبل npm ci؛ مفتاح خاص أو رابط فيه كلمة مرور أو ملف .env مُتتبَّع يُسقط الـ CI',
            },
            {
              tone: 'ok',
              h: 'قواعد الطبقات',
              b: `${n(S.figures.layerRules)} قواعد حدود فى الـ lint؛ استيراد يكسر الطبقات لا يُدمج`,
            },
            {
              tone: 'ok',
              h: 'مصفوفة الصلاحيات',
              b: 'تُولَّد من كتالوج الكود؛ ملف قديم يُسقط الـ CI، فلا تنحرف الوثيقة عن الواقع',
            },
            {
              tone: 'ok',
              h: 'سجل الصفحات',
              b: 'كل صفحة مُعلَنة وقابلة للحلّ وغير فارغة، فى الـ CI وعند الإقلاع معًا',
            },
            {
              tone: 'ok',
              h: 'تدقيق الاعتماديات',
              b: 'أى ثغرة عالية أو حرجة فى اعتماد إنتاجى تُسقط الـ CI؛ والاستثناء بمعرّف وسبب وتاريخ انتهاء يُسقط الـ CI بنفسه بعد مروره',
            },
            {
              tone: 'ok',
              h: 'الاختبارات',
              b: `${n(S.figures.specFiles)} ملف اختبار، منها ${n(S.figures.refusalSpecs)} موضوعه أن شيئًا غير مسموح؛ والتكامل على أربع شرائح متوازية`,
            },
          ]
        : [
            {
              tone: 'ok',
              h: 'No secrets in the tree',
              b: 'Every tracked file is scanned before npm ci; a private key, a connection string with a password, or a tracked .env fails CI',
            },
            {
              tone: 'ok',
              h: 'Layer rules',
              b: `${n(S.figures.layerRules)} boundary rules in lint. An import that breaks the layering does not merge`,
            },
            {
              tone: 'ok',
              h: 'Permission matrix',
              b: 'Generated from the code catalog; a stale file fails CI, so the document cannot drift from reality',
            },
            {
              tone: 'ok',
              h: 'Page registry',
              b: 'Every page declared, resolvable and non-empty — checked in CI and at boot, which are different questions',
            },
            {
              tone: 'ok',
              h: 'Dependency audit',
              b: 'Any high or critical advisory in a production dependency fails CI. A waiver needs an id, a reason and an expiry that itself fails CI once past',
            },
            {
              tone: 'ok',
              h: 'Tests',
              b: `${n(S.figures.specFiles)} test files, ${n(S.figures.refusalSpecs)} of them about something NOT being allowed; integration runs across four parallel shards`,
            },
          ],
      { y: d.top(o), h: 0.66, gap: 0.1 },
    );
  }

  // ── 10. Planned / conditional ────────────────────────────────────────────
  {
    const o = ar
      ? {
          kicker: '10 · ما لم يُبنَ بعد',
          title: 'مخطَّط، أو مبنىٌّ ومشروط',
          note: 'طلبت هذا تحديدًا؛ وعرضٌ يذكر القوة وحدها لا يمكن التصرّف على أساسه',
        }
      : {
          kicker: '10 · NOT YET BUILT',
          title: 'Planned, or built and conditional',
          note: 'You asked for this specifically — and a deck that lists only strengths cannot be acted on',
        };
    const s = d.frame(o);
    d.lines(
      s,
      ar
        ? [
            {
              tone: 'no',
              h: 'الدخول الموحَّد OIDC',
              b: 'نقطة امتداد مُصمَّمة فى معمارية الهوية، ولم تُبنَ. لا يحجب شيئًا اليوم لأن الحسابات تُدار داخل النظام',
            },
            {
              tone: 'warn',
              h: 'فحص الفيروسات',
              b: 'الكود مبنىٌّ كاملًا، وينشط عندما يُضبط CLAMAV_HOST؛ بدون خادم ClamAV لا يُفحص المرفوع. قرار نشر لا قرار برمجة',
            },
            {
              tone: 'warn',
              h: 'تتبّع الأخطاء',
              b: 'تكامل Sentry مبنى، وينشط عندما يُضبط SENTRY_DSN',
            },
            {
              tone: 'warn',
              h: 'حدّ محاولات الدخول',
              b: 'صفحة الدخول أصبحت متاحة من خارج شبكة الشركة (ecms.egycash.com.eg)، والوثيقة تطلب إعادة تأكيد الحدود الحالية بناءً على ذلك',
            },
            {
              tone: 'brand',
              h: 'تحديثات الاعتماديات الآلية',
              b: 'مُطفأة بقرارك فى ٤ أكتوبر ٢٠٢٦؛ التحديث يُجرى بقصد وفى تغيير يُختبر له، وبوابة التدقيق هى الضابط الذى لا يُتجاوز',
            },
            {
              tone: 'brand',
              h: 'أسماء أخطاء الدخول',
              b: 'مفصولة بقرارك: «معرّف غير معروف» و«بيانات خاطئة» رسالتان مختلفتان. الحدود وسجل التدقيق هما ما يحمل الوزن بدلًا من الدمج',
            },
          ]
        : [
            {
              tone: 'no',
              h: 'OIDC SSO',
              b: 'A designed-in extension point in the identity architecture, not built. It blocks nothing today, because accounts are managed inside the system',
            },
            {
              tone: 'warn',
              h: 'Virus scanning',
              b: 'Fully built, and active when CLAMAV_HOST is set. Without a ClamAV host, uploads are not scanned. A deployment decision, not a code one',
            },
            {
              tone: 'warn',
              h: 'Error tracking',
              b: 'The Sentry integration is built, and active when SENTRY_DSN is set',
            },
            {
              tone: 'warn',
              h: 'Login attempt limits',
              b: 'The sign-in page is now reachable from outside the company network (ecms.egycash.com.eg), and the architecture doc asks for the current limits to be re-confirmed in that light',
            },
            {
              tone: 'brand',
              h: 'Automated dependency PRs',
              b: 'Off by your decision of 4 October 2026. Updates are made deliberately, in a change that is tested for them, and the audit gate is the control that cannot be skipped',
            },
            {
              tone: 'brand',
              h: 'Named sign-in failures',
              b: 'Separated by your decision: "unknown identifier" and "wrong credentials" are different messages. The limits and the audit trail carry the weight instead of merging them',
            },
          ],
      { y: d.top(o), h: 0.62, gap: 0.09 },
    );
    d.band(
      s,
      ar
        ? 'ثلاثة من الستة قرارات اتخذتها بنفسك، لا نواقص؛ والفرق بين «غير مبنى» و«مبنىٌّ ومشروط» هو فرق بين شهر عمل وسطرٍ فى الإعداد.'
        : 'Three of the six are your own decisions, not gaps. And the difference between "not built" and "built and conditional" is the difference between a month of work and one line of configuration.',
      { y: d.top(o) + 4.35, h: 0.78, tone: 'amber' },
    );
  }

  // ── 11. Numbers ──────────────────────────────────────────────────────────
  {
    const o = ar
      ? {
          kicker: '11 · الأرقام',
          title: 'محسوبة، لا متذكَّرة',
          note: `من المستودع عند ${S.commit}؛ كل رقم له تعريف مكتوب فى scripts/stats.mjs`,
        }
      : {
          kicker: '11 · NUMBERS',
          title: 'Counted, not remembered',
          note: `From the repository at ${S.commit}. Every figure has a written definition in scripts/stats.mjs`,
        };
    const s = d.frame(o);
    d.stats(
      s,
      ar
        ? [
            { v: n(S.figures.permissionKeys), k: 'مفتاح صلاحية' },
            { v: n(S.figures.refusalSpecs), k: 'اختبار يُثبت رفضًا' },
            { v: n(S.figures.collections), k: 'كوليكشن' },
            { v: n(S.figures.businessModules), k: 'مديول أعمال' },
            { v: n(S.figures.adrs), k: 'قرار معمارى' },
          ]
        : [
            { v: n(S.figures.permissionKeys), k: 'permission keys' },
            { v: n(S.figures.refusalSpecs), k: 'tests proving a refusal' },
            { v: n(S.figures.collections), k: 'collections' },
            { v: n(S.figures.businessModules), k: 'business modules' },
            { v: n(S.figures.adrs), k: 'architecture decisions' },
          ],
      { y: d.top(o), h: 1.5 },
    );
    d.stats(
      s,
      ar
        ? [
            { v: n(S.figures.specFiles), k: 'ملف اختبار' },
            { v: n(S.figures.routeFiles), k: 'ملف مسارات API' },
            { v: n(S.figures.webPages), k: 'صفحة ويب' },
            { v: n(S.figures.documents), k: 'وثيقة' },
            { v: n(S.figures.layerRules), k: 'قاعدة طبقات يفرضها الـ lint' },
          ]
        : [
            { v: n(S.figures.specFiles), k: 'test files' },
            { v: n(S.figures.routeFiles), k: 'API route files' },
            { v: n(S.figures.webPages), k: 'web pages' },
            { v: n(S.figures.documents), k: 'documents' },
            { v: n(S.figures.layerRules), k: 'lint-enforced layer rules' },
          ],
      { y: d.top(o) + 1.75, h: 1.5 },
    );
    d.band(
      s,
      ar
        ? 'رقمٌ بلا تعريف رأىٌ لا قياس؛ ولهذا صار العدّ أمرًا يُنفَّذ (npm run stats) بدلًا من أن يُحسب باليد.'
        : 'A figure without a definition is an opinion, not a measurement — which is why counting is now a command (npm run stats) rather than something done by hand.',
      { y: d.top(o) + 3.6, h: 0.85 },
    );
  }

  // ── Close ────────────────────────────────────────────────────────────────
  d.section(
    ar
      ? {
          number: 'الخلاصة',
          title: 'الأمن هنا ليس طبقةً فوق النظام',
          blurb:
            'هو شكل النظام نفسه: الرفض افتراضى، والنطاق فى مكان واحد، والتقنيع هو الأصل، وكل تعديل مُدقَّق؛ والبوابات التى تمنع الانحراف تعمل فى الـ CI لا فى الذاكرة.',
        }
      : {
          number: 'IN CLOSING',
          title: 'Security here is not a layer on top',
          blurb:
            'It is the shape of the system: deny by default, the scope in one place, masking as the default, every mutation audited — and the gates that stop it drifting run in CI rather than in anybody’s memory.',
        },
  );
};
