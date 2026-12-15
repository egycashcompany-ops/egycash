// The development-lifecycle and technology deck, EN and AR.
//
// Sources: docs/09-guides/development-workflow.md, docs/04-standards/, the ADRs they name,
// .github/workflows/ci.yml, infra/railway/services.json (the Railway services' settings), the
// workspaces' package.json files, and the figures from `npm run stats --json`. Versions are the
// ranges actually declared, not remembered ones.

export const build = (d, S, lang) => {
  const ar = lang === 'ar';
  // Western numerals in Arabic too — see the kit header.
  const n = (x) => x.toLocaleString('en-US');

  // ── Cover ────────────────────────────────────────────────────────────────
  d.cover(
    ar
      ? {
          kicker: 'إيجى كاش · ECMS',
          title: 'كيف نبنى النظام',
          subtitle:
            'دورة حياة التغيير من الفكرة إلى الإنتاج، والتقنيات التى يقوم عليها النظام؛ مصمَّمة لفريق يكبر إلى عشرين مطوّرًا وأكثر.',
          meta: `الإصدار ${S.version}  ·  ${n(S.figures.sourceFiles)} ملف TypeScript  ·  ${n(S.figures.specFiles)} ملف اختبار  ·  ${n(S.figures.businessModules)} مديول أعمال\nمستودع واحد بمساحات عمل npm  ·  مونوليث مُمَوْدَل فى أربع طبقات يفرضها الـ lint`,
        }
      : {
          kicker: 'EGYCASH · ECMS',
          title: 'How we build it',
          subtitle:
            'The lifecycle of a change from idea to production, and the technology underneath — designed for a team that grows past twenty developers.',
          meta: `Version ${S.version}  ·  ${n(S.figures.sourceFiles)} TypeScript files  ·  ${n(S.figures.specFiles)} test files  ·  ${n(S.figures.businessModules)} business modules\nOne npm-workspaces monorepo  ·  a modular monolith in four lint-enforced layers`,
        },
  );

  // ── 1. The shape ─────────────────────────────────────────────────────────
  {
    const o = ar
      ? { kicker: '1 · الشكل', title: 'مونوليث مُمَوْدَل، لا خدمات مصغَّرة', note: 'ADR-003' }
      : { kicker: '1 · SHAPE', title: 'A modular monolith, not microservices', note: 'ADR-003' };
    const s = d.frame(o);
    d.table(s, {
      y: d.top(o),
      head: ar
        ? ['الطبقة', 'ما فيها', 'ماذا يُسمح لها أن تستورد']
        : ['Layer', 'What lives there', 'What it may import'],
      rows: ar
        ? [
            [
              '١ · المنصة',
              'الهوية، الصلاحيات، الملفات، التدقيق، الإشعارات، الطوابير',
              'المنصة، المشترك، البنية التحتية',
            ],
            [
              '٢ · المديولات',
              `${n(S.figures.businessModules)} مديول أعمال، كل واحد يملك بياناته`,
              'مديولات، المنصة، المشترك',
            ],
            [
              '٣ · المشترك',
              'أدوات نقية، وقاعدة المستودعات التى تفرض نطاق البيانات',
              'المشترك وحده',
            ],
            [
              '٤ · البنية التحتية',
              'قاعدة البيانات، Redis، النقل، التسجيل',
              'البنية التحتية، المشترك',
            ],
          ]
        : [
            [
              '1 · Platform',
              'Identity, authorization, files, audit, notifications, queues',
              'platform, shared, infrastructure',
            ],
            [
              '2 · Modules',
              `${n(S.figures.businessModules)} business modules, each owning its data`,
              'modules, platform, shared',
            ],
            [
              '3 · Shared',
              'Pure helpers, and the base repository that enforces data scopes',
              'shared only',
            ],
            ['4 · Infrastructure', 'Database, Redis, transport, logging', 'infrastructure, shared'],
          ],
      widths: [2.3, 5.9, 3.6],
      fontSize: 11.5,
    });
    d.cards(
      s,
      ar
        ? [
            {
              h: 'المديول لا يستورد مديولًا',
              b: 'عندما يحتاج مديول حقيقةً يملكها غيره، يسجّل المالك إغلاقًا على وصلة فى المنصة ويقرأ المستهلك من المنصة. لا أحد منهما يستورد الآخر، وغياب المصدر يعنى «لا».',
            },
            {
              h: 'والـ lint هو الذى يفرض',
              b: `${n(S.figures.layerRules)} قواعد حدود فى eslint.config.js. القاعدة التى تُترك للمراجعة تعيش إلى أول موعد تسليم ضاغط، والقاعدة التى تُسقط الـ CI تعيش.`,
            },
            {
              h: 'وشكل الميزة واحد',
              b: 'تسع ملفات لكل ميزة: model، repository، service، controller، validation، routes، events، spec، index. والاستيراد العميق يمنعه الـ lint، فالميزة لها سطح واحد.',
            },
          ]
        : [
            {
              h: 'A module never imports a module',
              b: 'When one needs a fact another owns, the owner registers a closure on a platform seam and the consumer reads it there. Neither imports the other, and no source means "no".',
            },
            {
              h: 'And lint is what enforces it',
              b: `${n(S.figures.layerRules)} boundary rules in eslint.config.js. A rule left to review lasts until the first tight deadline; a rule that fails CI lasts.`,
            },
            {
              h: 'Every feature has one shape',
              b: 'Nine files per feature: model, repository, service, controller, validation, routes, events, spec, index. Deep imports are lint-blocked, so a feature has exactly one surface.',
            },
          ],
      { y: d.top(o) + 2.6, cols: 3, h: 2.1 },
    );
  }

  // ── 2. Branching ─────────────────────────────────────────────────────────
  {
    const o = ar
      ? { kicker: '2 · الفروع', title: 'GitHub Flow بجذع تجميع' }
      : { kicker: '2 · BRANCHES', title: 'GitHub Flow with a staging trunk' };
    const s = d.frame(o);
    d.table(s, {
      y: d.top(o),
      head: ar ? ['الفرع', 'دوره', 'الحماية'] : ['Branch', 'Role', 'Protection'],
      rows: ar
        ? [
            [
              'main',
              'الإنتاج. لا يُدمج فيه إلا طلب إصدار من develop',
              'فحوص ومراجعة إلزامية، ولا دفع مباشر',
            ],
            ['develop', 'جذع التجميع والبيئة التجريبية', 'فحوص ومراجعة إلزامية، ولا دفع مباشر'],
            [
              'feat/… fix/… chore/… docs/… refactor/…',
              'فروع عمل قصيرة العمر من develop، أيام لا أسابيع',
              'تُدمج بـ squash',
            ],
            [
              'hotfix/…',
              'من main لإصلاح إنتاجى عاجل، ويُدمج فى الاثنين',
              'مراجعة مُعجَّلة، والفحوص باقية',
            ],
          ]
        : [
            [
              'main',
              'Production. Only release PRs from develop',
              'Required checks and review; no direct pushes',
            ],
            [
              'develop',
              'The integration trunk and the staging environment',
              'Required checks and review; no direct pushes',
            ],
            [
              'feat/… fix/… chore/… docs/… refactor/…',
              'Short-lived work branches off develop — days, not weeks',
              'Squash-merged',
            ],
            [
              'hotfix/…',
              'Off main for an urgent production fix, merged to both',
              'Expedited review; the checks stay',
            ],
          ],
      widths: [3.3, 5.3, 3.2],
      fontSize: 11,
    });
    d.lines(
      s,
      ar
        ? [
            {
              h: 'رسائل الالتزام',
              b: 'Conventional Commits يفرضها commitlint؛ والنطاق هو مسار المديول: feat(hr/applicants)',
            },
            {
              h: 'الدمج بـ squash',
              b: 'عنوان الطلب يصبح الالتزام، فعنوان الطلب يتبع الصيغة نفسها، والتاريخ يبقى مقروءًا',
            },
            {
              h: 'سجل التغييرات',
              b: 'يُولَّد من رسائل الالتزام، فالإصدار لا يحتاج أحدًا يتذكّر ما حدث فيه',
            },
          ]
        : [
            {
              h: 'Commit messages',
              b: 'Conventional Commits, enforced by commitlint. The scope is the module path: feat(hr/applicants)',
            },
            {
              h: 'Squash merge',
              b: 'The PR title becomes the commit, so PR titles follow the same format and the history stays readable',
            },
            {
              h: 'Changelog',
              b: 'Generated from the commit messages, so a release needs nobody to remember what went into it',
            },
          ],
      { y: d.top(o) + 2.55, h: 0.62, gap: 0.1 },
    );
  }

  // ── 3. The lifecycle ─────────────────────────────────────────────────────
  {
    const o = ar
      ? { kicker: '3 · الدورة', title: 'رحلة التغيير' }
      : { kicker: '3 · LIFECYCLE', title: 'The journey of a change' };
    const s = d.frame(o);
    d.flow(
      s,
      ar
        ? [
            'حاجة أو فكرة',
            'أثر معمارى؟',
            'وثيقة وقرار أولًا',
            'فرع من develop',
            'كود واختبارات ووثائق',
          ]
        : [
            'Need or idea',
            'Design impact?',
            'Docs and ADR first',
            'Branch off develop',
            'Code, tests, docs',
          ],
      { y: d.top(o), h: 1.0 },
    );
    d.flow(
      s,
      ar
        ? [
            'طلب دمج صغير',
            'الـ CI والمراجعة',
            'squash إلى develop',
            'تحقّق على التجريبى',
            'طلب إصدار إلى main',
          ]
        : [
            'A small PR',
            'CI and review',
            'Squash to develop',
            'Verify on staging',
            'Release PR to main',
          ],
      { y: d.top(o) + 1.2, h: 1.0 },
    );
    d.lines(
      s,
      ar
        ? [
            {
              tone: 'brand',
              h: 'التصميم قبل الكود',
              b: 'لكل ما هو معمارى: خدمة منصة، مديول جديد، تغيير مخطّط، صلاحية جديدة. وثيقة تُراجَع أولًا، ثم الكود',
            },
            {
              tone: 'brand',
              h: 'طلبات صغيرة',
              b: 'شريحة واحدة أو موضوع واحد؛ وما زاد على خمسمئة سطر يُقسَّم',
            },
            {
              tone: 'brand',
              h: 'الوثائق تسافر مع الكود',
              b: 'الطلب الذى يغيّر سلوكًا يحدّث وثيقته فى الطلب نفسه، لا فى طلب لاحق لن يأتى',
            },
            {
              tone: 'brand',
              h: 'مراجعة بسياق جديد',
              b: 'للتصاميم التى يكون الخطأ فيها مكلفًا: مراجعون يرون الوثيقة والملفات التى تسمّيها فقط، لا المحادثة التى وراءها',
            },
            {
              tone: 'brand',
              h: 'فحص الانحراف',
              b: 'قبل البناء على تصميم قائم: هل الوثيقة ما زالت تصف الكود؟ وثيقة واحدة فى المرة',
            },
          ]
        : [
            {
              tone: 'brand',
              h: 'Design before code',
              b: 'For anything architectural: a platform service, a new module, a schema change, a new permission. The document is reviewed first, then the code',
            },
            {
              tone: 'brand',
              h: 'Small PRs',
              b: 'One slice or one concern; anything past about 500 changed lines is split',
            },
            {
              tone: 'brand',
              h: 'Docs travel with code',
              b: 'A PR that changes behaviour updates its document in the same PR — not in a later one that never comes',
            },
            {
              tone: 'brand',
              h: 'Fresh-context design review',
              b: 'For designs where a mistake is expensive: reviewers who see only the document and the files it names, never the conversation behind it',
            },
            {
              tone: 'brand',
              h: 'Drift check',
              b: 'Before building on an existing design: does the page still describe the code? One document at a time',
            },
          ],
      { y: d.top(o) + 2.45, h: 0.56, gap: 0.07 },
    );
  }

  // ── 4. Review and Done ───────────────────────────────────────────────────
  {
    const o = ar
      ? { kicker: '4 · المراجعة', title: 'ما يُفحص، ومتى يُقال «انتهى»' }
      : { kicker: '4 · REVIEW', title: 'What is checked, and when it is Done' };
    const s = d.frame(o);
    d.cards(
      s,
      ar
        ? [
            {
              h: 'موافقة واحدة، واثنتان للحسّاس',
              b: 'اثنتان لـ platform/auth وplatform/rbac وplatform/files وتغييرات المخطّط وتغييرات الـ CI والنشر. CODEOWNERS يفرض ذلك، فلا يعتمد على أن يتذكّره أحد.',
            },
            {
              h: 'قائمة فحص فى القالب',
              b: 'قواعد الطبقات، ولا استيراد بين المديولات، والصلاحية مُعلَنة وauthorize موجود، وتحقّق Zod عند كل حدّ جديد، والتعديلات مُدقَّقة، واختبارات للقواعد وللنقاط، وترجمة عربية وإنجليزية وتخطيط يحتمل الاتجاهين.',
            },
            {
              h: 'والمراجعة تنقد الكود',
              b: 'لا الكاتب. وطلب التغيير يأتى بسبب أو بإشارة إلى وثيقة معيار، لا بذوق شخصى.',
            },
          ]
        : [
            {
              h: 'One approval, two for the sensitive',
              b: 'Two for platform/auth, platform/rbac, platform/files, migrations, and CI or deploy changes. CODEOWNERS enforces it, so it does not depend on anybody remembering.',
            },
            {
              h: 'A checklist in the template',
              b: 'Layer rules; no cross-module imports; permission declared and authorize present; Zod validation at every new boundary; mutations audited; unit tests for rules and integration for endpoints; Arabic and English, and a layout that survives both directions.',
            },
            {
              h: 'Reviews critique the code',
              b: 'Not the author. A requested change comes with a reason or a reference to a standards document, never with a personal preference.',
            },
          ],
      { y: d.top(o), cols: 3, h: 2.5 },
    );
    d.band(
      s,
      ar
        ? 'التغيير «انتهى» عندما يكون: الـ CI أخضر، ومُراجَعًا، والوثائق محدَّثة، ومنشورًا على التجريبى ومُتحقَّقًا منه هناك، وبلا تحذير جديد ولا قاعدة أُسكتت.'
        : 'A change is Done when CI is green, it is reviewed, the docs are updated, it is deployed to staging and verified there, and there is no new warning and no silenced rule.',
      { y: d.top(o) + 2.75, h: 1.0 },
    );
    d.lines(
      s,
      ar
        ? [
            {
              tone: 'ok',
              h: 'والمخطّط يتغيّر على ثلاث خطوات',
              b: 'توسيع ثم ترحيل ثم تقليص؛ فالعودة للخلف لا تحتاج عودة فى قاعدة البيانات أبدًا',
            },
          ]
        : [
            {
              tone: 'ok',
              h: 'And a schema changes in three steps',
              b: 'Expand, then migrate, then contract — so a rollback never needs a database rollback',
            },
          ],
      { y: d.top(o) + 3.95, h: 0.62 },
    );
  }

  // ── 5. CI ────────────────────────────────────────────────────────────────
  {
    const o = ar
      ? { kicker: '5 · الخط الآلى', title: 'خمس وظائف، وواحدة تجمعها' }
      : { kicker: '5 · PIPELINE', title: 'Five jobs, and one that gathers them' };
    const s = d.frame(o);
    d.table(s, {
      y: d.top(o),
      head: ar ? ['الوظيفة', 'ما تُشغّله'] : ['Job', 'What it runs'],
      rows: ar
        ? [
            [
              'البوابات الثابتة والبناء',
              'مسح الأسرار قبل التثبيت، ثم الـ lint بقواعد الحدود، وفحص الأنواع، ومصفوفة الصلاحيات، وأعلام الميزات المنتهية، وسجل الصفحات، وقوالب الأتمتة، والعربية الفصحى، والبناء، وتدقيق الاعتماديات',
            ],
            [
              'اختبارات العقود والويب',
              `حزمة العقود، و${n(S.figures.webPages)} صفحة ويب باختباراتها`,
            ],
            [
              'اختبارات الـ api الوحدوية',
              `${n(S.figures.specFiles)} ملف اختبار، على قاعدة بيانات فى الذاكرة`,
            ],
            ['اختبارات الـ api التكاملية', 'على أربع شرائح متوازية، كل شريحة بمجموعة نسخ حقيقية'],
            [
              'ci',
              'الوظيفة الوحيدة التى تحتاج قاعدة الفرع أن تسمّيها؛ تمرّ فقط عندما تمرّ كل وظيفة قبلها',
            ],
          ]
        : [
            [
              'Static gates and build',
              'A secret scan before install, then lint with the boundary rules, typecheck, the permission matrix, expired feature flags, the page registry, automation templates, formal Arabic, the build, and the dependency audit',
            ],
            [
              'Contracts and web tests',
              `The contracts package, and ${n(S.figures.webPages)} web pages with their tests`,
            ],
            [
              'API unit tests',
              `${n(S.figures.specFiles)} test files, against an in-memory database`,
            ],
            ['API integration tests', 'Across four parallel shards, each with a real replica set'],
            [
              'ci',
              'The one job a branch rule needs to name. It passes only when every job before it does',
            ],
          ],
      widths: [3.1, 8.7],
      fontSize: 11,
    });
    d.band(
      s,
      ar
        ? 'البوابة التى يمكن تخطّيها ليست بوابة؛ ولهذا كل ما سبق إلزامى على الفرع، ومسح الأسرار يسبق التثبيت نفسه.'
        : 'A gate that can be skipped is not a gate. So all of the above is required on the branch, and the secret scan runs before install itself.',
      { y: d.top(o) + 3.95, h: 0.9 },
    );
  }

  // ── 6. Backend stack ─────────────────────────────────────────────────────
  {
    const o = ar
      ? {
          kicker: '6 · التقنيات',
          title: 'الخادم',
          note: 'النطاقات كما هى مُعلَنة فى package.json، لا كما تُذكَر',
        }
      : {
          kicker: '6 · TECHNOLOGY',
          title: 'The backend',
          note: 'Ranges as declared in package.json, not as remembered',
        };
    const s = d.frame(o);
    d.cards(
      s,
      ar
        ? [
            {
              h: 'التشغيل',
              b: 'Node 22، وTypeScript 5.7 بالوضع الصارم. مستودع واحد بمساحات عمل npm.',
            },
            {
              h: 'الـ API',
              b: 'Express 4.21، وHelmet 8، وcompression، وcors، وexpress-mongo-sanitize.',
            },
            { h: 'البيانات', b: 'Mongoose 8.24 على MongoDB بمجموعة نسخ؛ المعاملات تحتاجها.' },
            {
              h: 'الذاكرة والطوابير',
              b: 'Redis عبر ioredis 5، وBullMQ 5 للعامل والمهام المجدولة.',
            },
            {
              h: 'الزمن الحقيقى',
              b: 'Socket.IO 4.8، وغرف لكل موضوع وفرع فلا تعبر إشارة حدود صلاحية.',
            },
            { h: 'العقود', b: 'Zod 3.25 حزمة مشتركة؛ الخادم والواجهة يقرآن التعريف نفسه.' },
            {
              h: 'الهوية',
              b: 'argon2 للتجزئة، وjsonwebtoken، وotplib لـ TOTP، وSimpleWebAuthn 13 لمفاتيح المرور.',
            },
            {
              h: 'السجلات',
              b: 'Pino 9 بمسارات حجب للبيانات الشخصية، وpino-http، وSentry عند ضبطه.',
            },
            {
              h: 'المخرجات',
              b: 'puppeteer-core لملفات PDF، وExcelJS، وJSZip، وarchiver، وqrcode.',
            },
            { h: 'الملفات', b: 'AWS S3 بروابط موقَّعة، وAzure Blob، وmulter للرفع.' },
            { h: 'الإشعارات', b: 'nodemailer للبريد، وweb-push لإشعارات المتصفح.' },
            { h: 'النشر', b: 'Railway ببانى RAILPACK، وبناء الفهارس قبل كل نشر، وفحص جاهزية.' },
          ]
        : [
            {
              h: 'Runtime',
              b: 'Node 22 and TypeScript 5.7 in strict mode. One npm-workspaces monorepo.',
            },
            { h: 'API', b: 'Express 4.21, Helmet 8, compression, cors, express-mongo-sanitize.' },
            {
              h: 'Data',
              b: 'Mongoose 8.24 on MongoDB with a replica set — transactions need one.',
            },
            {
              h: 'Cache and queues',
              b: 'Redis through ioredis 5, and BullMQ 5 for the worker and scheduled jobs.',
            },
            {
              h: 'Realtime',
              b: 'Socket.IO 4.8, with a room per topic and branch so no signal crosses a permission boundary.',
            },
            {
              h: 'Contracts',
              b: 'Zod 3.25 in a shared package; the API and the web app read the same definition.',
            },
            {
              h: 'Identity',
              b: 'argon2 for hashing, jsonwebtoken, otplib for TOTP, SimpleWebAuthn 13 for passkeys.',
            },
            {
              h: 'Logging',
              b: 'Pino 9 with redaction paths for personal data, pino-http, and Sentry when configured.',
            },
            {
              h: 'Documents',
              b: 'puppeteer-core for PDFs, plus ExcelJS, JSZip, archiver and qrcode.',
            },
            { h: 'Files', b: 'AWS S3 with signed URLs, Azure Blob, and multer for uploads.' },
            {
              h: 'Notifications',
              b: 'nodemailer for email and web-push for browser notifications.',
            },
            {
              h: 'Deployment',
              b: 'Railway with the RAILPACK builder, indexes built before every deploy, and a readiness probe.',
            },
          ],
      { y: d.top(o), cols: 4, h: 1.55, gap: 0.21, body: 10.5 },
    );
  }

  // ── 7. Frontend + testing ────────────────────────────────────────────────
  {
    const o = ar
      ? { kicker: '7 · التقنيات', title: 'الواجهة، والاختبار، والأدوات' }
      : { kicker: '7 · TECHNOLOGY', title: 'The frontend, the tests, the tooling' };
    const s = d.frame(o);
    d.cards(
      s,
      ar
        ? [
            {
              h: 'الواجهة',
              b: 'React 18.3 وVite 7، وTailwind 3 بمقياس ألوان يُقرأ وقت التشغيل لا وقت البناء.',
            },
            { h: 'حالة الخادم', b: 'TanStack Query 5؛ وRedux Toolkit 2 لحالة الواجهة وحدها.' },
            { h: 'المسارات', b: 'React Router 7، وكل صفحة تُحمَّل تأجيليًا لكل مديول.' },
            {
              h: 'العرض',
              b: 'Recharts للرسوم، وLeaflet للخرائط، وTipTap للمحرِّر، وpdf.js للمعاينة.',
            },
            {
              h: 'الاتجاهان',
              b: 'عربى وإنجليزى، وتخطيط بأدوات منطقية (بداية/نهاية) لا يمين/يسار.',
            },
            { h: 'الخطوط', b: 'Cairo للعربية، وJetBrains Mono وAzeret Mono للأرقام والأكواد.' },
            {
              h: 'الاختبار',
              b: `Vitest 3 و Supertest، وقاعدة بيانات فى الذاكرة؛ ${n(S.figures.specFiles)} ملف اختبار.`,
            },
            { h: 'البناء', b: 'tsup للخادم، وVite للواجهة، وtsx لأدوات التشغيل.' },
            {
              h: 'الجودة',
              b: 'ESLint 9 مع eslint-plugin-boundaries، وPrettier 3، وفحص أنواع صارم.',
            },
            { h: 'العدّ', b: 'npm run stats يحسب كل رقم مع تعريفه، فلا يختلف عرضٌ عن المستودع.' },
          ]
        : [
            {
              h: 'UI',
              b: 'React 18.3 and Vite 7, with Tailwind 3 on a colour scale read at runtime rather than frozen at build.',
            },
            { h: 'Server state', b: 'TanStack Query 5; Redux Toolkit 2 for UI state alone.' },
            { h: 'Routing', b: 'React Router 7, with every page lazily loaded per module.' },
            {
              h: 'Presentation',
              b: 'Recharts for charts, Leaflet for maps, TipTap for the editor, pdf.js for previews.',
            },
            {
              h: 'Both directions',
              b: 'Arabic and English, laid out with logical utilities (start/end) rather than left/right.',
            },
            {
              h: 'Type',
              b: 'Cairo for Arabic; JetBrains Mono and Azeret Mono for figures and codes.',
            },
            {
              h: 'Testing',
              b: `Vitest 3 and Supertest against an in-memory database; ${n(S.figures.specFiles)} test files.`,
            },
            {
              h: 'Build',
              b: 'tsup for the backend, Vite for the frontend, tsx for the operator tools.',
            },
            {
              h: 'Quality',
              b: 'ESLint 9 with eslint-plugin-boundaries, Prettier 3, and strict typechecking.',
            },
            {
              h: 'Counting',
              b: 'npm run stats computes every figure with its definition, so a deck cannot disagree with the repository.',
            },
          ],
      { y: d.top(o), cols: 4, h: 1.72, gap: 0.22, body: 10.5 },
    );
  }

  // ── 8. Numbers ───────────────────────────────────────────────────────────
  {
    const o = ar
      ? { kicker: '8 · الأرقام', title: 'حجم النظام، محسوبًا', note: `من المستودع عند ${S.commit}` }
      : {
          kicker: '8 · NUMBERS',
          title: 'The size of it, counted',
          note: `From the repository at ${S.commit}`,
        };
    const s = d.frame(o);
    d.stats(
      s,
      ar
        ? [
            { v: n(S.figures.linesOfApplicationCode), k: 'سطر كود تطبيقى' },
            { v: n(S.figures.linesOfTests), k: 'سطر اختبارات' },
            { v: n(S.figures.sourceFiles), k: 'ملف TypeScript' },
            { v: n(S.figures.specFiles), k: 'ملف اختبار' },
          ]
        : [
            { v: n(S.figures.linesOfApplicationCode), k: 'lines of application code' },
            { v: n(S.figures.linesOfTests), k: 'lines of tests' },
            { v: n(S.figures.sourceFiles), k: 'TypeScript files' },
            { v: n(S.figures.specFiles), k: 'test files' },
          ],
      { y: d.top(o), h: 1.45 },
    );
    d.stats(
      s,
      ar
        ? [
            { v: n(S.figures.businessModules), k: 'مديول أعمال' },
            { v: n(S.figures.collections), k: 'كوليكشن' },
            { v: n(S.figures.routeFiles), k: 'ملف مسارات' },
            { v: n(S.figures.webPages), k: 'صفحة ويب' },
            { v: n(S.figures.adrs), k: 'قرار معمارى' },
            { v: n(S.figures.documents), k: 'وثيقة' },
          ]
        : [
            { v: n(S.figures.businessModules), k: 'business modules' },
            { v: n(S.figures.collections), k: 'collections' },
            { v: n(S.figures.routeFiles), k: 'route files' },
            { v: n(S.figures.webPages), k: 'web pages' },
            { v: n(S.figures.adrs), k: 'architecture decisions' },
            { v: n(S.figures.documents), k: 'documents' },
          ],
      { y: d.top(o) + 1.7, h: 1.45 },
    );
    d.band(
      s,
      ar
        ? `أكثر من نصف أسطر الكود اختبارات: ${n(S.figures.linesOfTests)} سطر اختبار مقابل ${n(S.figures.linesOfApplicationCode)} سطر تطبيق؛ وهذه هى النسبة التى تجعل التغيير فى نظام بهذا الحجم ممكنًا.`
        : `More than a third of the lines are tests: ${n(S.figures.linesOfTests)} lines of tests against ${n(S.figures.linesOfApplicationCode)} of application code — and that ratio is what makes changing a system this size possible.`,
      { y: d.top(o) + 3.55, h: 0.9 },
    );
  }

  // ── Close ────────────────────────────────────────────────────────────────
  d.section(
    ar
      ? {
          number: 'الخلاصة',
          title: 'الأتمتة بدل العُرف',
          blurb:
            'كل قاعدة تهمّ صارت بوابةً فى الـ CI: الطبقات، والصلاحيات، والأسرار، والعربية الفصحى، وحتى العدّ. القاعدة التى تُترك للمراجعة تعيش إلى أول موعد ضاغط؛ والتى تُسقط الـ CI تعيش.',
        }
      : {
          number: 'IN CLOSING',
          title: 'Automation over convention',
          blurb:
            'Every rule that matters is a gate in CI: the layers, the permissions, the secrets, the Arabic, and now even the counting. A rule left to review lasts until the first tight deadline; a rule that fails CI lasts.',
        },
  );
};
