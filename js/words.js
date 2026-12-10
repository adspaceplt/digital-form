/*
 * The words every page shares.
 *
 * Each page used to carry its own dictionary, so "Link not recognised" was
 * written three times (a dictionary in creators.js, another in portal.js,
 * inline strings in review.js) and the status vocabulary four. Changing one
 * phrase meant finding every page that said it, and "one status vocabulary on
 * the console and the client page" held only as long as somebody remembered
 * it. Here it holds because there is one copy.
 *
 * What belongs here: anything a reader could meet on more than one page. The
 * covers, the status words, and the handful of actions every screen carries.
 * What does not: a phrase that exists on one screen only. A page keeps its own
 * dictionary for those and merges this underneath, so the shared line is the
 * default and a page can still say something particular where it must.
 *
 * A status word carries a colour, and the colour is not a language, so tones
 * live once in TONE rather than twice in en and zh. That is what makes the
 * console and the client page agree on both halves of a state.
 */
(function () {
  var AGENCY = window.ADspaceAgency || {};
  var W = {};

  W.en = {
    // Covers: what a page says when it has nothing to show.
    notFound: 'Link not recognised',
    notFoundText: 'Please contact your ' + AGENCY.trading_name + ' account manager.',
    contactAdspace: 'Please contact ' + AGENCY.trading_name + '.',
    failTextAdspace: 'Please refresh the page, or contact ' + AGENCY.trading_name + '.',
    passTitle: 'Access code',
    passText: 'Enter the access code provided.',
    passWrong: 'Incorrect access code. Please try again.',
    // A link locked after wrong access codes from this connection. A wait
    // keeps its figure and its unit on one line (a no-break space).
    lockedTitle: 'Link temporarily locked',
    lockedText: 'Several incorrect access codes were entered. Please try again in {wait}.',
    // A connection held after opening links that match nothing (KEY TRIES).
    keyLockedText: 'Too many invalid links were opened from this network. Please try again in {wait}.',
    waitMinutes: '{n}\u00a0minutes',
    waitMinute: '1\u00a0minute',
    waitHours: '{n}\u00a0hours',
    waitHour: '1\u00a0hour',
    noAccess: 'Access denied',
    noAccessText: 'Please contact your ' + AGENCY.trading_name + ' account manager.',
    failTitle: 'Unable to load',
    /* A Turnstile check that did not complete: /quote/, /sign/ and the
       console's passkey sign-in say it alike (tone sweep 10). */
    captcha: 'The security check did not complete. Refresh the page and try again.',
    failText: 'Please refresh the page, or contact your ' + AGENCY.trading_name + ' account manager.',
    // A client's act the database did not take, said without its words.
    notSent: 'Not sent. Please try again, or contact your ' + AGENCY.trading_name + ' account manager.',
    /* A supplier holds no account manager (2026-10-27, SPF-6). */
    notSentAdspace: 'Not sent. Please try again, or contact ' + AGENCY.trading_name + '.',
    notSaved: 'Not saved. Please try again.',
    /* A message copied for WhatsApp that did not reach the clipboard. */
    notCopied: 'Not copied. Please try again.',
    /* A details form's lines, the client's and the supplier's alike
       (2026-11-20, the client pages' tone sweep). */
    linkExpired: 'Link expired', formEnds: 'This form is open until {d}.', formReceived: 'Details received',
    formSubmitted: 'This form has already been submitted.', tickToContinue: 'Tick the box to continue.',
    badMobile: 'Enter a Malaysia or Singapore mobile number, for example 012-345 6789.',
    badPhone: 'Enter a Malaysia or Singapore number, for example 07-123 4567.',
    badWhatsapp: 'Enter a Malaysia or Singapore WhatsApp number.',
    codesMany: 'Too many codes have been requested. Please try again in an hour.',
    brnBad: 'Enter the 12-digit Business Registration Number (BRN).',
    uenBad: 'Enter the 12-digit Business Registration Number (BRN) or the 9- or 10-character Unique Entity Number (UEN).',
    /* A form in steps, the quotation's and the details forms' alike
       (2026-11-25, js/icons.js stepTrack). */
    stepOf: 'Step {n} of {m}', stepStart: 'Start', stepBack: 'Back', stepNext: 'Continue', stepExpect: 'What to expect',
    yourDetails: 'Your details', stepEdit: 'Edit', stepReview: 'Review and submit',
    /* The received page's track (js/icons.js received, 2026-11-25). */
    rcvNow: 'In progress', rcvByAdspace: 'Review by ' + AGENCY.trading_name, rcvByManager: 'Review by your account manager',
    accountManager: 'Your account manager', representative: 'Your representative', detailsSent: 'Details submitted',
    // A wait past the expected, and a read the connection lost (2026-11-10).
    stillLoading: 'Still loading…',
    offline: 'The connection was lost or is too slow. Please try again.',
    tooLong: 'Not sent. A name may contain up to 80 characters, a note up to 2,000 and a caption up to 5,000.',
    // A file sign-upload does not take (2026-10-17).
    uploadType: 'This file type is not supported. Please upload a video, an image or a PDF.',
    uploadSize: '{file} is over the {n} MB limit. Please choose a smaller file.',
    uploadTooLarge: 'A file is over the {n} MB limit. Please choose a smaller file.',
    // The name decisions are recorded under (js/decide.js, 2026-10-08).
    decideAs: 'Deciding as',
    back: 'Back',
    decideChange: 'Change',
    decideForget: 'Forget',
    decideSave: 'Save',
    decideCancel: 'Cancel',
    decideName: 'Your name',
    // A cover's sign-in reference, as Devices shows it (2026-11-20).
    coverRef: 'Reference',
    maintTitle: 'Upgrade in progress',
    maintText: 'The portal will be available again shortly.',
    maintBack: 'The portal will be available again by\n{when}.',
    pausedTitle: 'Temporarily unavailable',
    pausedText: 'Please check again later.',
    pausedChat: 'Chat on WhatsApp',
    // Chat on WhatsApp where a page offers the agency's chat (2026-11-22, /careers/).
    chatWhatsApp: 'Chat on WhatsApp',
    closed: 'Selection closed',
    closedText: 'Please contact your ' + AGENCY.trading_name + ' account manager for any changes.',
    nothing: 'No content pending review',
    nothingText: 'The next content set will appear here when it is ready for review.',
    noScripts: 'No video scripts',
    noScriptsText: 'The next video script will appear here when it is published.',
    loading: 'Loading…',

    // One status vocabulary, wherever a state is shown.
    step: {
      option: 'Offered', shortlisted: 'Shortlisted', backup: 'Backup',
      confirmed: 'Confirmed', pending_visit: 'Pending visit',
      pending_delivery: 'Pending delivery', pending_draft: 'Pending draft',
      submitted: 'Submitted', reviewing: 'Reviewing',
      changes: 'Changes requested', scheduled: 'Scheduled',
      posted: 'Posted', completed: 'Completed', withdrawn: 'Withdrawn'
    },
    svState: { enquired: 'Enquired', quoted: 'To quote', confirmed: 'Confirmed' },
    stage: {
      lead: 'Lead', contacted: 'Contacted', proposal: 'Proposal sent',
      active: 'Active', paused: 'Paused', past: 'Past'
    },
    /* A report's name and its short name, said once (audit 1, release 8). */
    reportKind: { social: 'Social Media Accounts Report', ads: 'Social Media Advertising Report' },
    reportShort: { social: 'Accounts Report', ads: 'Advertising Report' },
    rqState: {
      requested: 'Requested', reviewing: 'Reviewing', approved: 'Approved',
      declined: 'Declined', applied: 'Applied', withdrawn: 'Withdrawn'
    },
    rqKind: { upgrade: 'Upgrade', downgrade: 'Downgrade', cancel: 'Cancel', details: 'Change of details' },
    campState: { draft: 'Draft', open: 'Open for selection', production: 'In production', completed: 'Completed' },
    /* A campaign's brief, titled alike on the selection page and the creator's own. */
    briefHead: 'Brief',
    /* Where a campaign stands: the selection page and the client portal. */
    ofPosted: function (a, b) { return a + ' of ' + b + ' posted'; },
    nextShoot: function (d) { return 'Next shoot on ' + d; },
    /* A booking's six steps, named under each mark on the client's page and
       the creator's own (2026-10-08); a seeding campaign delivers in place
       of the shoot. */
    journey: ['Booked', 'Shoot visit', 'Draft due', 'Client review', 'Post date', 'Results'], journeyDelivery: 'Delivery',
    /* What a campaign is called on screen when its name would render as
       nothing. The record is never renamed behind anybody's back. */
    untitled: 'Untitled campaign',

    // The actions that appear on more than one screen.
    act: {
      save: 'Save', cancel: 'Cancel', back: 'Back', undo: 'Undo',
      signOut: 'Sign out', open: 'Open', download: 'Download', more: 'More actions'
    }
,

    /* Notifications on this device (js/push.js), on both client-facing pages
       that offer them. `client` and `creator` say what each page's device
       will hear about. */
    // What a save refuses (js/form.js §10): the field's own name, then
    // what to enter. One reading for every form, console and client page.
    checkEnter: 'Enter the {x}.',
    checkChoose: 'Choose the {x}.',
    checkChooseDate: 'Choose a date for {x}.',
    checkTick: 'Tick {x} to continue.',
    checkNumber: 'Enter a number.',
    checkWhole: 'Enter a whole number.',
    checkRange: 'Enter a number from {a} to {b}.',
    checkWholeRange: 'Enter a whole number from {a} to {b}.',
    checkAmount: 'Enter an amount above 0.',
    checkFrom: 'Enter a number from {x}.',
    checkUpTo: 'Enter a number up to {x}.',
    checkEmail: 'Enter a valid email address.',
    checkPhone: 'Enter a valid phone number.',
    checkUrl: 'Enter a web address.',
    checkDmy: 'Enter the date as DD/MM/YYYY.',
    checkDateFrom: 'Choose a date from {x}.',
    checkDateUpTo: 'Choose a date up to {x}.',
    push: {
      label: 'Notifications', onWord: 'on', on: 'Turn on', off: 'Turn off',
      isOn: 'Notifications are on for this device.',
      client: 'Receive a notification when a draft is ready for review or a post is live.',
      creator: 'Receive a notification when a booking is confirmed, changes are requested or a draft is approved.',
      install: 'On iPhone, add this page to the Home Screen, then turn notifications on from there.',
      blocked: 'Notifications are blocked for this site. Please allow them in the browser settings.',
      failed: 'Notifications could not be turned on. Please try again.',
      close: 'Close'
    }
  };

  W.zh = {
    notFound: '链接无效',
    notFoundText: '请联系您的 ' + AGENCY.trading_name + ' 客户经理。',
    contactAdspace: '请联系 ' + AGENCY.trading_name + '。',
    failTextAdspace: '请刷新页面，或联系 ' + AGENCY.trading_name + '。',
    passTitle: '访问码',
    passText: '请输入访问码。',
    passWrong: '访问码不正确，请重新输入。',
    lockedTitle: '链接已暂时锁定',
    lockedText: '访问码多次输入错误。请于{wait}后重试。',
    keyLockedText: '此网络打开的无效链接过多。请于{wait}后重试。',
    /* No space between a figure and its Chinese unit (2026-10-20, VER-1). */
    waitMinutes: '{n}分钟',
    waitMinute: '1分钟',
    waitHours: '{n}小时',
    waitHour: '1小时',
    noAccess: '无访问权限',
    noAccessText: '请联系您的 ' + AGENCY.trading_name + ' 客户经理。',
    failTitle: '无法加载',
    captcha: '安全验证未完成，请刷新页面后重试。',
    failText: '请刷新页面，或联系您的 ' + AGENCY.trading_name + ' 客户经理。',
    notSent: '未能提交，请重试或联系您的 ' + AGENCY.trading_name + ' 客户经理。',
    notSentAdspace: '未能提交，请重试或联系 ' + AGENCY.trading_name + '。',
    notSaved: '未能保存，请重试。',
    notCopied: '未能复制，请重试。',
    linkExpired: '链接已过期', formEnds: '此表格开放至{d}。', formReceived: '资料已收到',
    formSubmitted: '此表格已提交。', tickToContinue: '请勾选后继续。',
    stepOf: '第{n}步，共{m}步', stepStart: '开始', stepBack: '返回', stepNext: '继续', stepExpect: '流程说明',
    yourDetails: '您的资料', stepEdit: '编辑', stepReview: '检查并提交',
    rcvNow: '进行中', rcvByAdspace: AGENCY.trading_name + ' 审核', rcvByManager: '客户经理审核', accountManager: '您的客户经理', representative: '您的专属顾问', detailsSent: '资料已提交',
    badMobile: '请输入马来西亚或新加坡的手机号码，例如 012-345 6789。',
    badPhone: '请输入马来西亚或新加坡的电话号码，例如 07-123 4567。',
    badWhatsapp: '请输入马来西亚或新加坡的 WhatsApp 号码。',
    codesMany: '请求验证码次数过多，请一小时后再试。',
    brnBad: '请输入12位商业注册号码（BRN）。',
    uenBad: '请输入12位商业注册号码（BRN）或9或10位唯一实体编号（UEN）。',
    stillLoading: '仍在加载…',
    offline: '网络连接中断或过慢，请重试。',
    tooLong: '未能提交。名字最多80个字符，备注最多2,000个字符，文案最多5,000个字符。',
    uploadType: '此类文件无法上传，请使用视频、图片或 PDF。',
    uploadSize: '{file}超过{n}MB的上限，请选择较小的文件。',
    uploadTooLarge: '有文件超过{n}MB的上限，请选择较小的文件。',
    decideAs: '当前审批人',
    back: '返回',
    decideChange: '更改',
    decideForget: '清除',
    decideSave: '保存',
    decideCancel: '取消',
    decideName: '您的姓名',
    coverRef: '参考编号',
    maintTitle: '系统升级中',
    maintText: '系统将稍后恢复使用。',
    maintBack: '系统将于以下时间前恢复使用：\n{when}',
    pausedTitle: '暂时无法使用',
    pausedText: '请稍后再查看。',
    chatWhatsApp: 'WhatsApp 咨询',
    pausedChat: 'WhatsApp 咨询',
    closed: '选择已结束',
    closedText: '如需调整，请联系您的 ' + AGENCY.trading_name + ' 客户经理。',
    nothing: '暂无待审阅内容',
    nothingText: '下一批内容准备好后会显示在这里。',
    noScripts: '暂无视频脚本',
    noScriptsText: '下一个视频脚本发布后会显示在这里。',
    loading: '加载中…',

    step: {
      option: '候选', shortlisted: '已入围', backup: '备选',
      confirmed: '已确认', pending_visit: '待拍摄',
      pending_delivery: '待寄送', pending_draft: '待初稿',
      submitted: '已提交', reviewing: '审阅中',
      changes: '需修改', scheduled: '已排期',
      posted: '已发布', completed: '已完成', withdrawn: '已退出'
    },
    svState: { enquired: '已询价', quoted: '待报价', confirmed: '已确认' },
    stage: {
      lead: '潜在客户', contacted: '已联系', proposal: '已发提案',
      active: '合作中', paused: '已暂停', past: '已结束'
    },
    reportKind: { social: '社交媒体账号报告', ads: '社交媒体广告报告' },
    reportShort: { social: '账号报告', ads: '广告报告' },
    rqState: {
      requested: '已提交', reviewing: '审核中', approved: '已批准',
      declined: '未批准', applied: '已生效', withdrawn: '已撤回'
    },
    rqKind: { upgrade: '升级', downgrade: '降级', cancel: '取消', details: '资料变更' },
    campState: { draft: '草稿', open: '待客户选择', production: '制作中', completed: '已完成' },
    briefHead: '合作简介',
    ofPosted: function (a, b) { return '已发布' + a + '位，共' + b + '位'; },
    nextShoot: function (d) { return '下次拍摄：' + d; },
    journey: ['已预约', '拍摄日', '初稿截止', '客户审核', '发布日期', '数据'], journeyDelivery: '寄送日',
    untitled: '未命名项目',

    act: {
      save: '保存', cancel: '取消', back: '返回', undo: '撤销',
      signOut: '退出登录', open: '打开', download: '下载', more: '更多操作'
    }
,

    checkEnter: '请填写{x}。',
    checkChoose: '请选择{x}。',
    checkChooseDate: '请选择{x}的日期。',
    checkTick: '请勾选{x}以继续。',
    checkNumber: '请输入数字。',
    checkWhole: '请输入整数。',
    checkRange: '请输入{a}至{b}之间的数字。',
    checkWholeRange: '请输入{a}至{b}之间的整数。',
    checkAmount: '请输入大于0的金额。',
    checkFrom: '请输入不小于{x}的数字。',
    checkUpTo: '请输入不大于{x}的数字。',
    checkEmail: '请输入有效的电邮地址。',
    checkPhone: '请输入有效的电话号码。',
    checkUrl: '请输入有效的网址。',
    checkDmy: '请按 日/月/年 格式输入日期。',
    checkDateFrom: '请选择不早于{x}的日期。',
    checkDateUpTo: '请选择不晚于{x}的日期。',
    push: {
      label: '通知', onWord: '已开启', on: '开启', off: '关闭',
      isOn: '此设备已开启通知。',
      client: '初稿待审阅或帖子发布时，在此设备上接收通知。',
      creator: '合作确认、需要修改或初稿通过时，在此设备上接收通知。',
      install: '在 iPhone 上，请先将此页面添加到主屏幕，再从主屏幕开启通知。',
      blocked: '此网站的通知已被浏览器阻止，请在浏览器设置中允许通知。',
      failed: '未能开启通知，请重试。',
      close: '关闭'
    }
  };

  /* A bank as people read it: the stored list keeps Touch N Go Digital (the
     database checks it), said as the company writes it (2026-11-13, the
     tone review). */
  W.bank = function (v) { return String(v == null ? '' : v).replace(/Touch N Go Digital/g, 'Touch \u2019n Go Digital'); };
  /* The colour half of a state. One map, no language: a word and its tone
     travel together, so the console and the client page cannot show the same
     state in two colours. A status is a dot and its word (2026-10-07):
     `is-ok` done or live, `is-warn` waiting on somebody or still running,
     `is-danger` needs acting on now, `is-off` not started, paused or closed.
     Every state here is one of the four: a bare tone is a fact, not a state. */
  W.TONE = {
    option: 'is-off', shortlisted: 'is-warn', backup: 'is-off',
    confirmed: 'is-ok', pending_visit: 'is-warn', pending_delivery: 'is-warn',
    pending_draft: 'is-warn', submitted: 'is-warn', reviewing: 'is-warn', changes: 'is-warn',
    scheduled: 'is-ok', posted: 'is-ok', completed: 'is-ok', withdrawn: 'is-off',
    enquired: 'is-off', quoted: 'is-warn',
    lead: 'is-off', contacted: 'is-off', proposal: 'is-warn', active: 'is-ok', paused: 'is-off', past: 'is-off',
    requested: 'is-warn', approved: 'is-ok', declined: 'is-off', applied: 'is-ok',
    draft: 'is-off', open: 'is-warn', production: 'is-warn'
  };
  W.tone = function (key) { return W.TONE[key] || ''; };

  /* How long a locked link has left, in a page's own words (`t`, one
     language's set): minutes under the hour, else whole hours; `text` a
     line of its own (`t.keyLockedText`) in place of the access code's. */
  W.lockedLine = function (t, minutes, text) {
    var m = Math.max(1, Math.ceil(Number(minutes) || 15));
    var h = Math.ceil(m / 60);
    var wait = m < 60 ? (m === 1 ? t.waitMinute : t.waitMinutes.replace('{n}', m))
      : (h === 1 ? t.waitHour : t.waitHours.replace('{n}', h));
    return (text || t.lockedText).replace('{wait}', wait);
  };

  /* A page's own words sit on top of these. One level deep is enough: every
     nested group here is a complete vocabulary, so a page that needed to
     change one word inside one would be breaking the rule the file exists to
     keep. */
  W.of = function (own) {
    var out = {};
    ['en', 'zh'].forEach(function (lang) {
      var merged = {};
      var base = W[lang], extra = (own && own[lang]) || {};
      Object.keys(base).forEach(function (k) { merged[k] = base[k]; });
      Object.keys(extra).forEach(function (k) { merged[k] = extra[k]; });
      out[lang] = merged;
    });
    return out;
  };

  /* A contact's name after its salutation, the salutation said once
     (2026-10-29): one the name already opens on gives way to the one set,
     never both (Mrs Ms Jane Roe); two-word titles whole, never Tan. As
     `contact_named` reads it in SQL. */
  var SAL_LEAD = /^(dato'? sri|datin sri|datuk sri|tan sri|puan sri|mrs|mr|ms|miss|mdm|madam|dr|prof|dato'?|datin|datuk|tun|tuan|puan|encik|cik)\.?\s+/i;
  W.person = function (sal, name) {
    var s = String(sal == null ? '' : sal).trim(), n = String(name == null ? '' : name).replace(/\s+/g, ' ').trim();
    if (!s) return n;
    return (s + ' ' + n.replace(SAL_LEAD, '')).trim();
  };

  /* The one escape of every client page (CP-9, 2026-10-22): `&`, `<`, `>`
     and both quotes, a missing value read as nothing. */
  W.esc = function (s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  };
  /* An address (an email, a web address) drawn as words, escaped: a line
     that must wrap it breaks after its @ or a dot, never inside a word
     (2026-11-27; the value's column is `overflow-wrap: break-word`). */
  W.addr = function (s) {
    return W.esc(s).replace(/([@.\/])(?=[^\s])/g, '$1<wbr>');
  };
  /* A note, escaped, one sentence a line (2026-11-25); never split after a short form (No., Dr.). */
  var SHORT = /(?:^|[\s(])(?:No|Dr|Mr|Mrs|Ms|Mdm|Prof|Sdn|Bhd|e\.g|i\.e)\.$/i;
  W.note = function (s) {
    var t = String(s == null ? '' : s), out = [], at = 0, m, re = /[.!?](?=\s+[A-Z0-9"(])|[。！？](?=\s*\S)/g;
    while ((m = re.exec(t))) if (m[0] !== '.' || !SHORT.test(t.slice(at, m.index + 1))) { out.push(t.slice(at, m.index + 1).trim()); at = m.index + 1; }
    out.push(t.slice(at).trim());
    return out.filter(Boolean).map(W.esc).join('<br>');
  };
  /* The one reading of a stored address drawn as a link: http or https
     alone, a bare address taking https, and nothing for a space, a quote,
     <, >, a backtick or a backslash the column's check refuses (audit M1,
     2026-10-17; one copy, 2026-10-26). */
  W.absUrl = function (u) {
    u = String(u || '').trim();
    if (!u) return '';
    if (/^[a-z][a-z0-9+.-]*:\/\//i.test(u)) { if (!/^https?:\/\//i.test(u)) return ''; }
    else u = 'https://' + u.replace(/^\/+/, '');
    return /^https?:\/\/[^\s"'<>`\\]+$/i.test(u) ? u : '';
  };
  /* A line of parts (a row's meta on a phone: client · 3 of 4 booked):
     each part kept whole, the dot leading every part after the first inside
     it, so a wrap falls before a dot and never leaves one at a line's end
     (2026-11-26). An item is its text, or { text, cls }. */
  W.parts = function (items) {
    return (items || []).filter(function (x) { return x && (typeof x !== 'object' || x.text); }).map(function (x, i) {
      var t = typeof x === 'object' ? x : { text: x };
      return '<span class="lpart' + (t.cls ? ' ' + t.cls : '') + '">' + (i ? '<span aria-hidden="true">\u00b7\u00a0</span>' : '') + W.esc(t.text) + '</span>';
    }).join(' ');
  };
  /* The one reading of an email address typed anywhere (2026-10-27, the
     user: "every email box"): a name, @, a host and a top-level domain of
     two letters or more, with no space, comma, quote, bracket or second @. */
  /* One cell of every export a spreadsheet opens (a CSV download, a copy
     for payroll): a tab or a line break read as a space, and a value that
     would start a formula (=, +, -, @ after any leading space) led by a
     quote, so it is read as words. */
  W.cell = function (v) {
    var s = String(v == null ? '' : v).replace(/[\t\r\n]+/g, ' ');
    return /^\s*[=+\-@]/.test(s) ? '\'' + s : s;
  };
  /* A row of a CSV file: each cell as above, quoted where it holds a comma
     or a quote. */
  W.csvRow = function (r) {
    return r.map(function (v) { var s = W.cell(v); return /[",]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }).join(',');
  };
  W.emailOk = function (v) {
    return /^[^\s@,;:<>"'()\[\]\\]+@[^\s@,;:<>"'()\[\]\\]+\.[a-z]{2,}$/i.test(String(v == null ? '' : v).trim());
  };
  /* A Malaysian NRIC reads 900101-01-1234; anything else as given. */
  W.nric = function (v) {
    var s = v == null ? '' : String(v), d = s.replace(/[\s-]+/g, '');
    return /^\d{12}$/.test(d) ? d.replace(/(\d{6})(\d\d)/, '$1-$2-') : s;
  };
  /* One BRN rule, `brn_check`'s twin: '', 'bad' or 'kind'. */
  W.brnDigits = function (v) { return String(v == null ? '' : v).replace(/[\s-]+/g, '').toUpperCase(); };
  W.brnCheck = function (v, market, kind) {
    var d = W.brnDigits(v), C = window.ADspaceClock, y = +d.slice(0, 4), c = d.slice(4, 6);
    if (market === 'SG' && /^(\d{8,9}[A-Z]|[TSR]\d\d[A-Z]{2}\d{4}[A-Z])$/.test(d)) return '';
    if (!/^\d{12}$/.test(d) || y < 1900 || y > (C ? +C.today().slice(0, 4) : new Date().getFullYear()) || !/^0[1-4]$/.test(c)) return 'bad';
    return kind && (kind === 'soleprop') !== (c === '03') ? 'kind' : '';
  };
  /* The console's standard lines (2026-11-04, the user: "every new build
     didnt follow your tone"): a line two screens say is written once here
     and read by each, never typed again (`tests/words.js` fails a script
     that types one). A new line said on a second screen joins it. A line
     only the console says lives in the console's own lines
     (admin/index.html, #consoleLines), so no client page downloads it. */
  W.line = {
    /* A quotation's add-on rates (QUOTATION ADD-ON RATES, 2026-11-25): the
       PDF and the quotation link say them alike; Build quote's ticks read
       the group words. */
    /* The advertising budget on a quotation (2026-11-27, the user): /quote/,
       the quotation link and the PDF say it alike; How ad spend works
       opens its explainer on /quote/ and the link. */
    adNotIncluded: 'The advertising budget is not included in this quotation.',
    adHow: 'How ad spend works',
    addonRates: 'Add-on Rates',
    addons: 'Add-ons',
    addonExtra: 'Additional content',
    /* The PDF's group head, in the title case a document's heads take. */
    addonExtraHead: 'Additional Content',
    addonLead: 'The following services may be requested in any month of the term, at the rates below. All rates are exclusive of ' + AGENCY.tax_label + '.',
    addonTerm: 'Add-ons are not included in the fees above. Each is confirmed in writing before it begins and invoiced in the month following its confirmation.',
    /* A quotation's whole-period totals (2026-11-27): the PDF, the
       quotation link and Build quote alike. */
    periodTotal: function (n, incl) { return 'Total for ' + n + ' months' + (incl ? ' incl. ' + AGENCY.tax_label : ''); },
    periodAll: function (incl) { return incl ? 'Total incl. ' + AGENCY.tax_label : 'Total'; },
    inclTax: ' incl. ' + AGENCY.tax_label,
    periodNote: function (n) { return n + ' months of the monthly fee, plus one-time fees. Advertising budget not included.'; },
    bukkuPart: function (r, l) {
      var n = function (k) { return k + (k === 1 ? ' entry is' : ' entries are'); };
      return (!l ? 'Earlier months are still to be read from Bukku.' : (r ? 'Read ' + n(r).replace(/ (is|are)$/, '') + ' from Bukku. ' : '') + n(l) + ' still to be read' + (r ? '' : ' from Bukku') + '.') + ' Please try again.';
    },
    checked: function (n, zh) { n = Math.floor(Number(n)); return zh ? '已核验' + n + '次' : n === 1 ? 'Checked once' : 'Checked ' + n + ' times'; },
    /* A sign-in's code step, the console's and the client portal's alike
       (the cover family, 2026-11-22). */
    codeSent: 'If {email} is registered, a sign-in code and link have been sent to it.',
    dateFloor: 'Choose a date from 14 Aug 2023.',
    /* A notice's or a page's window (Page availability, Upgrade,
       Announcements). */
    badWindow: 'Choose an end date later than the start date and the current time.',
    /* A function the database does not hold yet, and a Settings refusal
       (2026-11-10: each was typed on every Settings sheet). */
    notYet: 'This feature is not available yet. Please contact an admin.',
    /* The Next Batch page's line under its title (2026-11-13): the PDF
       and the report's Next batch step print it alike. */
    /* A PDF that could not be generated, and one whose Chinese could not be
       drawn (2026-11-20, tone sweep 3: each PDF worded them its own way). */
    pdfLib: 'The PDF could not be generated. Check the connection and refresh the page.',
    pdfFail: 'The PDF could not be generated. Please try again.',
    pdfCjk: 'The Chinese text could not be added to the PDF. Check the connection and try again.',
    nextBatchLead: 'Planned creatives for the next period, based on this period\'s results.',
    /* A letter's issue lines: js/letters.js reads them on the console and
       on the signing page alike (DOCUMENT TEMPLATE SIGNING, 2026-12-05). */
    docDate: 'Choose a date from 14 Aug 2023 to today.',
    issuedNoPdf: 'Issued. The PDF could not be generated. Download it from Documents.',
    reissuedNoPdf: 'Reissued. The PDF could not be generated. Download it from Documents.',
    serialShape: 'Enter a reference of 3 to 40 characters: letters, digits, slashes, dots, underscores or dashes.',
    issuerName: 'Your name is not set. Set it on the Team page, then issue the letter.',
  };
  /* A notice's glyph by its title, English or 中文 (the cover family,
     2026-11-22): js/maintenance.js draws it in the locks' disc wherever a
     cover's title is one of these and the page named none (`data-glyph`). */
  var GLYPH = { notFound: 'linkoff', passTitle: 'lock', lockedTitle: 'lock', noAccess: 'block', failTitle: 'alert',
    closed: 'archive', nothing: 'inbox', noScripts: 'film', linkExpired: 'clock', formReceived: 'done',
    maintTitle: 'tool', pausedTitle: 'pause' };
  W.glyphOf = function (title) {
    var t = String(title || '').trim();
    if (!t) return '';
    for (var k in GLYPH) if ((W.en[k] && W.en[k] === t) || (W.zh[k] && W.zh[k] === t)) return GLYPH[k];
    return '';
  };
  window.ADspaceWords = W;
})();
