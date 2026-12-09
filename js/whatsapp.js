/* WhatsApp (2026-10-09; a section of its own from 2026-10-10,
 * 2026-10-10-whatsapp-section.sql, `wa-send`, `wa-hook`): messages the portal
 * sends through the WhatsApp Business Platform, each with a template Meta
 * approved.
 *
 *   ADspaceWhatsApp.enter()          the section (`?s=whatsapp`): Messages,
 *                                    every message sent with Meta's delivery
 *                                    status; Templates at Full Access, each
 *                                    purpose's template and its switch, and
 *                                    the queue
 *   ADspaceWhatsApp.urlState()       the address while the section is open
 *   ADspaceWhatsApp.compose(o)       the one composer every record shares:
 *                                    o = { purpose: 'message' | 'report' |
 *                                    'feedback' | 'creator' | 'approval',
 *                                    clientId, reportId, creatorId, optionId,
 *                                    campaign, ref, what, link, opener,
 *                                    onSent(d) }
 *   ADspaceWhatsApp.may(purpose)     whether this colleague may send for it:
 *                                    the section and its part at Work, and
 *                                    the record's section at View
 *   ADspaceWhatsApp.on(purpose)      a promise of whether a purpose has a
 *                                    template on (read once a page)
 *   ADspaceWhatsApp.said(e)          a refusal in the team's words
 */
(function () {
  'use strict';
  var AGENCY = window.ADspaceAgency || {};
  var API = window.ADspaceAPI;
  var PEN = window.ADspaceIcons.glyph('pen');
  var FILE = window.ADspaceIcons.glyph('doc');
  var MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sept', 'Oct', 'Nov', 'Dec'];

  /* The purposes a template is set for, and what each message is. */
  var PURPOSE = {
    report: ['Report to client', 'A published report\'s PDF as the header document. Details: the greeting (salutation and name), the client or brand, the report and its period.'],
    feedback: ['Feedback request', 'Sent from the client\'s record. Details: the greeting (salutation and name), the client.'],
    reminder: ['Team reminders', 'Each reminder in a colleague\'s bell, to their mobile. Details: their first name, the title, the message.'],
    creator: ['Creator updates', 'A booking confirmed. Details: the creator\'s first name, the campaign. Its link button opens the creator\'s own page by their code.'],
    approval: ['Approval reminder', 'Sent from Waiting for you when a set or a draft has waited on the client. Details: the greeting (salutation and name), the client, what waits. Its link button (https://' + AGENCY.portal_domain + '/{{1}}) opens the page to approve it.'],
    quotation: ['Quotation to client', 'Sent from a quotation\'s ⋯ on the client\'s Services, its PDF as the header document. Details: the greeting (salutation and name), the client, the quotation\'s reference.'],
    offer: ['Letter of Offer to client', 'Sent from a Letter of Offer\'s ⋯ on the client\'s Documents, its PDF as the header document. Details: the greeting (salutation and name), the client, the letter\'s reference.'],
    representative: ['Representative to lead', 'Sent from a lead\'s ⋯ (Introduce representative), or chosen in New message, to a lead whose Sales by is set. Details: the greeting (salutation and name), the brand, the Sales by colleague\'s name. Its link button (https://' + AGENCY.link_domain + '/{{1}}) opens their namecard.'],
    creator_changed: ['Payment details changed', 'Sent by the portal when a creator\'s payment details are changed on the creator page, to the creator\'s previous WhatsApp number. Details: the creator\'s name, the date of the change.'],
    overdue: ['Overdue invoice reminder', 'Sent by the portal on the first working morning an invoice is past its date, to the billing contact, and by hand from Overdue invoices. Details: greeting, client, invoices, amount overdue, each checked in Bukku when sent.'],
    quote_ready: ['Quotation ready', 'Sent by the portal when a colleague sends a quotation from the Quotation portal (Send quotation), to the prospect\'s WhatsApp. Details: the greeting (salutation and name), the brand, the quotation\'s reference. Its link button (https://' + AGENCY.portal_domain + '/quote/?q={{1}}) opens the quotation.']
  };
  /* What the portal sends by itself, marked Automatic in Settings (QR,
     2026-12-09: "a small chip stating automatic"). */
  var AUTO = { reminder: 1, creator: 1, creator_changed: 1, overdue: 1 };
  /* A purpose whose message carries a record's PDF as its Document header. */
  var DOC = { report: 1, quotation: 1, offer: 1 };
  /* What each message in the list was. */
  /* A link button's variable is filled from the record alone: a creator's
     code, or the approval link (wa-send takes it from the database, never
     from the page; the third audit, item 2). Only a purpose the portal
     sends by itself with nothing to put there refuses one (the user,
     2026-10-10: not a list of the purposes allowed). */
  var NO_BUTTON = { reminder: 'The portal sends this message by itself and cannot fill a link button. Remove the link button from the template.',
    creator_changed: 'The portal sends this message by itself and cannot fill a link button. Remove the link button from the template.',
    overdue: 'An overdue reminder has no page to open. Remove the link button from the template.' };
  var KIND = { report: 'Report', feedback: 'Feedback request', creator: 'Booking', approval: 'Approval reminder', reminder: 'Reminder',
    overdue: 'Overdue reminder',
    quotation: 'Quotation', offer: 'Letter of Offer', quote_ready: 'Quotation ready', representative: 'Representative introduction',
    creator_changed: 'Payment details changed', message: 'Message',
    /* Copied to send by hand (EVERY SEND IN MESSAGES, 2026-12-01). */
    details: 'Details request', details_form: 'Details form', meeting: 'Meeting details', suggested: 'Suggested message' };
  var CATEGORY = { utility: 'Utility', marketing: 'Marketing', authentication: 'Authentication', service: 'Service' };
  var STATUS = [['queued', 'Queued', 'is-off'], ['sending', 'Sending', 'is-warn'], ['sent', 'Sent', 'is-warn'],
                ['delivered', 'Delivered', 'is-ok'], ['read', 'Read', 'is-ok'], ['unknown', 'Not confirmed', 'is-warn'],
                ['failed', 'Failed', 'is-danger'], ['copied', 'Copied', 'is-off']];
  /* The record's own section each purpose asks. */
  var RECORD = { report: 'reports', feedback: 'clients', creator: 'campaigns', quotation: 'clients.quotes', offer: 'clients.documents' };
  var SECRET = { WHATSAPP_PHONE_ID: 'Phone number ID', WHATSAPP_TOKEN: 'token', WHATSAPP_WABA_ID: 'Business Account ID' };

  var SAID = {
    'send-off': window.ADspaceWords.line.whatsappSendOff,
    denied: 'You do not have permission to do this in WhatsApp. Please ask an admin.',
    'bad-name': 'Choose a template approved by Meta.',
    'bad-lang': 'Choose a template approved by Meta.',
    'bad-params': 'Choose a template with 5 variables or fewer.',
    'bad-category': 'Choose a template approved by Meta.',
    'bad-request': 'Not sent. Try again.',
    'bad-purpose': 'This template cannot be sent by hand. Choose another template.',
    'wa-off': 'Turn this template on in WhatsApp first.',
    'no-number': 'This contact has no number to message. Add one in Contacts.',
    username: 'A WhatsApp username cannot be messaged. Add the contact\'s number in Contacts.',
    'no-creator-number': 'This creator has no WhatsApp number. Add one on their Creators List record.',
    'not-published': 'Publish the report first.',
    'not-booked': 'Only a booked creator can be sent their booking.',
    'not-found': 'This record no longer exists.',
    'not-client': 'This contact is a lead. Feedback can be requested from a client only.',
    'not-lead': 'A representative is introduced to a lead only. This client is no longer a lead.',
    'no-sales-by': 'Set Sales by on the lead first.',
    'no-contact': 'This lead is marked Do not contact. Choose Allow contact on their quotation first.',
    'no-card': 'The Sales by colleague\'s namecard is off. Turn it on in Team first.',
    void: 'This letter is void.',
    'needs-report': 'A template with a Document header sends a report. Choose a report.',
    'wa-params-missing': 'Fill in every variable.',
    'wa-unsupported': 'The portal cannot fill this template\'s header or buttons. Choose another template.',
    'wa-no-link': 'This template\'s link button has no page for this recipient. Choose another template.',
    'wa-button-address': 'This template\'s link button address contains {{1}} typed as text. Correct it in WhatsApp Manager, then choose it again here.',
    'wa-not-set-up': 'WhatsApp is not set up yet. Please contact an admin.',
    'wa-token': 'WhatsApp is not available at the moment. Please contact an admin.',
    'wa-template': 'Meta has not approved this template. Choose another template.',
    'wa-params': 'The template takes a different number of variables.',
    'wa-recipient': 'This number is not on WhatsApp.',
    'wa-busy': 'WhatsApp is busy. Try again in a minute.',
    'wa-failed': 'Not sent. Try again.',
    'wa-unknown': 'WhatsApp did not confirm the send. Check the chat before sending again.',
    sending: 'This message has already been sent. Check the WhatsApp tab before sending it again.',
    'bad-file': 'The PDF could not be attached. Please try again.',
    'needs-update': window.ADspaceWords.line.notYet,
    'nothing-overdue': 'These invoices are no longer overdue in Bukku. Nothing was sent.',
    'wa-overdue-template': 'This template does not include the invoices and the amount. Choose another template in Settings, WhatsApp templates.',
    'bukku-not-set-up': window.ADspaceWords.line.bukkuNotSetUp,
    'bukku-token': window.ADspaceWords.line.bukkuDown,
    'bukku-unreachable': window.ADspaceWords.line.bukkuNoAnswer,
    'bukku-refused': window.ADspaceWords.line.bukkuRefused,
    'bukku-failed': window.ADspaceWords.line.bukkuNoAnswer
  };
  /* Meta's reason a message was not delivered, in the team's words. */
  var REASON = {
    '131026': 'The number is not on WhatsApp, or cannot receive this message.',
    '131030': 'The number is not on WhatsApp, or cannot receive this message.',
    '131049': 'Meta held it back to keep marketing messages to this person within its limits.',
    '131050': 'The person has stopped marketing messages from ' + AGENCY.trading_name + '.',
    '130472': 'Meta held it back as part of an experiment.',
    '131047': 'The person has not written in the last 24 hours.',
    '131051': 'WhatsApp does not support this message.',
    '131052': 'The PDF could not be attached.',
    '131053': 'The PDF could not be attached.',
    '131021': 'The number is the business number itself.',
    '131031': 'The WhatsApp Business Account is locked.',
    '131042': 'The WhatsApp Business Account has a payment problem.',
    '131045': 'The business number is not registered.',
    '132000': 'The template takes a different number of variables.',
    '132001': 'Meta does not have this template.',
    '132005': 'The template is too long once filled in.',
    '132007': 'The template breaks Meta\'s policy.',
    '132012': 'A variable is in the wrong format.',
    '132015': 'Meta paused this template.',
    '132016': 'Meta disabled this template.',
    '131056': 'Too many messages to this number in a short time.',
    '131048': 'WhatsApp was busy.',
    '130429': 'WhatsApp was busy.',
    '80007': 'WhatsApp was busy.',
    '190': 'WhatsApp is not available at the moment. Please contact an admin.',
    '401': 'WhatsApp is not available at the moment. Please contact an admin.'
  };

  function db() { return API && API.client; }
  function $(id) { return document.getElementById(id); }
  function bridge() { return window.ADspaceAdmin || {}; }
  /* A section's script this sheet reads, fetched first where this visit
     has not yet (ON DEMAND, 2026-11-22); a fetch that fails answers as
     before. */
  function fetched(keys) { var B = bridge(); return B.need ? B.need(keys).catch(function () {}) : Promise.resolve(); }
  function may(key, level) { var b = bridge(); return Boolean(b.may && b.may(key, level || 'work')); }
  function esc(s) { return window.ADspaceWords.esc(s); }
  function said(e) {
    if (!e) return SAID['wa-failed'];
    if (e.code === 'wa-not-set-up' && e.missing && e.missing.length) {
      var words = e.missing.map(function (m) { return SECRET[m] || m; });
      return 'WhatsApp is not set up yet. Please contact an admin.';
    }
    if (e.message) return /function|schema cache|does not exist/i.test(e.message) ? SAID['needs-update'] : SAID['wa-failed'];
    if (e.code) return SAID[e.code] || SAID['wa-failed'];
    return SAID[e] || String(e);
  }
  function say(el, text, tone) {
    if (!el) return;
    el.textContent = text || '';
    el.className = 'msg' + (text && tone ? ' ' + tone : '');
  }
  function plural(n, word) { return n + ' ' + word + (n === 1 ? '' : 's'); }
  /* A template reads as words (quote_ready reads Quote ready), its Meta
     name kept on hover (2026-11-13). */
  function tplName(t) {
    var w = String(t || '').replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();
    return w ? w.charAt(0).toUpperCase() + w.slice(1) : '';
  }
  function phone(n) { return n ? window.ADspaceAPI.phoneWord(n) : ''; }
  /* A moment as Malaysia reads it, from Malaysia's clock as the rest of
     the console reads one: `9 Oct, 2:05pm` (2026-10-22, WA-2). */
  var CK = window.ADspaceClock;
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function whenOf(iso) {
    if (!iso || !CK.parts(iso)) return '';
    return CK.date(iso, { year: false }) + ', ' + CK.clock(iso);
  }
  function monthNow() { return CK.today().slice(0, 7) + '-01'; }
  function rpc(name, args) {
    return db().rpc(name, args || {}).then(function (r) {
      if (r.error) throw r.error;
      var d = r.data || {};
      if (d && d.error) throw { code: d.error, field: d.field, fields: d.fields };
      return d;
    });
  }
  function invoke(body) {
    return db().functions.invoke('wa-send', { body: body }).then(function (res) {
      var d = res && res.data;
      if (res.error || !d || d.error) throw { code: (d && d.error) || 'wa-failed', missing: d && d.missing, recent: d && d.recent,
        paid: d && d.paid, voided: d && d.voided, not_due: d && d.not_due };
      return d;
    });
  }

  /* ---- Who may send ------------------------------------------------------- */
  /* A send asks the portal's WhatsApp switch and the group's Send WhatsApp
     (GROUP SWITCHES, 2026-11-17), then the record it is about, as
     `wa_may_send` does; the five WhatsApp parts are no longer read. */
  /* Each purpose's and each party's module (MODULES, part B, 2026-11-30):
     a module switched off takes its messages, its emails, its filters, its
     templates and its recipients out of Messages, never a refusal. */
  function modOn(k) { var A = window.ADspaceAdmin; return !k || !(A && A.moduleOn) || A.moduleOn(k); }
  var PURPOSE_MOD = { report: 'reports', feedback: 'clients', creator: 'campaigns', creator_changed: 'campaigns', quotation: 'services',
    quote_ready: 'services', offer: 'clients', representative: 'clients', details: 'services', details_form: 'clients', meeting: 'clients',
    overdue: 'bukku' };
  function purposeOn(p) { return p === 'approval' ? modOn('review') || modOn('campaigns') : modOn(PURPOSE_MOD[p]); }
  var PARTY_MOD = { contact: 'clients', creator: 'campaigns' };
  function waOn(x) { return purposeOn(x.purpose) && modOn(PARTY_MOD[x.to_kind]); }
  /* An email's module, by who it went to and why. */
  function mlMod(x) {
    if (x.source === 'supplier' || (x.source === 'manual' && x.supplier_id)) return 'suppliers';
    if (x.source === 'creator' || /^creator_/.test(x.kind)) return 'campaigns';
    if (/^hiring/.test(x.kind)) return 'hiring';
    if (x.source === 'invoice' || x.kind === 'invoice' || x.kind === 'reminder') return 'bukku';
    if (x.kind === 'quotation') return 'services';
    if (x.kind === 'invite_team' || /^team_/.test(x.kind) || (x.kind === 'auth_code' && !x.client_id)) return '';
    return x.client_id || x.client || x.source === 'signing' || /^(offer|letter|details|invite_client)$/.test(x.kind) ? 'clients' : '';
  }
  function mlOn(x) { return modOn(mlMod(x)) && (!x.client_id || modOn('clients')); }
  var ML_KIND_MOD = { reminder: 'bukku', invoice: 'bukku', quotation: 'services', offer: 'clients', letter: 'clients', details: 'clients',
    approved: 'suppliers', request: 'suppliers', document: 'suppliers', signing: 'clients', invite_client: 'clients', feedback: 'clients' };
  function mlKindOn(k) { return modOn(/^hiring/.test(k) ? 'hiring' : /^creator_/.test(k) ? 'campaigns' : ML_KIND_MOD[k]); }
  function maySend(purpose) {
    if (!may('send.whatsapp', 'work')) return false;
    if (purpose === 'message') return may('clients.contacts', 'view') || may('campaigns.creators', 'view');
    /* An approval reminder reads the set or the booking it names. */
    if (purpose === 'approval') return may('review.sets', 'view') || may('campaigns.campaigns', 'view');
    /* A representative is named to a lead: the lead read. */
    if (purpose === 'representative') return may('clients.leads', 'view');
    /* An overdue reminder is a billing send, as its email is. */
    if (purpose === 'overdue') return may('clients.billing', 'work');
    return Boolean(RECORD[purpose]) && may(RECORD[purpose], 'view');
  }

  /* Which purposes have a template on, read once a page. */
  var known = null;
  function read() {
    if (!known) {
      known = db().rpc('wa_templates_read').then(function (r) {
        var d = (r && r.data) || {};
        var on = {};
        (d.templates || []).forEach(function (t) { on[t.purpose] = t.active && Boolean(t.name); });
        return { on: on, list: d.templates || [], error: r.error || d.error || null };
      }).catch(function (e) { return { on: {}, list: [], error: e }; });
    }
    return known;
  }
  function on(purpose) { return read().then(function (k) { return Boolean(k.on[purpose]); }); }

  /* The templates Meta approved, read once a page through `wa-send`; a
     refusal is not kept, so the next open asks again. */
  var meta = null;
  function metaTemplates() {
    if (!meta) {
      meta = invoke({ action: 'templates' }).then(function (d) {
        return { list: (d.templates || []).filter(function (t) { return t.status === 'APPROVED' || !t.status; }) };
      }).catch(function (e) { meta = null; return { list: [], error: e }; });
    }
    return meta;
  }
  function tplKey(t) { return t.name + '|' + t.language; }
  /* A link button whose fixed part holds a variable typed by hand: Meta
     stores the typed {{1}} as text (`/%7B%7B1%7D%7D{{1}}`), so no page
     address starts with it and the button can never be filled
     (2026-10-22, the approval reminder). */
  function badButton(x) {
    return Boolean(x && x.button_var && /%7B|%7D|[{}]/i.test(String(x.button_var.url || '').split('{{')[0]));
  }
  function tplWord(t) {
    return t.name + ' · ' + t.language + (CATEGORY[t.category] ? ' · ' + CATEGORY[t.category] : '');
  }

  /* ======================================================================
     THE SECTION
     ====================================================================== */
  var st = { month: monthNow(), data: null, loading: false, wired: false };

  function statusOf(x) {
    var key = x.state === 'copied' ? 'copied' : x.state === 'queued' ? 'queued' : x.state === 'sending' ? 'sending' : x.state === 'failed' ? 'failed'
      : x.state === 'unknown' ? 'unknown'
      : x.read_at ? 'read' : x.delivered_at ? 'delivered' : x.failed_at ? 'failed' : 'sent';
    return STATUS.filter(function (s) { return s[0] === key; })[0];
  }
  function reasonOf(x) {
    if (/^upload/i.test(String(x.error || ''))) return REASON['131052'];
    /* Failed by the queue itself after 48 hours (wa_expire, 2026-10-18). */
    if (/^expired/i.test(String(x.error || ''))) return 'Not sent within 48 hours. Send it again if it is still needed.';
    var code = x.fail_code || (String(x.error || '').match(/\b(1\d{5}|80007|190|401)\b/) || [])[1];
    return REASON[code] || 'Not delivered.';
  }
  function whoOf(x) {
    var kind = x.to_kind === 'creator' ? 'Creator' : x.to_kind === 'colleague' ? 'Colleague' : '';
    return [kind, x.client].filter(Boolean).join(' · ');
  }

  function wire() {
    if (st.wired) return;
    st.wired = true;
    var sel = $('waMonth');
    var at = new Date(Date.parse(monthNow() + 'T00:00:00Z'));
    var opts = [];
    for (var i = 0; i < 12; i++) {
      var d = new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth() - i, 1));
      opts.push('<option value="' + d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-01">' + MON[d.getUTCMonth()] + ' ' + d.getUTCFullYear() + '</option>');
    }
    sel.innerHTML = opts.join('');
    sel.value = st.month;
    sel.setAttribute('data-default', st.month);
    $('waPurpose').innerHTML = '<option value="">All types</option>' + ['report', 'feedback', 'creator', 'approval', 'overdue', 'representative', 'reminder', 'message', 'details', 'details_form', 'meeting', 'suggested'].filter(purposeOn).map(function (k) {
      return '<option value="' + k + '">' + esc(KIND[k]) + '</option>';
    }).join('');
    $('waStatus').innerHTML = '<option value="">All statuses</option>' + STATUS.map(function (s) {
      return '<option value="' + s[0] + '">' + esc(s[1]) + '</option>';
    }).join('');
    var last = {};
    var repaint = function (el) {
      return function () {
        if (last[el.id] === el.value) return;
        last[el.id] = el.value;
        if (el.id === 'waMonth') { st.month = el.value || monthNow(); load(); return; }
        paintList();
      };
    };
    ['waMonth', 'waPurpose', 'waStatus', 'waFind'].forEach(function (id) {
      var el = $(id);
      last[id] = el.value;
      el.addEventListener('input', repaint(el));
      el.addEventListener('change', repaint(el));
    });
    $('waNew').addEventListener('click', function () { compose({ purpose: 'message', opener: this }); });
    $('emlNew').addEventListener('click', function () { newEmail(this); });
  }

  /* The section is the messages alone; each purpose's template is chosen
     in Settings, Templates (2026-10-29, the user: every template in one
     place). An address from before (`tab=templates`) reads the messages. */
  function enter() {
    wire();
    $('waNew').hidden = !maySend('message');
    $('emlNew').hidden = !may('whatsapp', 'work') || !may('send.email', 'work');
    st.tab = /(?:^|[?&])tab=email(?:&|$)/.test(location.search) ? 'email' : 'wa';
    tab(st.tab, true);
  }

  /* ---- WhatsApp and Email, one section (2026-11-04) ------------------------ */
  function tab(which, quiet) {
    st.tab = which === 'email' ? 'email' : 'wa';
    if (!st.tabsWired) {
      st.tabsWired = true;
      $('msgViews').addEventListener('click', function (e) {
        var b = e.target.closest && e.target.closest('.acttab');
        if (!b || b.getAttribute('data-mv') === st.tab) return;
        tab(b.getAttribute('data-mv'));
      });
    }
    Array.prototype.forEach.call(document.querySelectorAll('#msgViews .acttab'), function (b) {
      var me = b.getAttribute('data-mv') === st.tab;
      b.classList.toggle('is-on', me);
      b.setAttribute('aria-pressed', String(me));
    });
    if (window.ADspaceForm && window.ADspaceForm.thumb) window.ADspaceForm.thumb($('msgViews'));
    $('waMessagesPane').hidden = st.tab !== 'wa';
    $('emlPane').hidden = st.tab !== 'email';
    if (st.tab === 'email') mlEnter();
    else { if (st.data) paintList(); load(); }
    sub();
    var b = bridge();
    if (!quiet && b.setUrl) b.setUrl();
  }

  /* ---- Email (2026-11-04, mail_log) ---------------------------------------
     Every email the portal sent in the month, from the logs its senders
     keep, each row at its own record's access. Resend's word on each, and a
     signing code's own state (its delivery is not reported back). */
  var ML_KIND = { reminder: 'Overdue reminder', invoice: 'Invoice', quotation: 'Quotation', offer: 'Letter of Offer', letter: 'Client letter', details: 'Details request',
    approved: 'Supplier approved', request: 'Supplier details request', document: 'Supplier document', signing: 'Signing code', message: 'Email',
    feedback: 'Feedback request',
    creator_received: 'Creator details received', creator_review: 'Creator details to review', creator_approved: 'Creator details approved',
    hiring_invite: 'Interview invitation', hiring_confirm: 'Interview confirmed', hiring_held: 'Decision date', hiring_moved: 'Decision date changed',
    hiring_cancelled: 'Interview cancelled', hiring_rescheduled: 'Interview time changed', hiring_confirmed: 'Employment document confirmed', hiring_expired: 'Employment document expired',
    hiring_pool: 'Talent pool', hiring_not: 'Application outcome', hiring_missed: 'Interview missed', hiring_screen: 'Voice screening invitation',
    hiring_screen_reminder: 'Voice screening reminder', hiring_screen_expired: 'Voice screening expired',
    hiring_doc: 'Employment document', hiring_code: 'Verification code', invite_team: 'Colleague invitation', invite_client: 'Client Portal invitation',
    auth_code: 'Sign-in code', xmas_thanks: 'Christmas thank-you', pos_link: 'Payment link', pos_receipt: 'Payment receipt',
    team_digest: 'Daily reminder', team_urgent: 'Urgent reminder',
    creator_changed: 'Creator details changed', creator_request: 'Creator payment request', creator_posted: 'Creator post recorded',
    creator_paid: 'Creator payment sent', doc_sign_request: 'Request to sign', doc_sign_copy: 'Signed copy' };
  /* What the portal sent by itself names itself (QR, 7 Dec 2026): no
     sender and no one who asked for it reads the shared label
     (`ADspaceWords.AUTO`), else its kind; never a bare Email. */
  function mlAuto(x) { return !x.sent_by && !mlAsker(x) ? window.ADspaceWords.autoSent(x.kind) : ''; }
  function mlKind(x) { return mlAuto(x) || ML_KIND[x.kind] || 'Email'; }
  var ML_STATE = { queued: ['Queued', 'is-warn'], sending: ['Sending', 'is-warn'], sent: ['Sent', 'is-live'], delivered: ['Delivered', 'is-ok'],
    opened: ['Opened', 'is-ok'], bounced: ['Bounced', 'is-danger'], complained: ['Marked as spam', 'is-danger'],
    failed: ['Not sent', 'is-danger'], unknown: ['Not confirmed', 'is-warn'], cancelled: ['Cancelled', 'is-off'],
    requested: ['Code sent', 'is-live'], used: ['Signed', 'is-ok'], expired: ['Expired', 'is-off'] };
  /* Who each email is from: the sender of its section (EVERY EMAIL IN
     MESSAGES, 2026-11-17), as mail_log answers them (`senders`). */
  function mlFrom(x) {
    if (x.kind === 'auth_code') return '';
    var key = x.source === 'supplier' || (x.source === 'manual' && x.supplier_id) ? 'suppliers'
      : x.source === 'invoice' ? 'finance' : x.source === 'creator' ? 'creators'
      : /^hiring/.test(x.kind) ? 'careers' : /^invite/.test(x.kind) ? 'team' : 'clients';
    return ((ml.data || {}).senders || {})[key] || '';
  }
  /* Kept without its words: a code, a sign-in link or a feedback form's
     link (FEEDBACK IN THE EMAIL LOG, 2026-12-01). */
  function mlNoWords(x) { return x.source === 'signing' || x.source === 'feedback' || x.kind === 'hiring_code' || x.kind === 'auth_code' || /^invite/.test(x.kind); }
  /* Asked for by the one it went to: a code, never sent by a colleague. */
  function mlAsker(x) { return x.source === 'signing' ? 'Client' : x.kind === 'hiring_code' ? 'Candidate' : x.kind === 'auth_code' ? (x.client_id ? 'Client' : 'Colleague') : ''; }
  var ml = { month: monthNow(), data: null, wired: false };
  function mlState(x) { return ML_STATE[x.status] || [x.status || '', '']; }
  function mlWire() {
    if (ml.wired) return;
    ml.wired = true;
    $('emlMonth').innerHTML = $('waMonth').innerHTML;
    $('emlMonth').value = ml.month;
    $('emlMonth').setAttribute('data-default', ml.month);
    $('emlKind').innerHTML = '<option value="">All types</option>' + Object.keys(ML_KIND).filter(mlKindOn).map(function (k) {
      return '<option value="' + k + '">' + esc(ML_KIND[k]) + '</option>';
    }).join('');
    $('emlStatus').innerHTML = '<option value="">All statuses</option>' + Object.keys(ML_STATE).map(function (k) {
      return '<option value="' + k + '">' + esc(ML_STATE[k][0]) + '</option>';
    }).join('');
    var last = {};
    ['emlMonth', 'emlKind', 'emlStatus', 'emlFind'].forEach(function (id) {
      var el = $(id);
      last[id] = el.value;
      var go = function () {
        if (last[id] === el.value) return;
        last[id] = el.value;
        if (id === 'emlMonth') { ml.month = el.value || monthNow(); mlLoad(); return; }
        mlPaint();
      };
      el.addEventListener('input', go);
      el.addEventListener('change', go);
    });
  }
  /* The sheet opens from a client record too, before the Email tab has
     ever been drawn, so its close mark is wired on its own, once. */
  function emlSheetWire() {
    var x = $('emlSheetClose');
    if (x.getAttribute('data-wired')) return;
    x.setAttribute('data-wired', '1');
    x.addEventListener('click', function () { window.ADspaceSheet.close(); });
  }
  function mlEnter() {
    if (!$('waMonth').options.length) wire();
    mlWire();
    if (ml.data) mlPaint();
    mlLoad();
  }
  function mlLoad() {
    var box = $('emlList'), S = window.ADspaceState;
    if (!ml.data && S && S.skeleton) S.skeleton(box, 4);
    var month = ml.month;
    rpc('mail_log', { p_month: month }).then(function (d) {
      if (month !== ml.month) return;
      if (d && d.items) d.items = d.items.filter(mlOn);
      ml.data = d;
      mlPaint();
    }).catch(function (e) {
      if (month !== ml.month) return;
      ml.data = null;
      ml.sub = null; sub();
      $('emlCount').textContent = '';
      if (S && S.failLine) S.failLine(box, 'The emails', said(e), mlLoad);
    });
  }
  function mlShown() {
    var q = String($('emlFind').value || '').trim().toLowerCase();
    var kind = $('emlKind').value, status = $('emlStatus').value;
    return ((ml.data || {}).items || []).filter(function (x) {
      if (kind && x.kind !== kind) return false;
      if (status && x.status !== status) return false;
      if (!q) return true;
      return [x.to_name, x.to_email, x.cc_email, x.client, x.supplier, x.supplier_code, x.subject, x.reference, x.sent_by, mlKind(x)]
        .join(' ').toLowerCase().indexOf(q) > -1;
    });
  }
  function mlPaint() {
    var box = $('emlList'), S = window.ADspaceState, G = window.ADspaceGroup;
    var all = (ml.data || {}).items || [];
    var list = mlShown();
    /* The month at a glance, said in the line under the section's name
       (2026-11-13): what was sent, arrived and was opened, and what did
       not arrive in red where any did not. */
    var sent = all.filter(function (x) { return x.source !== 'signing'; });
    var bad = sent.filter(function (x) { return /^(bounced|complained|failed)$/.test(x.status); }).length;
    ml.sub = [[sent.filter(function (x) { return !/^(queued|sending|failed|cancelled)$/.test(x.status); }).length, 'sent'],
      [sent.filter(function (x) { return x.status === 'delivered' || x.status === 'opened'; }).length, 'delivered'],
      [sent.filter(function (x) { return x.status === 'opened'; }).length, 'opened'],
      bad ? [bad, 'not delivered', 'late'] : null];
    sub();
    $('emlCount').textContent = !all.length ? '' : list.length !== all.length ? list.length + ' of ' + all.length : plural(all.length, 'email');
    box.innerHTML = '';
    if (!all.length) { S.emptyLine(box, 'No emails.'); return; }
    if (!list.length) {
      S.emptyLine(box, 'No matches.', 'Clear filters', function () {
        $('emlFind').value = ''; $('emlKind').value = ''; $('emlStatus').value = '';
        ['emlFind', 'emlKind', 'emlStatus'].forEach(function (id) { $(id).dispatchEvent(new Event('change', { bubbles: true })); });
        mlPaint();
      });
      return;
    }
    var table = G.table('wam-row eml-row', ['To', 'Email', 'Sent by', 'Status']);
    G.more(table, list, 30, 'emails', mlRow);
    box.appendChild(table);
  }
  function mlWho(x) {
    return x.supplier ? [x.supplier_code, x.supplier].filter(Boolean).join(' · ') : (x.client || '');
  }
  /* `onRecord`: drawn on its own client's record, where the client and the
     kind go without saying, so the subject leads over who it went to. */
  function mlRow(x, onRecord) {
    var s = mlState(x);
    var row = document.createElement('button');
    row.type = 'button';
    row.className = 'wam-row eml-row prow';
    row.setAttribute('data-id', x.id);
    row.setAttribute('aria-label', (onRecord ? x.subject : mlKind(x)) + ' to ' + (x.to_name || x.to_email || 'a deleted address') + ', ' + s[0]);
    var parts = function (list) {
      return list.filter(Boolean).map(function (w, i) {
        return i ? '<wbr><span class="wam-part"><span class="wam-sep"> · </span>' + esc(w) + '</span>' : '<span class="wam-part">' + esc(w) + '</span>';
      }).join('');
    };
    row.innerHTML =
      (onRecord
        ? '<span class="wam-to pr-main"><b>' + esc(x.subject) + '</b>' +
            '<small class="wam-parts">' + parts([x.to_name || x.to_email || window.ADspaceWords.line.addrGone, x.reference]) + '</small></span>'
        : '<span class="wam-to pr-main"><b>' + esc(x.to_name || x.to_email || window.ADspaceWords.line.addrGone) + '</b>' +
            '<small class="wam-parts">' + parts([mlKind(x), mlWho(x), x.to_name ? x.to_email : '']) + '</small></span>') +
      /* A New email leads with its subject, its file under it. */
      '<span class="wam-tpl"><span>' + esc(x.source === 'manual' ? x.subject : mlKind(x)) + '</span>' +
        '<small class="wam-tplline"><span class="wam-tplname">' + esc(x.source === 'manual' ? x.reference || 'Email' : x.reference || x.subject || '') + '</span></small></span>' +
      '<span class="wam-by">' + esc(mlAsker(x) || x.sent_by || window.ADspaceWords.autoWho()) + '</span>' +
      '<span class="wam-state pr-state"><span class="chip-state ' + s[1] + '">' + esc(s[0]) + '</span></span>' +
      '<small class="wam-when pr-end">' + esc(whenOf(x.sent_at || x.created_at)) + '</small>';
    row.addEventListener('click', function () { mlOpen(x, row); });
    return row;
  }
  /* The email as it was sent: the facts, each step's time, and the words.
     A signing code's message is never kept (the code was in it). */
  function mlOpen(x, opener) {
    var s = mlState(x);
    var steps = [[x.source === 'signing' ? 'Requested' : 'Sent', x.sent_at], ['Delivered', x.delivered_at], ['Opened', x.opened_at], ['Bounced', x.bounced_at]]
      .filter(function (t) { return t[1]; });
    var fact = function (k, v, raw) { return v ? '<div><dt>' + esc(k) + '</dt><dd>' + (raw ? v : esc(v)) + '</dd></div>' : ''; };
    var rec = x.supplier_id ? '<button class="linkbtn" type="button" data-rec="supplier">' + esc(mlWho(x)) + CHEV + '</button>'
      : x.client_id && may('clients', 'view') ? '<button class="linkbtn" type="button" data-rec="client">' + esc(x.client) + CHEV + '</button>'
      : esc(mlWho(x));
    $('emlSheetHead').textContent = x.subject || mlKind(x);
    $('emlSheetBody').innerHTML =
      '<dl class="ovfacts eml-facts">' +
        fact('Type', mlKind(x)) +
        fact('From', mlFrom(x)) +
        fact('To', x.to_email ? (x.to_name ? x.to_name + ' · ' : '') + x.to_email : window.ADspaceWords.line.addrGoneWhen) +
        fact('Copy', x.cc_email) +
        fact(x.supplier_id ? 'Supplier' : 'Client', rec, true) +
        fact(x.source === 'manual' ? 'Attachment' : 'Reference', x.reference) +
        (mlAsker(x) ? fact('Requested by', mlAsker(x)) : fact('Sent by', x.sent_by || window.ADspaceWords.autoWho())) +
        fact('Status', '<span class="chip-state ' + s[1] + '">' + esc(s[0]) + '</span>', true) +
        steps.map(function (t) { return fact(t[0], whenOf(t[1])); }).join('') +
        fact('Reason', x.error && /failed|bounced|unknown/.test(x.status) ? String(x.error).replace(/^[a-z ]+:\s*/i, '') : '') +
      '</dl>' +
      (x.body ? '<div class="eml-body">' + esc(x.body) + '</div>'
        : mlNoWords(x) ? '<p class="emptyline">The message is not kept, as it contained ' + (/^invite/.test(x.kind) ? 'a sign-in link' : x.source === 'signing' ? 'a signing code' : x.source === 'feedback' ? 'a link to the feedback form' : 'a code') + '.</p>'
        : '<p class="emptyline">' + window.ADspaceWords.line.bodyGone + '</p>') +
      /* Undo send (2026-11-28): a queued email is cancelled here until it
         goes, by its sender or at Messages Full Access. */
      (mlCanCancel(x) ? '<div class="row acts"><button class="btn" type="button" data-a="cancel">' + esc(window.ADspaceWords.line.mailCancel) + '</button></div>' +
          '<p class="msg" id="emlMsg" role="status" hidden></p>'
      : x.source === 'manual' && x.to_email && may('whatsapp', 'work')
        ? '<div class="row acts"><button class="btn" type="button" data-a="again" data-gate="email">Send again</button></div>'
        : mlCanAgain(x) ? '<div class="row acts"><button class="btn" type="button" data-a="resend" data-gate="email">Send again</button></div>' +
            '<p class="msg" id="emlMsg" role="status" hidden></p>' : '');
    var cn = $('emlSheetBody').querySelector('[data-a="cancel"]');
    if (cn) cn.addEventListener('click', function () { mlCancel(x, cn); });
    var rs = $('emlSheetBody').querySelector('[data-a="resend"]');
    if (rs) rs.addEventListener('click', function () { mlResend(x, rs); });
    var ag = $('emlSheetBody').querySelector('[data-a="again"]');
    if (ag) ag.addEventListener('click', function () {
      var aud = x.client_id ? 'client' : x.supplier_id ? 'supplier' : 'other';
      var btn = opener;
      window.ADspaceSheet.close();
      newEmail(btn, { audience: aud, party: x.client_id || x.supplier_id || '', to: x.to_email,
        ccs: String(x.cc_email || '').split(/\s*,\s*/).filter(Boolean), subject: x.subject, body: x.body });
    });
    Array.prototype.forEach.call($('emlSheetBody').querySelectorAll('[data-rec]'), function (b) {
      b.addEventListener('click', function () {
        var br = bridge();
        window.ADspaceSheet.close();
        if (b.getAttribute('data-rec') === 'supplier') {
          history.replaceState(null, '', '/admin/?s=suppliers&supplier=' + encodeURIComponent(x.supplier_id) + '&tab=emails');
          if (br.show) br.show('suppliers');
          return;
        }
        history.replaceState(null, '', '/admin/?client=' + encodeURIComponent(x.client_id) + (x.source === 'invoice' ? '&tab=billing' : x.source === 'manual' ? '&tab=contacts' : x.source === 'feedback' ? '&tab=feedback' : '&tab=services'));
        if (br.show) br.show('clients');
      });
    });
    emlSheetWire();
    window.ADspaceSheet.show($('emlSheet'), { opener: opener || null });
  }
  /* An email sent or cancelled, told to the record that drew it. */
  function emailSent(detail) { try { window.dispatchEvent(new CustomEvent('portal:email-sent', { detail: detail })); } catch (x) {} }
  function mlCanCancel(x) {
    if (x.status !== 'queued') return false;
    var me = bridge().me ? bridge().me() : null;
    return Boolean((me && x.sent_by_id && me.id === x.sent_by_id) || may('whatsapp', 'manage'));
  }
  var CANCEL_SAID = { sent: window.ADspaceWords.line.mailTooLate, denied: 'You do not have permission to cancel this email. Please ask an admin.',
    'not-found': 'This email no longer exists.' };
  function mlCancel(x, btn) {
    var msg = $('emlMsg');
    var say = function (t, tone) { msg.hidden = !t; msg.className = 'msg' + (tone ? ' ' + tone : ''); msg.textContent = t || ''; };
    btn.disabled = true;
    rpc('mail_cancel', { p_source: x.source, p_id: x.id }).then(function () {
      btn.hidden = true;
      x.status = 'cancelled';
      var chip = $('emlSheetBody').querySelector('.eml-facts .chip-state'), cs = mlState(x);
      if (chip) { chip.className = 'chip-state ' + cs[1]; chip.textContent = cs[0]; }
      if (bridge().mailUndoShut) bridge().mailUndoShut(x.source, x.id);
      say(window.ADspaceWords.line.mailCancelled, 'ok');
      mlLoad();
      emailSent({ cancelled: true });
    }).catch(function (e) {
      btn.disabled = false;
      say(CANCEL_SAID[e && (e.code || e.message)] || (e && e.message && /function|schema cache|does not exist/i.test(e.message) ? SAID['needs-update'] : CANCEL_SAID.sent), 'err');
      mlLoad();
    });
  }
  /* Send again (2026-11-18, the user: "maybe a resend button? so failed
     email could be resent"): an email that did not arrive goes again
     through its own sender, drawn as the first was: a creator email queued
     again in its first words (`creator_email_again`), a hiring email and an
     invitation sent afresh by hiring-mail and invite-member, each filed as
     sent again (`again_of`). An email carrying a document is sent again
     from its record, where its PDF is drawn. Once sent again it offers no
     second. */
  var AGAIN_SAID = {
    denied: 'You do not have permission to send this email. Please ask an admin.',
    not_admin: 'You do not have permission to send this email. Please ask an admin.',
    'send-off': window.ADspaceWords.line.emailSendOff,
    'not-found': 'This email no longer exists.',
    'not-failed': 'This email has already been sent. Refresh the page to see it.',
    gone: 'This email\'s address and message have been deleted, so it cannot be sent again.',
    already: 'This email has already been sent again. Refresh the page to see it.',
    'not-open': 'The interview times have changed. Send the invitation from the candidate\'s record.',
    'not-held': 'Not sent. A decision has been made on this candidate.',
    'not-confirmed': 'The interview is no longer confirmed. Send the email from the candidate\'s record.',
    'no-meet': 'The interview has no Google Meet link. Add one on the candidate\'s record first.',
    'no-email': 'The candidate\'s decision has changed. Send the email from the candidate\'s record.',
    'not-sent': 'Not sent. The email service did not accept the email. Please try again later.',
    unknown: 'The email service did not confirm delivery. Check the Email tab before sending it again.',
    'bad-email': 'The address is not a valid email address. Correct it on the record first.',
    bad_email: 'The address is not a valid email address. Correct it on the record first.'
  };
  var AGAIN_STATES = { failed: 1, bounced: 1, unknown: 1 };
  var HIRE_KIND = { hiring_invite: ['invite', 'interviewId'], hiring_confirm: ['confirm', 'interviewId'],
    hiring_held: ['held', 'interviewId'], hiring_moved: ['moved', 'interviewId'],
    hiring_cancelled: ['cancelled', 'interviewId'], hiring_rescheduled: ['rescheduled', 'interviewId'], hiring_confirmed: ['confirmed', 'docId'],
    hiring_pool: ['outcome', 'candidateId'], hiring_not: ['outcome', 'candidateId'], hiring_missed: ['outcome', 'candidateId'], hiring_doc: ['doc', 'docId'],
    hiring_screen: ['screen', 'screenId'] };
  function mlCanAgain(x) {
    if (!AGAIN_STATES[x.status] || !x.to_email || !may('whatsapp', 'work') || !may('send.email', 'work')) return false;
    var later = ((ml.data || {}).items || []).some(function (y) { return y.again_of === x.id && !/^(failed|bounced)$/.test(y.status); });
    if (later) return false;
    if (x.source === 'creator') return Boolean(x.body) && may('campaigns.creators', 'work');
    if (x.source !== 'system') return false;
    if (HIRE_KIND[x.kind]) return Boolean(x.ref_id);
    if (x.kind === 'invite_team') return may('team.invite', 'work');
    if (x.kind === 'invite_client') return may('clients.contacts', 'work');
    return false;
  }
  function mlResend(x, btn) {
    var msg = $('emlMsg');
    var say = function (t, tone) { msg.hidden = !t; msg.className = 'msg' + (tone ? ' ' + tone : ''); msg.textContent = t || ''; };
    /* The email as it will go again, before the press (PREVIEW BEFORE
       SEND, 2026-12-06): a candidate's through hiring-mail's own preview,
       a creator's in its first words through the one renderer; an
       invitation is no template and goes as it went. */
    var hk0 = HIRE_KIND[x.kind], pv = null;
    if (hk0) { pv = { fn: 'hiring-mail', body: { kind: hk0[0], againOf: x.id } }; pv.body[hk0[1]] = x.ref_id; }
    else if (x.source === 'creator' && x.body) {
      pv = { family: 'creator', kind: String(x.kind || '').replace(/^creator_/, ''), words: { subject: x.subject || '', body: x.body } };
    }
    window.ADspaceConfirm.ask({ title: 'Send again?', go: 'Send again',
      body: 'The email will be sent to ' + (x.to_name ? x.to_name + ' (' + x.to_email + ')' : x.to_email) + ' again.',
      mail: pv ? function (get, host) { window.ADspaceMailView.render(host, pv, function (code) { return AGAIN_SAID[code] || ''; }); } : null }, function () {
      btn.disabled = true;
      if (window.ADspaceActs && window.ADspaceActs.busy) window.ADspaceActs.busy(btn, true);
      var fn = function (name, body) {
        return db().functions.invoke(name, { body: body }).then(function (res) {
          var d = res && res.data;
          if (!d && res && res.error) return API.fnRefusal(res).then(function (code) { throw { code: code || 'not-sent' }; });
          if (!d || d.error) throw { code: (d && d.error) || 'not-sent' };
          return d;
        });
      };
      var hk = HIRE_KIND[x.kind], body;
      if (hk) { body = { kind: hk[0], againOf: x.id }; body[hk[1]] = x.ref_id; }
      var go = x.source === 'creator' ? rpc('creator_email_again', { p_id: x.id })
        : hk ? fn('hiring-mail', body)
        : fn('invite-member', { email: x.to_email, name: x.to_name || '', kind: x.kind === 'invite_client' ? 'client' : 'team', againOf: x.id });
      go.then(function (d) {
        if (window.ADspaceActs && window.ADspaceActs.busy) window.ADspaceActs.busy(btn, false);
        btn.hidden = true;
        /* Undo send (2026-11-28): a hiring email sent again waits its window. */
        say(d && d.queued ? '' : 'Sent again.', 'ok');
        if (d && d.queued && window.ADspaceAdmin && window.ADspaceAdmin.mailUndo) window.ADspaceAdmin.mailUndo(d.queued, x.to_name || x.to_email, msg, mlLoad);
        mlLoad();
      }).catch(function (e) {
        if (window.ADspaceActs && window.ADspaceActs.busy) window.ADspaceActs.busy(btn, false);
        btn.disabled = false;
        say(AGAIN_SAID[e && e.code] || (e && e.message && /function|schema cache|does not exist/i.test(e.message) ? SAID['needs-update'] : AGAIN_SAID['not-sent']), 'err');
      });
    });
  }
  var CHEV = window.ADspaceIcons.glyph('chevron', 'ovgo-chev');

  function load() {
    var box = $('waList'), S = window.ADspaceState;
    if (!st.data && S && S.skeleton) S.skeleton(box, 4);
    var month = st.month;
    st.loading = true;
    rpc('wa_messages', { p_month: month }).then(function (d) {
      if (month !== st.month) return;
      st.loading = false;
      if (d && d.items) d.items = d.items.filter(waOn);
      st.data = d;
      paintList();
    }).catch(function (e) {
      if (month !== st.month) return;
      st.loading = false;
      st.data = null;
      sub();
      $('waCount').textContent = '';
      if (S && S.failLine) S.failLine(box, 'The messages', said(e), load);
    });
  }

  function shown() {
    var d = st.data || {};
    var q = String($('waFind').value || '').trim().toLowerCase();
    var digits = q.replace(/[\s+\-()]/g, '');
    var kind = $('waPurpose').value, status = $('waStatus').value;
    return (d.items || []).filter(function (x) {
      if (kind && x.purpose !== kind) return false;
      if (status && statusOf(x)[0] !== status) return false;
      if (!q) return true;
      if (/^\d{3,}$/.test(digits) && String(x.to_number || '').indexOf(digits) > -1) return true;
      return [x.to_name, x.client, x.template, waKind(x), x.created_by].join(' ').toLowerCase().indexOf(q) > -1;
    });
  }

  /* The line under the section's name (2026-11-13; it was two rows of
     figures over the list): each category sent,
     then at Full Access what waits in the queue, each part only where it
     holds any, what wants a colleague to look in red. The Email tab says
     its own. */
  function sub() {
    var A = window.ADspaceAdmin;
    if (!A || !A.counts) return;
    if (st.tab === 'email') { A.counts('whatsapp', ml.sub || []); return; }
    var d = st.data;
    if (!d) { A.counts('whatsapp', []); return; }
    var c = d.counts || {}, q = d.queue || {}, n = function (v) { return Number(v || 0); };
    /* The month's total is the bar's count, never said twice. */
    var parts = [n(c.utility) ? [n(c.utility), 'utility'] : null,
      n(c.marketing) ? [n(c.marketing), 'marketing'] : null,
      n(c.authentication) ? [n(c.authentication), 'authentication'] : null,
      n(c.copied) ? [n(c.copied), 'copied'] : null];
    if (may('whatsapp', 'manage')) {
      parts.push(n(q.queued) ? [n(q.queued), 'queued'] : null,
        n(q.sending) ? [n(q.sending), 'sending'] : null,
        n(q.failed) ? [n(q.failed), 'failed in the last 7\u00a0days', 'late'] : null,
        n(q.unknown) ? [n(q.unknown), 'not confirmed in the last 7\u00a0days', 'late'] : null);
    }
    A.counts('whatsapp', parts);
  }

  function paintList() {
    var box = $('waList'), S = window.ADspaceState, G = window.ADspaceGroup;
    var d = st.data || {};
    var all = d.items || [];
    var list = shown();
    var filtered = list.length !== all.length;
    sub();
    $('waCount').textContent = !all.length ? '' : filtered ? list.length + ' of ' + all.length : plural(all.length, 'message');
    box.innerHTML = '';
    if (!all.length) {
      /* New message is the bar's; the line offers it no second time
         (2026-10-27, WA-8). */
      S.emptyLine(box, 'No messages.');
      return;
    }
    if (!list.length) {
      S.emptyLine(box, 'No matches.', 'Clear filters', function () {
        $('waFind').value = ''; $('waPurpose').value = ''; $('waStatus').value = '';
        ['waFind', 'waPurpose', 'waStatus'].forEach(function (id) { $(id).dispatchEvent(new Event('change', { bubbles: true })); });
        paintList();
      });
      return;
    }
    /* One month is always chosen in the bar, so the messages are one table
       under the heads, never a card naming the month again (2026-10-22,
       WA-3). */
    var table = G.table('wam-row', ['To', 'Template', 'Sent by', 'Status']);
    G.more(table, list, 30, 'messages', rowOf);
    box.appendChild(table);
  }

  /* A message the queue sent by itself names itself (QR, 7 Dec 2026). */
  function waAuto(x) { return !x.created_by || x.created_by === 'system'; }
  function waKind(x) { return (waAuto(x) && window.ADspaceWords.autoSent('wa_' + x.purpose)) || KIND[x.purpose] || 'Message'; }
  function rowOf(x) {
    if (x.by_hand) return copyRow(x);
    var s = statusOf(x);
    var row = document.createElement('div');
    row.className = 'wam-row';
    row.setAttribute('data-id', x.id);
    /* A failed message leads to its recipient, where the number is put
       right before it is sent again (2026-10-27, WA-10). */
    var to = s[0] !== 'failed' ? ''
      : x.to_kind === 'creator' && may('campaigns.creators', 'view') ? 'creator'
      : x.to_kind === 'contact' && x.client_id && may('clients.contacts', 'view') ? 'contact' : '';
    var open = to ? ' <button class="linkbtn wam-open" type="button" data-open="' + to + '">' + (to === 'creator' ? 'Open creator' : 'Open contacts') +
      window.ADspaceIcons.glyph('chevron', 'ovgo-chev') + '</button>' : '';
    var why = s[0] === 'failed' ? '<small class="wam-why">' + esc(reasonOf(x)) + open + '</small>'
      : s[0] === 'unknown' ? '<small class="wam-why is-unknown">' + esc(SAID['wa-unknown']) + '</small>' : '';
    /* A line of parts, each held whole; on a phone what was sent leads it
       and the number, last, leaves first where the line runs out
       (2026-10-22, WA-4). */
    var parts = function (list) {
      return list.filter(Boolean).map(function (w, i) {
        return i ? '<wbr><span class="wam-part"><span class="wam-sep"> · </span>' + esc(w) + '</span>' : '<span class="wam-part">' + esc(w) + '</span>';
      }).join('');
    };
    row.innerHTML =
      '<span class="wam-to"><b>' + esc(x.to_name || phone(x.to_number)) + '</b>' +
        '<small class="wam-parts">' + parts([waKind(x), whoOf(x), x.to_name ? phone(x.to_number) : '']) + '</small>' + why + '</span>' +
      '<span class="wam-tpl"><span>' + esc(waKind(x)) + '</span>' +
        /* The template's name gives way; its category reads whole (WA-3). */
        '<small class="wam-tplline' + (CATEGORY[x.category] ? ' is-' + x.category : '') + '">' + (x.template ? '<span class="wam-tplname" title="' + esc(x.template) + '">' + esc(tplName(x.template)) + '</span>' : '') +
          (CATEGORY[x.category] ? '<span class="wam-cat">' + (x.template ? '<span class="wam-sep"> · </span>' : '') + esc(CATEGORY[x.category]) + '</span>' : '') + '</small>' + why + '</span>' +
      '<span class="wam-by">' + esc(waAuto(x) ? window.ADspaceWords.autoWho() : x.created_by) + '</span>' +
      '<span class="wam-state"><span class="chip-state ' + s[2] + '">' + esc(s[1]) + '</span>' +
        '<small class="wam-when">' + esc(whenOf(x.sent_at || x.created_at)) + '</small></span>';
    Array.prototype.forEach.call(row.querySelectorAll('[data-open]'), function (b) {
      b.addEventListener('click', function () {
        var br = bridge();
        if (b.getAttribute('data-open') === 'creator') {
          history.replaceState(null, '', '/admin/?s=campaigns&tab=roster');
          if (br.show) br.show('campaigns');
          var f = $('rosterSearch');
          if (f) { f.value = x.to_name || ''; f.dispatchEvent(new Event('input', { bubbles: true })); }
          return;
        }
        history.replaceState(null, '', '/admin/?client=' + encodeURIComponent(x.client_id) + '&tab=account');
        if (br.show) br.show('clients');
      });
    });
    return row;
  }

  /* A message a colleague copied to send on WhatsApp by hand (EVERY SEND
     IN MESSAGES, 2026-12-01): who it was for, what, who copied it, Copied
     and when; a press opens the words as they were copied. Never a
     template, a number or a delivery: the portal did not send it. */
  function copyRow(x) {
    var s = statusOf(x);
    var row = document.createElement('button');
    row.type = 'button';
    row.className = 'wam-row eml-row prow';
    row.setAttribute('data-id', x.id);
    row.setAttribute('aria-label', (KIND[x.purpose] || 'Message') + ' copied for ' + (x.to_name || x.client || 'WhatsApp') + ' by ' + (x.created_by || 'a colleague'));
    var parts = [KIND[x.purpose] || 'Message', x.to_name ? x.client : ''].filter(Boolean).map(function (w, i) {
      return i ? '<wbr><span class="wam-part"><span class="wam-sep"> · </span>' + esc(w) + '</span>' : '<span class="wam-part">' + esc(w) + '</span>';
    }).join('');
    row.innerHTML =
      '<span class="wam-to pr-main"><b>' + esc(x.to_name || x.client || 'WhatsApp') + '</b><small class="wam-parts">' + parts + '</small></span>' +
      '<span class="wam-tpl"><span>' + esc(KIND[x.purpose] || 'Message') + '</span><small class="wam-tplline"><span class="wam-tplname">Sent by hand</span></small></span>' +
      '<span class="wam-by">' + esc(x.created_by || 'Colleague') + '</span>' +
      '<span class="wam-state pr-state"><span class="chip-state ' + s[2] + '">' + esc(s[1]) + '</span></span>' +
      '<small class="wam-when pr-end">' + esc(whenOf(x.created_at)) + '</small>';
    row.addEventListener('click', function () { copyOpen(x, row); });
    return row;
  }
  function copyOpen(x, opener) {
    var fact = function (k, v, raw) { return v ? '<div><dt>' + esc(k) + '</dt><dd>' + (raw ? v : esc(v)) + '</dd></div>' : ''; };
    var rec = x.client_id && x.client && may('clients', 'view') ? '<button class="linkbtn" type="button" data-rec="client">' + esc(x.client) + CHEV + '</button>' : esc(x.client || '');
    emlSheetWire();
    $('emlSheetHead').textContent = KIND[x.purpose] || 'Message';
    $('emlSheetBody').innerHTML =
      '<dl class="ovfacts eml-facts">' +
        fact('Type', KIND[x.purpose] || 'Message') +
        fact('Sent', 'By hand') +
        fact('To', x.to_name) +
        fact('Client', rec, true) +
        fact('Copied by', x.created_by || 'Colleague') +
        fact('Status', '<span class="chip-state is-off">Copied</span>', true) +
        fact('Copied', whenOf(x.created_at)) +
      '</dl>' +
      (x.body ? '<div class="eml-body">' + esc(x.body) + '</div>' : '<p class="emptyline">' + window.ADspaceWords.line.bodyGone + '</p>');
    var rb = $('emlSheetBody').querySelector('[data-rec="client"]');
    if (rb) rb.addEventListener('click', function () {
      window.ADspaceSheet.close();
      history.replaceState(null, '', '/admin/?client=' + encodeURIComponent(x.client_id));
      var br = bridge();
      if (br.show) br.show('clients');
    });
    window.ADspaceSheet.show($('emlSheet'), { opener: opener || null });
  }

  /* ---- Templates (Settings, Templates; Full Access) ------------------------- */
  function paintTemplates() {
    var box = $('waTplList'), S = window.ADspaceState, G = window.ADspaceGroup;
    say($('waTplMsg'), '');
    if (S && S.skeleton) S.skeleton(box, 2);
    known = null;
    Promise.all([read(), metaTemplates()]).then(function (got) {
      var k = got[0], m = got[1];
      if (k.error) { S.failLine(box, 'The templates', said(k.error.message ? k.error : { code: k.error }), paintTemplates); return; }
      if (m.error) say($('waTplMsg'), said(m.error), 'err');
      /* One table, no fold over it (revamp C, 2026-11-04): the sheet is the
         list, its heading the count. */
      box.innerHTML = '';
      var table = G.table('wat-row', ['Purpose', 'On', ''], 'wat-table');
      k.list.filter(function (t) { return purposeOn(t.purpose); }).forEach(function (t) { table.appendChild(tplRow(t, m)); });
      box.appendChild(table);
    });
  }
  function tplRow(t, m) {
    var w = PURPOSE[t.purpose] || [t.purpose, ''];
    var live = t.active && t.name;
    var mine = t.name && (m.list || []).filter(function (x) { return x.name === t.name && x.language === t.lang; })[0];
    var held = !t.name || m.error || Boolean(mine);
    var why = !held ? 'No longer approved by Meta.' : badButton(mine) ? SAID['wa-button-address'] : '';
    var row = document.createElement('div');
    row.className = 'wat-row' + (live ? '' : ' is-off');
    row.setAttribute('data-p', t.purpose);
    row.innerHTML =
      '<span class="wat-name"><b>' + esc(w[0]) + (AUTO[t.purpose] ? ' <span class="chip">Automatic</span>' : '') + '</b>' +
        /* A line of parts wraps between its parts, never inside one
           (ux-audit WA-2, 2026-10-14). */
        '<small>' + (t.name ? [t.name, t.lang, CATEGORY[t.category], plural(t.params, 'variable')].filter(Boolean)
          .map(function (x) { return '<span class="wat-part">' + esc(x) + '</span>'; }).join(' · ') : 'No template') + '</small>' +
        (why ? '<span class="msg warn wat-why">' + esc(why) + '</span>' : '') + '</span>' +
      '<span class="wat-on"><button class="switch" type="button" role="switch" aria-checked="' + (live ? 'true' : 'false') + '"' +
        ' aria-label="' + esc(w[0]) + '" data-a="on"></button></span>' +
      /* The pen alone at every width, the quiet act of a short table in
         Settings (revamp C, 2026-11-04). */
      '<span class="wat-act"><button class="iconbtn" type="button" data-a="edit" aria-label="Edit ' + esc(w[0]) + '" title="Edit">' + PEN + '</button></span>';
    row.querySelector('[data-a="edit"]').addEventListener('click', function () { choose(t, false); });
    row.querySelector('[data-a="on"]').addEventListener('click', function () { flip(t, row, this); });
    return row;
  }
  /* The switch: on or off at the press, put back on a refusal. A purpose
     with no template yet asks for one first, and is turned on with it. */
  function flip(t, row, sw) {
    if (!t.name) { choose(t, true); return; }
    var to = sw.getAttribute('aria-checked') !== 'true';
    sw.setAttribute('aria-checked', to ? 'true' : 'false');
    sw.disabled = true;
    rpc('wa_template_set', { p_purpose: t.purpose, p_name: t.name, p_lang: t.lang, p_params: t.params,
      p_category: t.category || '', p_active: to }).then(function () {
      t.active = to; known = null;
      sw.disabled = false;
      row.classList.toggle('is-off', !to);
      say($('waTplMsg'), 'Saved.', 'ok');
    }).catch(function (e) {
      sw.setAttribute('aria-checked', to ? 'false' : 'true');
      sw.disabled = false;
      say($('waTplMsg'), said(e), 'err');
    });
  }
  /* A purpose's template, chosen from Meta's approved list. */
  function choose(t, turnOn) {
    var w = PURPOSE[t.purpose] || [t.purpose, ''];
    metaTemplates().then(function (m) {
      if (m.error) { say($('waTplMsg'), said(m.error), 'err'); return; }
      /* Only templates this purpose can take are offered (2026-10-20,
         WA-2): the refusals below stay for a template that changed at Meta. */
      var fit = (m.list || []).filter(function (x) {
        return x.supported && (DOC[t.purpose] ? x.header === 'DOCUMENT' : x.header !== 'DOCUMENT') &&
          !x.header_var && x.body_vars.length <= 5 && !(x.button_var && NO_BUTTON[t.purpose]) && !badButton(x) &&
          (t.purpose !== 'overdue' || overdueFits(x));
      });
      if (!fit.length) { say($('waTplMsg'), 'Meta has no approved template to choose.', 'err'); return; }
      var byKey = {};
      fit.forEach(function (x) { byKey[tplKey(x)] = x; });
      var now = t.name ? t.name + '|' + t.lang : '';
      window.ADspaceConfirm.ask({
        title: w[0], body: w[1], go: turnOn ? 'Turn on' : 'Save',
        fields: [{ name: 'tpl', label: 'Template', required: true, value: byKey[now] ? now : '',
          choices: [['', 'Choose a template']].concat(fit.map(function (x) { return [tplKey(x), tplWord(x)]; })) }],
        check: function (v) {
          var x = byKey[v.tpl];
          if (!x) return 'Choose a template.';
          if (DOC[t.purpose] && x.header !== 'DOCUMENT') return 'This template needs a Document header for the PDF.';
          if (!DOC[t.purpose] && x.header === 'DOCUMENT') return 'A template with a Document header sends a report, a quotation or a Letter of Offer.';
          if (x.header_var) return 'The portal cannot fill this template\'s header.';
          if (x.body_vars.length > 5) return SAID['bad-params'];
          if (x.button_var && NO_BUTTON[t.purpose]) return NO_BUTTON[t.purpose];
          if (badButton(x)) return SAID['wa-button-address'];
          if (t.purpose === 'overdue' && !overdueFits(x)) return SAID['wa-overdue-template'];
          return '';
        }
      }, function (v) {
        var x = byKey[v.tpl];
        if (!x) return;
        rpc('wa_template_set', { p_purpose: t.purpose, p_name: x.name, p_lang: x.language, p_params: x.body_vars.length,
          p_category: CATEGORY[x.category] ? x.category : '', p_active: turnOn || Boolean(t.active) }).then(function (d) {
          known = null;
          say($('waTplMsg'), d.same ? 'No change.' : 'Saved.', 'ok');
          paintTemplates();
        }).catch(function (e) { say($('waTplMsg'), said(e), 'err'); });
      });
    });
  }

  /* ======================================================================
     THE COMPOSER: one sheet every record shares
     ====================================================================== */
  var cx = null;   // { o, recips, byVal, tpls, byKey, reports, sending }

  function compose(o) {
    o = o || {};
    var sheet = $('waCompose');
    if (!sheet) return;
    cx = { o: o, recips: [], byVal: {}, tpls: [], byKey: {}, reports: {}, reps: {}, repTpl: '', sending: false };
    say($('waComposeMsg'), '');
    $('waComposeTitle').textContent = o.purpose && o.purpose !== 'message' ? 'Send on WhatsApp' : 'New message';
    $('waTo').innerHTML = '<option value="">Loading…</option>';
    $('waTo').disabled = true;
    $('waTpl').innerHTML = '<option value="">Loading…</option>';
    $('waTpl').disabled = true;
    $('waNumberRow').hidden = true;
    say($('waToNote'), '');
    $('waToNote').hidden = true;
    say($('waTplNote'), '');
    $('waTplNote').hidden = true;
    $('waReportRow').hidden = true;
    $('waFillSec').hidden = true;
    $('waPreviewSec').hidden = true;
    $('waFields').innerHTML = '';
    $('waSend').disabled = false;
    window.ADspaceSheet.show(sheet, { opener: o.opener || null, onClose: o.onClose || null });
    var mine = cx;
    Promise.all([rpc('wa_recipients').catch(function (e) { return { error: e }; }), metaTemplates(), read()]).then(function (got) {
      if (cx !== mine) return;
      fillTo(got[0]);
      fillTemplates(got[1], got[2]);
      pickTo();
    });
  }

  /* A purpose sent to one client's contacts, its main contact first. */
  function forClient(o) {
    return o.purpose === 'report' || o.purpose === 'feedback' || o.purpose === 'approval' || o.purpose === 'representative' ||
      o.purpose === 'overdue' || Boolean(o.doc);
  }
  function fillTo(d) {
    var o = cx.o, sel = $('waTo');
    if (d.error) {
      sel.innerHTML = '<option value="">No recipients</option>';
      say($('waToNote'), said(d.error), 'err');
      $('waToNote').hidden = false;
      return;
    }
    var list = [], narrow = window.matchMedia && window.matchMedia('(max-width: 640px)').matches;
    (modOn('clients') ? d.contacts || [] : []).forEach(function (k) {
      if (forClient(o) && k.client_id !== o.clientId) return;
      if (o.purpose === 'creator') return;
      list.push({ kind: 'contact', id: k.id, name: k.name, client: k.client, client_id: k.client_id, greeting: k.greeting,
        number: k.number, username: k.username, primary: k.is_primary,
        /* On a phone the label keeps what tells two apart, Main contact
           left to the number shown under it (2026-10-20, WA-3). */
        label: k.name + ' · ' + k.client + (k.is_primary && !narrow ? ' · Primary contact' : '') });
    });
    (modOn('campaigns') ? d.creators || [] : []).forEach(function (k) {
      if (forClient(o)) return;
      if (o.purpose === 'creator' && k.id !== o.creatorId) return;
      list.push({ kind: 'creator', id: k.id, name: k.name, client: '', greeting: k.greeting, number: k.number, code: k.code,
        label: k.name + ' · Creator' });
    });
    /* Two recipients read alike are told apart by their number's last four
       (ux-audit WA-3, 2026-10-14). */
    var seen = {};
    list.forEach(function (r) { seen[r.label] = (seen[r.label] || 0) + 1; });
    list.forEach(function (r) {
      if (seen[r.label] > 1 && r.number) r.label += ' · ' + String(r.number).slice(-4);
      /* One who cannot be messaged is listed last and says so (2026-10-22,
         WA-5). */
      if (!r.number) r.label += ' · No number';
    });
    list = list.filter(function (r) { return r.number; }).concat(list.filter(function (r) { return !r.number; }));
    cx.recips = list;
    list.forEach(function (r) { cx.byVal[r.kind + ':' + r.id] = r; });
    /* Opened from a contact's ⋯ (2026-10-31): that contact chosen. */
    var first = o.contactId ? (list.filter(function (r) { return r.kind === 'contact' && r.id === o.contactId; })[0] || null)
      : o.purpose === 'creator' ? list[0]
      : forClient(o) ? (list.filter(function (r) { return r.primary; })[0] || list[0]) : null;
    sel.innerHTML = (first ? '' : '<option value="">Choose a recipient</option>') + list.map(function (r) {
      return '<option value="' + esc(r.kind + ':' + r.id) + '">' + esc(r.label) + '</option>';
    }).join('');
    sel.value = first ? first.kind + ':' + first.id : '';
    sel.disabled = !list.length;
    if (!list.length) {
      sel.innerHTML = '<option value="">No recipients</option>';
      say($('waToNote'), o.purpose === 'creator' ? SAID['no-creator-number'] : 'This client has no contacts. Add one in Contacts.', 'warn');
      $('waToNote').hidden = false;
    }
  }

  function fillTemplates(m, k) {
    var o = cx.o, sel = $('waTpl');
    if (m.error) {
      sel.innerHTML = '<option value="">No templates</option>';
      say($('waTplNote'), said(m.error), 'err');
      $('waTplNote').hidden = false;
      return;
    }
    cx.tpls = (m.list || []).filter(function (t) { return t.supported; });
    cx.tpls.forEach(function (t) { cx.byKey[tplKey(t)] = t; });
    var set = (k.list || []).filter(function (t) { return t.purpose === o.purpose && t.active && t.name; })[0];
    /* The representative's template, so New message knows it when chosen. */
    var repSet = (k.list || []).filter(function (t) { return t.purpose === 'representative' && t.active && t.name; })[0];
    cx.repTpl = repSet ? repSet.name + '|' + repSet.lang : '';
    var pre = set && cx.byKey[set.name + '|' + set.lang] ? set.name + '|' + set.lang : '';
    sel.innerHTML = (pre ? '' : '<option value="">Choose a template</option>') + cx.tpls.map(function (t) {
      return '<option value="' + esc(tplKey(t)) + '">' + esc(tplWord(t)) + '</option>';
    }).join('');
    sel.value = pre;
    sel.disabled = !cx.tpls.length;
    if (!cx.tpls.length) {
      sel.innerHTML = '<option value="">No templates</option>';
      say($('waTplNote'), 'Meta has no approved template the portal can send.', 'warn');
      $('waTplNote').hidden = false;
    }
  }

  function recipient() { return cx && cx.byVal[$('waTo').value] || null; }
  function template() { return cx && cx.byKey[$('waTpl').value] || null; }

  /* The recipient chosen: the number it goes to, or why it cannot. */
  function pickTo() {
    if (!cx) return;
    var r = recipient();
    $('waNumberRow').hidden = !(r && r.number);
    $('waNumber').value = r && r.number ? phone(r.number) : '';
    var why = !r ? '' : r.number ? '' : r.kind === 'creator' ? SAID['no-creator-number'] : r.username ? SAID.username : SAID['no-number'];
    say($('waToNote'), why, 'warn');
    /* The way to add the number, where the colleague reads the client's
       Contacts: the client's Account tab, the sheet shut (WA-5). */
    if (why && r.kind === 'contact' && r.client_id && may('clients.contacts', 'view')) {
      var go = document.createElement('button');
      go.type = 'button'; go.className = 'btn btn-sm btn-quiet ovgo wa-tocontacts';
      go.innerHTML = 'Open contacts' + window.ADspaceIcons.glyph('chevron');
      go.addEventListener('click', function () {
        window.ADspaceSheet.close();
        history.replaceState(null, '', '/admin/?client=' + encodeURIComponent(r.client_id) + '&tab=account');
        var b = bridge();
        if (b.show) b.show('clients');
      });
      $('waToNote').appendChild(document.createTextNode(' '));
      $('waToNote').appendChild(go);
    }
    $('waToNote').hidden = !why;
    /* Send rests while the line above says why (ux-audit WA-8, 2026-10-14). */
    $('waSend').disabled = Boolean(why);
    pickTemplate(true);
  }

  /* The template chosen: its report, its variables prefilled from the
     recipient's record, and the message as it will read. A field already
     typed in keeps what was typed. */
  function pickTemplate(keep) {
    if (!cx) return;
    var t = template(), r = recipient();
    var box = $('waFields');
    var typed = {};
    if (keep) Array.prototype.forEach.call(box.querySelectorAll('[data-var]'), function (f) {
      if (f.getAttribute('data-typed') === '1') typed[f.getAttribute('data-var')] = f.value;
    });
    $('waPreviewSec').hidden = !t;
    /* A template whose button can never be filled says so as it is chosen,
       and Send rests (2026-10-22). */
    var note = $('waTplNote');
    if (badButton(t)) { say(note, SAID['wa-button-address'], 'warn'); note.hidden = false; note.setAttribute('data-btn', '1'); }
    else if (note.getAttribute('data-btn')) { say(note, ''); note.hidden = true; note.removeAttribute('data-btn'); }
    if (!cx.sending) $('waSend').disabled = badButton(t) || Boolean(r && !r.number);
    if (!t) { box.innerHTML = ''; $('waFillSec').hidden = true; $('waReportRow').hidden = true; return; }
    /* The representative is the database's: the lead's Sales by, read once
       a contact, or why it cannot be named. */
    if (!introducing(r) && $('waToNote').getAttribute('data-rep')) {
      $('waToNote').removeAttribute('data-rep');
      say($('waToNote'), ''); $('waToNote').hidden = true;
      if (!cx.sending) $('waSend').disabled = badButton(t) || Boolean(r && !r.number);
    }
    if (introducing(r)) {
      var rp = cx.reps[r.id];
      if (!rp) {
        var mine = cx;
        cx.reps[r.id] = { loading: true };
        rpc('wa_compose_prepare', { p_to_kind: 'contact', p_to: r.id, p_purpose: 'representative', p_ref: null })
          .then(function (d) { return { rep: d.rep || '', code: d.code || '' }; })
          .catch(function (e) { return { error: e && e.code || 'wa-failed' }; })
          .then(function (got) { if (cx !== mine) return; cx.reps[r.id] = got; pickTemplate(true); });
      } else if (rp.error) {
        say($('waToNote'), said(rp.error), 'warn');
        $('waToNote').hidden = false;
        $('waToNote').setAttribute('data-rep', '1');
        if (!cx.sending) $('waSend').disabled = true;
      }
    }
    var isDoc = t.header === 'DOCUMENT';
    $('waReportRow').hidden = !isDoc || !r || r.kind !== 'contact';
    /* A quotation or a letter the composer was opened on is the one
       document: a fact read, never a select of one. */
    var given = cx.o.doc;
    $('waReportLabel').textContent = given ? KIND[cx.o.purpose] : 'Report';
    $('waReport').hidden = Boolean(given);
    $('waDocOne').hidden = !given;
    $('waDocOne').value = given ? given.title : '';
    $('waReportLabel').classList.toggle('is-req', !given);
    var fields = [];
    if (t.header_var) fields.push(['h:' + t.header_var, 'Header']);
    t.body_vars.forEach(function (v) { fields.push(['b:' + v, /^\d+$/.test(v) ? numbered(v, t, r) : human(v)]); });
    if (t.button_var) fields.push(['u:' + t.button_var.name, 'Link button']);
    $('waFillSec').hidden = !fields.length;
    /* The link button is the record's: shown, never typed. */
    box.innerHTML = fields.map(function (f, i) {
      return '<div class="row"><div><label class="field-label" for="waVar' + i + '">' + esc(f[1]) + '</label>' +
        (f[0].charAt(0) === 'u' || (f[0].charAt(0) === 'b' && reminding(r) && overdueSlot(f[0].slice(2), t.body_vars))
          ? '<input class="input readfield" id="waVar' + i + '" readonly data-nodraft data-var="' + esc(f[0]) + '">'
          : '<textarea class="input" id="waVar' + i + '" rows="1" data-oneline data-nodraft aria-required="true" data-var="' + esc(f[0]) + '"></textarea>') +
        '</div></div>';
    }).join('');
    Array.prototype.forEach.call(box.querySelectorAll('[data-var]'), function (f) {
      var key = f.getAttribute('data-var');
      if (key.charAt(0) === 'u' || f.readOnly) { f.value = prefill(key, t, r); return; }
      if (Object.prototype.hasOwnProperty.call(typed, key)) { f.value = typed[key]; f.setAttribute('data-typed', '1'); }
      else f.value = prefill(key, t, r);
      f.addEventListener('input', function () { f.setAttribute('data-typed', '1'); preview(); });
    });
    if (isDoc && r && r.kind === 'contact' && !given) loadReports(r.client_id);
    else preview();
  }
  /* A representative to a lead: opened for it, or its template chosen in
     New message for a client contact. */
  function introducing(r) {
    return Boolean(cx && r && r.kind === 'contact' && (cx.o.purpose === 'representative' ||
      (cx.o.purpose === 'message' && cx.repTpl && template() && tplKey(template()) === cx.repTpl)));
  }
  function repOf(r) { var x = cx && r && cx.reps[r.id]; return x && !x.error && !x.loading ? x : null; }
  /* The approval reminder's own client: what waits and its link fill in. */
  function approving(r) { return Boolean(cx && cx.o.purpose === 'approval' && r && r.kind === 'contact' && r.client_id === cx.o.clientId); }
  /* A numbered variable is named for what `prefill` puts in it, so the
     field says what it is without reading the preview (ux-audit WA-1,
     2026-10-14); one the page does not fill keeps its number. */
  function numbered(v, t, r) {
    if (!r) return 'Variable ' + v;
    var doc = t.header === 'DOCUMENT' && r.kind === 'contact';
    if (v === '1') return 'Greeting';
    if (v === '2') return r.kind === 'creator' ? 'Campaign' : 'Client';
    if (v === '3' && doc) return cx.o.doc ? 'Reference' : 'Report';
    if (v === '3' && approving(r)) return 'Pending item';
    if (v === '4' && approving(r)) return 'Link';
    if (v === '3' && introducing(r)) return 'Representative';
    if (v === '3' && reminding(r)) return 'Invoices';
    if (v === '4' && reminding(r)) return 'Amount overdue';
    return 'Variable ' + v;
  }
  /* An overdue reminder to its own client: the invoices and the amount are
     Bukku's, read again by wa-send at Send; shown here, never typed. */
  function reminding(r) { return Boolean(cx && cx.o.purpose === 'overdue' && r && r.kind === 'contact' && r.client_id === cx.o.clientId); }
  /* Where a template takes them, as wa-send reads it (`overdueSlots`): a
     named variable by its name, else the third and the fourth. */
  function overdueSlot(v, vars) {
    var named = (vars || []).some(function (x) { return !/^\d+$/.test(x); });
    if (named) return /invoice/i.test(v) ? 'invoices' : /amount|total|balance|outstanding/i.test(v) ? 'amount' : '';
    return v === '3' ? 'invoices' : v === '4' ? 'amount' : '';
  }
  function overdueFits(x) {
    var got = {};
    (x.body_vars || []).forEach(function (v) { var k = overdueSlot(v, x.body_vars); if (k) got[k] = true; });
    return Boolean(got.invoices && got.amount);
  }
  function human(v) { var s = String(v).replace(/_/g, ' ').trim(); return s.charAt(0).toUpperCase() + s.slice(1); }
  /* What a variable is filled with, from what the record holds: the
     greeting first, then the client (a creator's campaign), then a report's
     title; a named variable by its name. */
  function prefill(key, t, r) {
    if (!r) return '';
    var o = cx.o, kind = key.charAt(0), v = key.slice(2), low = v.toLowerCase();
    var rep = reportWord();
    /* A link button's variable: a creator's code; on the approval
       reminder, the link to approve past the button's own fixed base
       (`https://{portal}/{{1}}` takes `review/?k=…` or
       `creators/?k=…`). */
    if (kind === 'u') {
      if (approving(r)) {
        var base = String((t.button_var && t.button_var.url) || '').split('{{')[0];
        var link = String(o.link || '');
        return base && link.indexOf(base) === 0 ? link.slice(base.length) : '';
      }
      if (introducing(r)) return (repOf(r) || {}).code || '';
      return r.kind === 'creator' ? (r.code || '') : '';
    }
    if (kind === 'h') return '';
    if (reminding(r) && overdueSlot(v, t.body_vars)) return o.overdue ? String(o.overdue[overdueSlot(v, t.body_vars)] || '') : '';
    if (/^\d+$/.test(v)) {
      if (v === '1') return r.greeting || r.name || '';
      if (v === '2') return r.kind === 'creator' ? (o.campaign || '') : (rep ? rep.client : r.client) || '';
      if (v === '3') return rep ? rep.title : approving(r) ? (o.what || '') : introducing(r) ? ((repOf(r) || {}).rep || '') : '';
      if (v === '4') return approving(r) ? (o.link || '') : '';
      return '';
    }
    if (approving(r) && /link|url|approve/.test(low)) return o.link || '';
    if (introducing(r) && /rep|sales|person|staff|colleague/.test(low)) return (repOf(r) || {}).rep || '';
    if (approving(r) && /what|item|waiting|set|draft|content/.test(low)) return o.what || '';
    if (/campaign|job|booking/.test(low)) return r.kind === 'creator' ? (o.campaign || '') : '';
    if (/report|period|month|ref|quot|letter|offer|document/.test(low)) return rep ? rep.title : '';
    if (/client|brand|company|business/.test(low)) return r.kind === 'contact' ? ((rep ? rep.client : r.client) || '') : '';
    if (/name|greet|salut|contact|recipient|creator/.test(low)) return r.greeting || r.name || '';
    return '';
  }

  /* A published report of the recipient's client, newest first. */
  function loadReports(clientId) {
    var sel = $('waReport');
    if (!modOn('reports')) { cx.reports[clientId] = { list: [] }; fillReports(clientId); return; }
    if (cx.reports[clientId]) { fillReports(clientId); return; }
    sel.innerHTML = '<option value="">Loading…</option>';
    sel.disabled = true;
    var mine = cx;
    /* A report is named in its script's words (js/smreport.js), fetched
       with the list where this visit has not yet (ON DEMAND, 2026-11-22). */
    Promise.all([db().from('sm_reports').select('id, client_id, kind, title, period_start, period_end, brand_id, brand_name, status, sent_on')
      .eq('client_id', clientId).eq('status', 'published').order('period_end', { ascending: false }),
      fetched(['smreport'])]).then(function (both) {
        var r = both[0];
        if (cx !== mine) return;
        cx.reports[clientId] = r.error ? { error: r.error } : { list: r.data || [] };
        fillReports(clientId);
      });
  }
  function reportTitle(r) {
    var SM = window.ADspaceSmReport;
    var title = SM && SM.titleOf ? SM.titleOf(r) : (r.title || 'Report');
    var when = SM && SM.periodWord ? SM.periodWord(r.period_start, r.period_end) : '';
    return title + (when ? ', ' + when : '');
  }
  function fillReports(clientId) {
    var sel = $('waReport'), got = cx.reports[clientId] || {};
    if (got.error) {
      sel.innerHTML = '<option value="">No reports</option>';
      sel.disabled = true;
      say($('waTplNote'), 'The reports could not be loaded.', 'err');
      $('waTplNote').hidden = false;
      preview();
      return;
    }
    var list = got.list || [];
    sel.innerHTML = list.length ? list.map(function (r) {
      return '<option value="' + esc(r.id) + '">' + esc(reportTitle(r)) + '</option>';
    }).join('') : '<option value="">No published reports</option>';
    sel.disabled = !list.length;
    var want = cx.o.reportId && list.some(function (r) { return r.id === cx.o.reportId; }) ? cx.o.reportId : (list[0] && list[0].id) || '';
    sel.value = want;
    refill();
  }
  function reportWord() {
    var r = recipient(), t = template();
    if (!cx || !r || r.kind !== 'contact' || !t || t.header !== 'DOCUMENT') return null;
    if (cx.o.doc) return { id: cx.o.doc.id, title: cx.o.doc.title, client: r.client, doc: cx.o.doc };
    var got = cx.reports[r.client_id] || {};
    var rep = (got.list || []).filter(function (x) { return x.id === $('waReport').value; })[0];
    if (!rep) return null;
    return { id: rep.id, row: rep, title: reportTitle(rep), client: rep.brand_id && rep.brand_name ? rep.brand_name : r.client };
  }
  /* A report changed: the variables nobody typed follow it. */
  function refill() {
    var t = template(), r = recipient();
    Array.prototype.forEach.call($('waFields').querySelectorAll('[data-var]'), function (f) {
      if (f.getAttribute('data-typed') !== '1') f.value = prefill(f.getAttribute('data-var'), t, r);
    });
    preview();
  }

  function valueOf(key) {
    var f = $('waFields').querySelector('[data-var="' + key + '"]');
    return f ? String(f.value || '').trim() : '';
  }
  /* The message as it will read: the header, the body with each variable
     in its place, the footer and the buttons. */
  function preview() {
    var t = template(), box = $('waPreview');
    if (!t) { box.innerHTML = ''; return; }
    var fill = function (text, kind) {
      return esc(text).replace(/\{\{\s*([A-Za-z0-9_]+)\s*\}\}/g, function (m, v) {
        var got = valueOf(kind + ':' + v);
        return got ? '<b class="wa-fill">' + esc(got) + '</b>' : '<span class="wa-gap">' + esc(m) + '</span>';
      });
    };
    var rep = reportWord();
    var head = t.header === 'DOCUMENT'
      ? '<p class="wa-doc">' + FILE + '<span>' + esc(rep ? (rep.doc ? rep.doc.title : reportTitle(rep.row)) : 'No report chosen') + '</span></p>'
      : t.header === 'TEXT' ? '<p class="wa-head">' + fill(t.header_text, 'h') + '</p>' : '';
    var buttons = (t.buttons || []).map(function (b, i) {
      var url = t.button_var && t.button_var.index === i ? fill(b.url || '', 'u') : esc(b.url || '');
      return '<li><span>' + esc(b.text) + '</span>' + (url ? '<small>' + url + '</small>' : '') + '</li>';
    }).join('');
    box.innerHTML = head + '<p class="wa-body">' + fill(t.body, 'b') + '</p>' +
      (t.footer ? '<p class="wa-foot">' + esc(t.footer) + '</p>' : '') +
      (buttons ? '<ul class="wa-btns">' + buttons + '</ul>' : '');
  }

  function toB64(blob) {
    return new Promise(function (ok, bad) {
      var fr = new FileReader();
      fr.onload = function () { ok(String(fr.result).replace(/^data:[^,]*,/, '')); };
      fr.onerror = function () { bad({ code: 'bad-file' }); };
      fr.readAsDataURL(blob);
    });
  }

  /* Send: what is missing is named, then asked first, naming who receives
     it and what Meta charges it as. */
  function send() {
    if (!cx || cx.sending) return;
    var o = cx.o, r = recipient(), t = template(), m = $('waComposeMsg');
    if (!r) { say(m, 'Choose a recipient.', 'err'); return; }
    if (!r.number) { say(m, r.kind === 'creator' ? SAID['no-creator-number'] : r.username ? SAID.username : SAID['no-number'], 'err'); return; }
    if (!t) { say(m, 'Choose a template.', 'err'); return; }
    var isDoc = t.header === 'DOCUMENT';
    var rep = reportWord();
    if (isDoc && r.kind !== 'contact') { say(m, 'A template with a Document header goes to a client contact. Choose a client contact.', 'err'); return; }
    if (isDoc && !rep) { say(m, 'Choose a report.', 'err'); return; }
    /* A document the composer was not opened on is a report; one it was
       opened on is that quotation or letter, sent under its own purpose. */
    var docOf = isDoc && rep.doc ? o.purpose : isDoc ? 'report' : null;
    if (badButton(t)) { say(m, SAID['wa-button-address'], 'err'); return; }
    var link = $('waFields').querySelector('[data-var^="u:"]');
    if (link && !String(link.value || '').trim()) { say(m, SAID['wa-no-link'], 'err'); return; }
    var empty = Array.prototype.filter.call($('waFields').querySelectorAll('[data-var]'), function (f) { return !String(f.value || '').trim(); })[0];
    if (empty) {
      var lab = $('waFields').querySelector('label[for="' + empty.id + '"]');
      say(m, 'Fill in ' + (lab ? lab.textContent : 'every variable') + '.', 'err');
      empty.focus();
      return;
    }
    if (introducing(r) && !repOf(r)) { say(m, said((cx.reps[r.id] || {}).error || 'wa-failed'), 'err'); return; }
    var purpose = introducing(r) ? 'representative' : docOf || ((o.purpose === 'feedback' || approving(r) || reminding(r) || (o.purpose === 'creator' && r.kind === 'creator' && r.id === o.creatorId)) ? o.purpose : 'message');
    if (!maySend(purpose)) { say(m, SAID.denied, 'err'); return; }
    var ref = DOC[purpose] ? rep.id : purpose === 'creator' ? o.optionId : purpose === 'approval' ? o.ref : purpose === 'overdue' ? o.clientId : null;
    var values = {}, header = '';
    Array.prototype.forEach.call($('waFields').querySelectorAll('[data-var]'), function (f) {
      var key = f.getAttribute('data-var'), v = String(f.value || '').trim();
      if (key.charAt(0) === 'b') values[key.slice(2)] = v;
      else if (key.charAt(0) === 'h') header = v;
    });
    var cat = CATEGORY[t.category] || 'template';
    var costLine = 'Meta charges it in the ' + cat + ' category.';
    /* Sent recently (2026-10-14; the user: "so no duplicate would be
       repeated sent"): the same message to the same person about the same
       record within `wa_repeat_hours` (24, a Business setting) asks again
       in warn, naming who sent it and when; `wa-send` refuses it unless
       the second question was answered (`again`). */
    var ask = function (rec) {
      if (rec) { window.ADspaceConfirm.dup(recentDup(rec, r, costLine), function () { go(true); }); return; }
      window.ADspaceConfirm.ask({
        title: 'Send on WhatsApp?', go: 'Send',
        body: 'The message will be sent to ' + r.name + (r.kind === 'contact' && r.client ? ' of ' + r.client : '') + ' on ' + phone(r.number) +
          '. ' + costLine
      }, function () { go(Boolean(rec)); });
    };
    var go = function (again) {
      cx.sending = true;
      $('waSend').disabled = true;
      say(m, isDoc ? 'Attaching the PDF…' : 'Sending…');
      var mine = cx;
      var pdf = isDoc && rep.doc
        ? Promise.resolve().then(function () { return rep.doc.file(); })
          .then(function (f) { return toB64(f.blob).then(function (b) { return { b64: b, name: f.name }; }); })
        : isDoc
        ? fetched(['reports']).then(function () {
            return window.ADspaceReports && window.ADspaceReports.keptPdf
              ? window.ADspaceReports.keptPdf(rep.id) : Promise.reject({ code: 'bad-file' });
          })
          .then(function (f) { return toB64(f.blob).then(function (b) { return { b64: b, name: f.name }; }); })
        : Promise.resolve(null);
      pdf.then(function (file) {
        if (file) say(m, 'Sending…');
        return invoke({ action: 'compose', to_kind: r.kind, to_id: r.id, purpose: purpose, ref: ref,
          template: { name: t.name, language: t.language }, values: values, header_value: header,
          pdf: file ? file.b64 : undefined, filename: file ? file.name : undefined, again: again || undefined,
          overdue: purpose === 'overdue' ? { contact: o.overdue.contact, invoices: o.overdue.ids } : undefined });
      }).then(function (d) {
        if (cx !== mine) return;
        cx.sending = false;
        var line = 'Sent on WhatsApp to ' + (d.to || r.name) + '.';
        var done = { to: d.to || r.name, purpose: purpose, reportId: purpose === 'report' ? rep.id : null,
          paid: d.paid, voided: d.voided, not_due: d.not_due };
        window.ADspaceSheet.close();
        if (o.onSent) o.onSent(done, line);
        else say($('waListMsg'), line, 'ok');
        if ($('sectionWhatsApp') && !$('sectionWhatsApp').hidden) load();
      }).catch(function (e) {
        if (cx !== mine) return;
        cx.sending = false;
        $('waSend').disabled = false;
        /* Sent by somebody else while this one was asked: the question
           again, never a second message unasked. */
        if (e && e.code === 'recent' && e.recent) { say(m, ''); ask(e.recent); return; }
        /* A refusal the function named, else the report's file that could
           not be read. */
        say(m, said(e && e.code && !e.message ? e : { code: 'bad-file' }), 'err');
      });
    };
    db().rpc('wa_sent_recently', { p_to_kind: r.kind, p_to: r.id, p_purpose: purpose, p_ref: ref, p_template: t.name })
      .then(function (res) { var d = res && res.data; return d && d.recent ? d : null; })
      .catch(function () { return null; })
      .then(function (rec) { if (cx && cx.o === o && !cx.sending) ask(rec); });
  }
  /* The message sent before, asked as a possible duplicate: who sent it
     (the queue's own is Automatic), when and to whom. A queued one is
     waiting to send; one Not confirmed may already have been delivered
     (2026-10-17, the review's finding 11). */
  function recentDup(rec, r, note) {
    return { what: 'This message', at: rec.at, by: rec.by, auto: !rec.by, to: rec.to || r.name, note: note,
      did: rec.state === 'sent' || rec.state === 'unknown' ? 'was sent on WhatsApp' : 'was not yet sent on WhatsApp',
      after: rec.state === 'unknown' ? 'It was not confirmed and may already have been delivered.' : '' };
  }

  function wireComposer() {
    if (!$('waCompose') || $('waCompose').__wired) return;
    $('waCompose').__wired = true;
    $('waTo').addEventListener('change', pickTo);
    $('waTpl').addEventListener('change', function () { pickTemplate(false); });
    $('waReport').addEventListener('change', refill);
    $('waSend').addEventListener('click', send);
    $('waComposeCancel').addEventListener('click', function () { window.ADspaceSheet.close(); });
    $('waComposeClose').addEventListener('click', function () { window.ADspaceSheet.close(); });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', wireComposer);
  else wireComposer();

  /* Settings, Templates: WhatsApp templates opens the one list of them
     (2026-10-29, the user: every template in one place). */
  var tplWired = false;
  function manage(opener) {
    if (!tplWired) {
      tplWired = true;
      var shut = function () { window.ADspaceSheet.close(); };
      $('waTplClose').addEventListener('click', shut);
    }
    window.ADspaceSheet.show($('waTplSheet'), { opener: opener || null });
    paintTemplates();
  }

  /* ---- New email (2026-11-04, NEW EMAIL) -----------------------------------
     A colleague's own email from Messages, Email: To and Copy a client's
     contacts and finance email, a supplier's email and finance email, or an
     address typed; the words a saved template's for that audience or written
     here; one file optional. Sent by supplier-mail's manual branch, which the
     database holds to the record's own addresses and files first. */
  var ne = { parties: null, tpls: [], opts: [], file: null, key: '', busy: false, wired: false, lastTpl: null, seq: 0 };
  var NE_SAID = {
    'send-off': window.ADspaceWords.line.emailSendOff,
    'bad-recipient': 'That address is no longer listed for this client or supplier. Choose another address.',
    'bad-copy': 'Choose up to five addresses to copy, other than the recipient.',
    'bad-email': 'Enter a valid email address.',
    'bad-subject': window.ADspaceWords.line.subject,
    'bad-body': window.ADspaceWords.line.message,
    'bad-file': 'The file could not be attached. Attach a PDF, a picture, or a Word, Excel, PowerPoint or CSV file.',
    'too-big': 'The file is over 10 MB. Attach a smaller file.',
    'too-many': 'You have reached the limit of 100 emails in 24 hours. Please try again later.',
    again: 'This email has already been sent. Refresh the page to see it under Email.',
    'bad-template': 'That template no longer exists. Choose another.',
    'mail-not-set-up': window.ADspaceWords.line.mailOff,
    'not-sent': 'Not sent. The email service did not accept the email. Please try again later.',
    'not-confirmed': 'Not confirmed. Check the Email tab before sending it again.',
    'not-found': 'This client or supplier no longer exists.',
    'bad-name': 'Enter a name of 2 to 80 characters.',
    taken: 'A template with this name already exists.'
  };
  var NE_EXT = /\.(pdf|png|jpe?g|webp|docx?|xlsx?|pptx?|csv)$/i;
  /* A key filed before whose email was never confirmed reads as not
     confirmed, never as sent (audit 2026-11-04). */
  function neSaid(e) {
    var c = (e && (e.code || e.error)) || e;
    if (c === 'unknown-field') return window.ADspaceWords.line.unknownField(e.field, e.fields);
    if (c === 'again' && e && /^(sending|unknown|failed)$/.test(String(e.status || ''))) return NE_SAID['not-confirmed'];
    return NE_SAID[c] || said(e);
  }
  function neMsg(t, tone) { $('nemMsg').textContent = t || ''; $('nemMsg').className = 'msg' + (tone ? ' ' + tone : ''); }
  function neKey() {
    var a = new Uint8Array(12);
    (window.crypto || window.msCrypto).getRandomValues(a);
    return Array.prototype.map.call(a, function (b) { return ('0' + b.toString(16)).slice(-2); }).join('');
  }
  function neWord(o) { var w = o.finance ? 'Finance email' : o.name; return w ? w + ' · ' + o.email : o.email; }
  function neSeg(id) { var el = $(id); if (el) el.dispatchEvent(new Event('change', { bubbles: true })); }
  /* `pre` opens it filled: a contact's Send email (its client and address),
     or Send again on an email in the log (every word as it went). */
  function newEmail(opener, pre) {
    neWire();
    pre = pre || {};
    ne.key = neKey(); ne.file = null; ne.opts = []; ne.busy = false; ne.lastTpl = null; ne.parties = null;
    ne.pre = pre.party || pre.to ? { party: pre.party || '', to: pre.to || '', ccs: pre.ccs || [] } : null;
    /* A party whose module is off is no choice (MODULES, part B). */
    var audOn = { client: modOn('clients'), supplier: modOn('suppliers'), other: true };
    Array.prototype.forEach.call($('nemFor').options, function (o) { o.hidden = !audOn[o.value]; });
    $('nemFor').value = audOn[pre.audience] ? pre.audience : audOn.client ? 'client' : audOn.supplier ? 'supplier' : 'other';
    $('nemSubject').value = pre.subject || ''; $('nemBody').value = pre.body || '';
    $('nemToTyped').value = pre.audience === 'other' ? pre.to || '' : '';
    $('nemCcTyped').value = pre.audience === 'other' && pre.ccs && pre.ccs[0] ? pre.ccs[0] : '';
    $('nemFile').value = '';
    neMsg(''); $('nemToNote').hidden = true;
    $('nemView').innerHTML = ''; $('nemViewSec').hidden = true;
    $('nemSend').disabled = false;
    neFile();
    neFor();
    window.ADspaceSheet.show($('nemSheet'), { opener: opener || null });
    neSeg('nemFor');
    Promise.all([rpc('email_parties'), rpc('email_templates_list')]).then(function (r) {
      ne.parties = r[0]; ne.tpls = r[1].rows || [];
      neFor();
    }).catch(function (e) { neMsg(neSaid(e), 'err'); });
  }
  function neFor() {
    var aud = $('nemFor').value, other = aud === 'other';
    $('nemPartyRow').hidden = other; $('nemToRow').hidden = other; $('nemTypedRow').hidden = !other;
    if (other) $('nemCcRow').hidden = true;
    $('nemPartyLabel').textContent = aud === 'supplier' ? 'Supplier' : 'Client';
    var list = !ne.parties ? null : aud === 'supplier' ? ne.parties.suppliers || [] : ne.parties.clients || [];
    var keep = $('nemParty').value;
    $('nemParty').innerHTML = !list ? '<option value="">Loading…</option>'
      : '<option value="">' + (aud === 'supplier' ? 'Choose a supplier' : 'Choose a client') + '</option>' +
        list.map(function (x) { return '<option value="' + esc(x.id) + '">' + esc((x.code ? x.code + ' · ' : '') + x.name) + '</option>'; }).join('');
    $('nemParty').disabled = !list;
    if (list && ne.pre && ne.pre.party) keep = ne.pre.party;
    if (list && list.some(function (x) { return x.id === keep; })) $('nemParty').value = keep;
    var tpls = (ne.tpls || []).filter(function (t) { return (other || t.audience === aud) && modOn(t.audience === 'supplier' ? 'suppliers' : 'clients'); });
    var group = function (a, w) {
      var g = tpls.filter(function (t) { return t.audience === a; });
      return g.length ? (other ? '<optgroup label="' + w + '">' : '') + g.map(function (t) {
        return '<option value="' + esc(t.id) + '">' + esc(t.name) + '</option>'; }).join('') + (other ? '</optgroup>' : '') : '';
    };
    var was = $('nemTpl').value;
    $('nemTpl').innerHTML = '<option value="">No template</option>' + group('client', 'Clients') + group('supplier', 'Suppliers');
    $('nemTpl').value = tpls.some(function (t) { return t.id === was; }) ? was : '';
    if ($('nemTpl').value !== was) neTpl();
    neRecipients();
  }
  function neRecipients() {
    var aud = $('nemFor').value, id = $('nemParty').value, seq = ++ne.seq;
    ne.opts = [];
    if (aud === 'other') return;
    var paint = function (note) {
      $('nemTo').innerHTML = ne.opts.length ? ne.opts.map(function (o) { return '<option value="' + esc(o.email) + '">' + esc(neWord(o)) + '</option>'; }).join('')
        : '<option value="">' + esc(note) + '</option>';
      $('nemTo').disabled = !ne.opts.length;
      neCc();
      nePaint();
    };
    if (!id) { paint(aud === 'supplier' ? 'Choose a supplier first' : 'Choose a client first'); return; }
    paint('Loading…');
    rpc('email_recipients', aud === 'supplier' ? { p_client: null, p_supplier: id } : { p_client: id, p_supplier: null }).then(function (d) {
      if (seq !== ne.seq) return;
      ne.opts = d.options || [];
      paint('No email address held');
      /* Opened filled: the address and copies it was given, where this
         record still holds them. */
      var pr = ne.pre;
      if (pr && pr.party === id) {
        ne.pre = null;
        if (pr.to && ne.opts.some(function (o) { return o.email.toLowerCase() === pr.to.toLowerCase(); })) {
          $('nemTo').value = ne.opts.filter(function (o) { return o.email.toLowerCase() === pr.to.toLowerCase(); })[0].email;
          neCc();
        } else if (pr.to && ne.opts.length) {
          /* Sent again to an address the record no longer holds: no other
             address is taken in its place unasked (review 2026-11-04). */
          $('nemTo').insertAdjacentHTML('afterbegin', '<option value="" selected>Choose an address</option>');
          $('nemTo').value = '';
          neCc();
          $('nemToNote').textContent = pr.to + ' is no longer listed for this ' + (aud === 'supplier' ? 'supplier' : 'client') + '. Choose another address.';
          $('nemToNote').hidden = false;
        }
        Array.prototype.forEach.call($('nemCc').querySelectorAll('input'), function (b) {
          if ((pr.ccs || []).some(function (e) { return e.toLowerCase() === b.value.toLowerCase(); })) b.checked = true;
        });
        neCcCap();
      }
    }).catch(function (e) { if (seq !== ne.seq) return; paint('Could not load addresses'); neMsg(neSaid(e), 'err'); });
  }
  function neCc() {
    var to = String($('nemTo').value || '').toLowerCase();
    var had = {};
    Array.prototype.forEach.call($('nemCc').querySelectorAll('input:checked'), function (b) { had[b.value.toLowerCase()] = 1; });
    var rest = ne.opts.filter(function (o) { return o.email.toLowerCase() !== to; });
    $('nemCcRow').hidden = !rest.length;
    $('nemCc').innerHTML = rest.map(function (o) {
      return '<label class="tickline"><input type="checkbox" value="' + esc(o.email) + '"' + (had[o.email.toLowerCase()] ? ' checked' : '') + '> ' + esc(neWord(o)) + '</label>';
    }).join('');
    neCcCap();
  }
  function neCcCap() {
    var boxes = $('nemCc').querySelectorAll('input'), on = $('nemCc').querySelectorAll('input:checked').length;
    Array.prototype.forEach.call(boxes, function (b) { b.disabled = !b.checked && on >= 5; });
  }
  /* A template fills the subject and the message; No template clears
     them only while they still hold the last template's words. */
  function neTpl() {
    var t = (ne.tpls || []).filter(function (x) { return x.id === $('nemTpl').value; })[0] || null;
    var last = ne.lastTpl;
    var untouched = !last || ($('nemSubject').value === last.subject && $('nemBody').value === last.body);
    if (t) { $('nemSubject').value = t.subject; $('nemBody').value = t.body; }
    else if (untouched && last) { $('nemSubject').value = ''; $('nemBody').value = ''; }
    ne.lastTpl = t;
    nePaint();
  }
  function neFile() {
    $('nemFileName').textContent = ne.file ? ne.file.name : 'None';
    $('nemFileOff').hidden = !ne.file;
    $('nemFilePick').hidden = !!ne.file;
  }
  /* The email as it will go, before Send (PREVIEW BEFORE SEND,
     2026-12-06): supplier-mail's own fields, words and renderer, nothing
     filed and no key spent; drawn once the client or supplier is chosen
     and there is a subject or a message. */
  function nePaint() {
    var aud = $('nemFor').value, party = aud === 'other' ? null : $('nemParty').value;
    var has = (aud === 'other' || party) && (String($('nemSubject').value || '').trim() || String($('nemBody').value || '').trim());
    $('nemViewSec').hidden = !has;
    if (!has) { $('nemView').innerHTML = ''; return; }
    window.ADspaceMailView.soon($('nemView'), function () {
      return { fn: 'supplier-mail', body: { manual: true, audience: aud, client: aud === 'client' ? party || null : null,
        supplier: aud === 'supplier' ? party || null : null, to: aud === 'other' ? String($('nemToTyped').value || '').trim() : $('nemTo').value,
        subject: String($('nemSubject').value || '').trim(), body: String($('nemBody').value || '').trim() } };
    }, function (code) { return NE_SAID[code] || ''; });
  }
  function neSend() {
    if (ne.busy) return;
    var aud = $('nemFor').value, W = window.ADspaceWords;
    var to, ccs, party = aud === 'other' ? null : $('nemParty').value;
    if (aud === 'other') {
      to = String($('nemToTyped').value || '').trim();
      var cc = String($('nemCcTyped').value || '').trim();
      if (!(W && W.emailOk ? W.emailOk(to) : /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(to))) { neMsg(NE_SAID['bad-email'], 'err'); $('nemToTyped').focus(); return; }
      if (cc && !(W && W.emailOk ? W.emailOk(cc) : /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(cc))) { neMsg(NE_SAID['bad-email'], 'err'); $('nemCcTyped').focus(); return; }
      ccs = cc ? [cc] : [];
    } else {
      if (!party) { neMsg(aud === 'supplier' ? 'Choose a supplier.' : 'Choose a client.', 'err'); $('nemParty').focus(); return; }
      to = $('nemTo').value;
      if (!to && ne.opts.length) { neMsg('Choose an address.', 'err'); $('nemTo').focus(); return; }
      if (!to) { neMsg(aud === 'supplier' ? 'This supplier has no email address. Add one to the supplier first.' : 'This client has no email address. Add one to its contacts first.', 'err'); return; }
      ccs = Array.prototype.map.call($('nemCc').querySelectorAll('input:checked'), function (b) { return b.value; });
    }
    var subject = String($('nemSubject').value || '').trim(), body = String($('nemBody').value || '').trim();
    if (subject.length < 2) { neMsg('Enter a subject.', 'err'); $('nemSubject').focus(); return; }
    if (body.length < 2) { neMsg('Enter a message.', 'err'); $('nemBody').focus(); return; }
    neMsg('');
    window.ADspaceConfirm.ask({ title: 'Send email?', go: 'Send',
      body: window.ADspaceWords.line.sendTo(to, ccs.join(', '), ne.file && ne.file.name) + '.' }, function () {
      var go = $('nemSend');
      ne.busy = true; go.disabled = true;
      if (window.ADspaceActs && window.ADspaceActs.busy) window.ADspaceActs.busy(go, true);
      var done = function () { ne.busy = false; go.disabled = false; if (window.ADspaceActs && window.ADspaceActs.busy) window.ADspaceActs.busy(go, false); };
      (ne.file ? toB64(ne.file).then(function (b) { return { name: ne.file.name, data: b }; }) : Promise.resolve(null)).then(function (file) {
        return db().functions.invoke('supplier-mail', { body: { manual: true, audience: aud,
          client: aud === 'client' ? party : null, supplier: aud === 'supplier' ? party : null, template: $('nemTpl').value || null,
          to: to, ccs: ccs, subject: subject, body: body, key: ne.key, file: file } });
      }).then(function (res) {
        var d = res && res.data;
        if (!d && res && res.error) return API.fnRefusal(res).then(function (code) { throw { code: code || 'failed' }; });
        ne.key = neKey();
        if (!d || d.error) throw { code: (d && d.error) || 'failed', status: d && d.status };
        done();
        window.ADspaceSheet.close();
        mlLoad();
        /* Undo send (2026-11-28): the bar under the Email tab's line where
           the email was written there; else the record that opened it draws
           it (`emailSent`). */
        var who = d.to_name || to;
        var here = d.queued && $('emlLine') && $('emlPane') && !$('emlPane').hidden && $('emlPane').offsetParent ? $('emlLine') : null;
        if (here && window.ADspaceAdmin && window.ADspaceAdmin.mailUndo) window.ADspaceAdmin.mailUndo(d.queued, who, here, mlLoad);
        emailSent({ audience: aud, party: party, queued: here ? null : d.queued || null, to: who });
      }).catch(function (e) { done(); neMsg(neSaid(e), 'err'); });
    });
  }
  function neWire() {
    if (ne.wired) return;
    ne.wired = true;
    $('nemFor').addEventListener('change', neFor);
    $('nemParty').addEventListener('change', neRecipients);
    $('nemTo').addEventListener('change', function () { if ($('nemTo').value) $('nemToNote').hidden = true; neCc(); });
    $('nemCc').addEventListener('change', neCcCap);
    $('nemTpl').addEventListener('change', neTpl);
    $('nemFilePick').addEventListener('click', function () { $('nemFile').click(); });
    $('nemFile').addEventListener('change', function () {
      var f = this.files && this.files[0];
      this.value = '';
      if (!f) return;
      if (!NE_EXT.test(f.name)) { neMsg(NE_SAID['bad-file'], 'err'); return; }
      if (f.size > 10 * 1024 * 1024) { neMsg(NE_SAID['too-big'], 'err'); return; }
      ne.file = f; neMsg(''); neFile();
    });
    $('nemFileOff').addEventListener('click', function () { ne.file = null; neFile(); $('nemFilePick').focus(); });
    $('nemSend').addEventListener('click', neSend);
    ['input', 'change'].forEach(function (ev) {
      $('nemSheet').addEventListener(ev, function (e) { if (e.target && e.target.id !== 'nemFile') nePaint(); });
    });
    $('nemCancel').addEventListener('click', function () { window.ADspaceSheet.close(); });
    $('nemClose').addEventListener('click', function () { window.ADspaceSheet.close(); });
  }

  window.ADspaceWhatsApp = {
    enter: enter,
    newEmail: newEmail,
    /* A client record's Emails part draws the log's own row. */
    emailRow: mlRow,
    manage: manage,
    urlState: function () { return st.tab === 'email' ? { tab: 'email' } : {}; },
    compose: function (o) { wireComposer(); compose(o); },
    may: maySend,
    on: on,
    /* What the Assistant's WhatsApp card reads (2026-11-13): Meta's
       approved templates, a number as written,
       a category's word, a button that can never be filled. */
    meta: metaTemplates,
    phone: phone,
    category: function (c) { return CATEGORY[c] || ''; },
    badButton: badButton,
    /* How many purposes have a template on, of how many (the Settings
       row, 2026-10-14, ux-audit SET-7). */
    templates: function () {
      return read().then(function (k) {
        if (k.error) throw k.error;
        return { on: k.list.filter(function (t) { return t.active && t.name; }).length, all: k.list.length };
      });
    },
    said: said
  };
})();
