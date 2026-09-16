// The CRM is where a client lives, and the currency follows the client.
const { chromium } = require('/opt/node22/lib/node_modules/playwright');
const fs = require('fs');
const STUB = fs.readFileSync(process.argv[2] + '/stub2.js', 'utf8');
let bad = 0;
const check = (l, ok, extra) => { console.log((ok ? 'ok   ' : 'FAIL ') + l + (extra ? '  ' + extra : '')); if (!ok) bad++; };
(async () => {
  const b = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium-1194/chrome-linux/chrome' });
  const ctx = await b.newContext({ viewport: { width: 1200, height: 1000 } });
  const p = await ctx.newPage();
  /* The client record is a workspace with panes now, so a section's controls
     are in the pane that owns them. `pane()` is what a person does with the
     tab strip; every interaction below opens its own section first. */
  const pane = async (k) => {
    await p.locator('#crmTabs .tab[data-pane="' + k + '"]').click();
    await p.waitForTimeout(250);
  };
  const errs = [];
  p.on('pageerror', e => errs.push('PAGEERROR ' + e.message));
  p.on('dialog', d => d.accept());
  await p.route('**/supabase-js*/**', r => r.fulfill({ contentType: 'application/javascript', body: STUB }));
  await p.route('**/qrcode*.js', r => r.fulfill({ contentType: 'application/javascript', body: 'window.QRCode=function(){};window.QRCode.CorrectLevel={H:2};' }));
  // A stand-in for the PDF library: draws nothing, records what it was asked to draw.
  await p.route('**/pdf-lib*', r => r.fulfill({ contentType: 'application/javascript', body: `
    window.__drawn = [];
    window.PDFLib = { rgb: () => ({}), StandardFonts: { Helvetica: 'H', HelveticaBold: 'HB' },
      PDFDocument: { create: () => Promise.resolve({
        embedFont: () => Promise.resolve({ widthOfTextAtSize: (s, z) => String(s).length * z * 0.5 }),
        addPage: () => ({ drawText: (s) => window.__drawn.push(String(s)), drawLine: () => {} }),
        save: () => Promise.resolve(new Uint8Array([37, 80, 68, 70])) }) } };` }));
  await p.route('https://mycdn.adspace.me/**', r => r.fulfill({ status: 404, body: '' }));
  // The stub signs out on reload unless told otherwise, same as the state suite.
  await p.addInitScript(() => {
    window.addEventListener('load', () => setTimeout(
      () => window.__signIn && window.__signIn('adspacestudios@gmail.com'), 40));
  });
  await p.goto('http://127.0.0.1:8899/admin/', { waitUntil: 'networkidle' });
  await p.evaluate(() => window.__signIn('adspacestudios@gmail.com'));
  await p.waitForTimeout(500);

  check('the activity record is offered from the very first screen',
    await p.locator('#activityOpen').isVisible());

  await p.locator('.navitem[data-section="clients"]').click(); await p.waitForTimeout(600);
  check('Clients is a section of its own', await p.locator('#sectionClients').isVisible());
  check('both clients listed', await p.locator('#crmList .crm-row').count() === 2,
    await p.locator('#crmCount').innerText());

  console.log('  rows: ' + (await p.locator('#crmList .crm-row').allInnerTexts()).map(t => t.replace(/\n/g, ' | ')).join('  //  '));
  check('the Singapore client is marked in S$',
    (await p.locator('#crmList .crm-row').nth(0).innerText()).includes('S$') ||
    (await p.locator('#crmList .crm-row').nth(1).innerText()).includes('S$'));

  // filters
  await p.selectOption('#crmStage', 'active'); await p.waitForTimeout(300);
  check('stage filters the list', await p.locator('#crmList .crm-row').count() === 1);
  await p.selectOption('#crmStage', 'all'); await p.waitForTimeout(300);
  await p.fill('#crmSearch', 'furiku'); await p.waitForTimeout(300);
  check('search finds by name', await p.locator('#crmList .crm-row').count() === 1);
  await p.fill('#crmSearch', ''); await p.waitForTimeout(300);

  // create
  await p.locator('#crmNew').click(); await p.waitForTimeout(300);
  check('intake asks for the person, not the brand links',
    await p.locator('#crmContactName').isVisible() && await p.locator('#crmSocialIg').isHidden());
  await p.locator('#crmSave').click(); await p.waitForTimeout(300);
  check('a client must have a name', (await p.locator('#crmMsg').innerText()).length > 0);
  await p.fill('#crmName', 'Example Living');
  await p.locator('#crmSave').click(); await p.waitForTimeout(300);
  check('a lead must have a contact person', /contact/i.test(await p.locator('#crmMsg').innerText()));
  await p.selectOption('#crmSource', 'referral');
  await p.selectOption('#crmMarket', 'SG');
  await p.selectOption('#crmOwnerPick', 'Alex Doe');
  await p.fill('#crmContactName', 'Mr Lim');
  await p.fill('#crmContactPhone', '012-345 6789');
  await p.fill('#crmEnquiry', 'Launch video and three months of Package B');
  // When they want to start: a lead that commences this month is worked first.
  await p.selectOption('#crmCommence', '1_3');
  await p.locator('#crmSave').click(); await p.waitForTimeout(900);
  check('opens the client it just created',
    (await p.locator('#crmClientName').innerText()) === 'Example Living');
  check('the source is on the record', (await p.locator('#crmFacts').innerText()).includes('Referral'));
  await pane('contacts');
  check('the person who asked is the main contact',
    await p.locator('#crmContacts .ct-row:not(.crm-head)').count() === 1 &&
    (await p.locator('#crmContacts').innerText()).includes('Main contact'));
  await pane('services');
  check('the enquiry stands in until a service line is added',
    (await p.locator('#crmServices').innerText()).includes('Package B'));
  check('a review link is issued at creation, so Content Review has nothing to make',
    await p.evaluate(() => Boolean((window.__DB.clients.find(c => c.name === 'Example Living') || {}).access_token)));
  console.log('  facts: ' + (await p.locator('#crmFacts').innerText()).replace(/\n/g, ' | '));
  check('the new client is priced in S$', (await p.locator('#crmFacts').innerText()).includes('S$'));

  // contacts
  await pane('contacts');
  await p.locator('#crmAddContact').click(); await p.waitForTimeout(300);
  await p.fill('#ctName', 'Ms Tan');
  await p.fill('#ctRole', 'Finance');
  await p.locator('#ctSave').click(); await p.waitForTimeout(800);
  check('a second contact saved', await p.locator('#crmContacts .ct-row:not(.crm-head)').count() === 2);
  check('the first contact stays the main one',
    (await p.locator('#crmContacts .ct-row:not(.crm-head)').first().innerText()).includes('Mr Lim'));
  check('phone and WhatsApp are one tap each',
    await p.locator('#crmContacts .plink').count() >= 2);

  // billing, and the tax switch. The pane is the disclosure now: opening
  // Billing opens the fields, so there is nothing to unfold first.
  await pane('billing');
  check('the Billing pane opens its fields', await p.locator('#crmBillBody').isVisible());
  check('the tax switch names the tax', (await p.locator('#crmSstLabel').innerText()).length > 0,
    JSON.stringify(await p.locator('#crmSstLabel').innerText()));
  await p.locator('#crmSstApplies').uncheck();
  await p.fill('#crmCompanyNo', '202201012345');
  await p.locator('#crmBillSave').click(); await p.waitForTimeout(800);
  check('tax can be turned off per client',
    await p.evaluate(() => (window.__DB.clients.find(c => c.name === 'Example Living') || {}).sst_applies === false));

  // refresh keeps you inside the client
  const url = p.url();
  const made = await p.evaluate(() => window.__DB.clients.find(c => c.name === 'Example Living') || {});
  // A record travels in the address by a name anyone can read, not a UUID.
  check('a new client takes a slug from its name', made.slug === 'star-living', JSON.stringify(made.slug));
  check('the address carries this client', url.indexOf('client=star-living') > -1, url);
  await p.reload({ waitUntil: 'networkidle' }); await p.waitForTimeout(1100);
  check('a refresh lands back inside the client',
    await p.locator('#crmWork').isVisible() &&
    (await p.locator('#crmClientName').innerText()) === 'Example Living');

  // editing happens on the record, not over the list
  await pane('overview');
  check('engagements wait for Active', await p.locator('#crmEngage').isHidden());
  check('the record says when they want to start',
    (await p.locator('#crmFacts').innerText()).includes('1 to 3 months'),
    (await p.locator('#crmFacts').innerText()).replace(/\n/g, ' | '));
  await p.locator('#crmEdit').click(); await p.waitForTimeout(400);
  check('edit opens on the record in place of its head',
    await p.locator('#crmWork #crmAddBox').isVisible() && await p.locator('#crmListView').isHidden() &&
    await p.locator('#crmClientName').isHidden());
  /* What the client asked for is a fact about the client, so it is editable
     like the rest. It used to sit inside the intake-only block with the
     contact fields, so it could be typed once at the door and never again. */
  check('editing shows the enquiry as it stands',
    (await p.locator('#crmEnquiry').inputValue()).includes('Package B'),
    await p.locator('#crmEnquiry').inputValue());
  check('and the contact fields stay at intake', await p.locator('#crmLeadOnly').isHidden());
  check('and editing shows the urgency as it stands',
    await p.locator('#crmCommence').inputValue() === '1_3');
  await p.selectOption('#crmCommence', '3_6');
  await p.fill('#crmEnquiry', 'Package B and a launch video, three months');
  await p.locator('#crmSave').click(); await p.waitForTimeout(700);
  check('an edited urgency is stored',
    await p.evaluate(() => (window.__DB.clients.find(c => c.name === 'Example Living') || {}).commence === '3_6'));
  check('an edited enquiry is stored',
    await p.evaluate(() => (window.__DB.clients.find(c => c.name === 'Example Living') || {}).deal_note === 'Package B and a launch video, three months'));
  await p.locator('#crmEdit').click(); await p.waitForTimeout(400);
  await p.locator('#crmCancel').click(); await p.waitForTimeout(300);
  check('cancel stays on the record', await p.locator('#crmWork').isVisible() && await p.locator('#crmClientName').isVisible());

  // the gate: a lead cannot be made active until billing is complete
  await p.selectOption('#crmClientStage', 'active'); await p.waitForTimeout(500);
  // The select goes back and the record opens on the billing fields.
  const gate = await p.locator('#crmBillMsg').innerText();
  check('a lead cannot be made active without e-invoice details',
    /Billing details required/.test(gate) && await p.locator('#crmBillBody').isVisible() &&
    (await p.locator('#crmClientStage').inputValue()) === 'lead', gate.slice(0, 70));
  await p.selectOption('#crmClientStage', 'proposal'); await p.waitForTimeout(600);
  check('any other stage changes from the head',
    (await p.locator('#crmClientStage').inputValue()) === 'proposal' &&
    await p.evaluate(() => (window.__DB.clients.find(c => c.name === 'Example Living') || {}).stage === 'proposal'));
  await p.selectOption('#crmClientStage', 'lead'); await p.waitForTimeout(600);
  check('the page says what is missing', await p.locator('#crmGate').isVisible());

  /* The stage clock. A move restarts it and appends to the history; saving the
     record without touching the stage must not, or a stalled lead would look
     freshly worked every time somebody opened it. */
  console.log('=== the stage carries a clock ===');
  const clock = await p.evaluate(() => {
    const c = window.__DB.clients.find(x => x.name === 'Example Living') || {};
    return { since: c.stage_since, steps: (c.stage_log || []).map(s => s.stage).join('>') };
  });
  check('a move stamps when it happened and what it moved to',
    !!clock.since && /proposal>lead$/.test(clock.steps), clock.steps);
  check('the record shows the journey, left to right',
    /Lead|Proposal sent/.test(await p.locator('#crmJourney').innerText()),
    (await p.locator('#crmJourney').innerText()).slice(0, 90));
  const before = await p.evaluate(() => (window.__DB.clients.find(x => x.name === 'Example Living') || {}).stage_since);
  await p.locator('#crmEdit').click(); await p.waitForTimeout(400);
  await p.locator('#crmSave').click(); await p.waitForTimeout(700);
  check('saving the record without moving the stage leaves the clock alone',
    await p.evaluate(s => (window.__DB.clients.find(x => x.name === 'Example Living') || {}).stage_since === s, before));
  check('a move is its own entry in the activity record, not a generic edit',
    await p.evaluate(() => window.__DB.activity_log.some(a => a.action === 'client.stage')));
  /* The clock is the database's to keep, but a deliberate write to it has to
     land: the trigger used to force the old values back on every update, which
     silently threw away the migration that starts the clock on rows that
     already existed. Nothing else in the portal writes these columns. */
  check('a deliberate write to the clock is not thrown away', await p.evaluate(async () => {
    const id = (window.__DB.clients.find(c => c.name === 'Example Living') || {}).id;
    const when = '2026-01-02T03:04:05.000Z';
    await window.__db.from('clients').update({ stage_since: when }).eq('id', id);
    return (window.__DB.clients.find(c => c.id === id) || {}).stage_since === when;
  }));
  check('a stage running today reads as today, not "same day so far"',
    !/same day so far/.test(await p.locator('#crmJourney').innerText()));



  /* The record's panes are in the address, so a refresh, a pasted link, Back
     and Forward all land on the section somebody was working in. Seven
     sections in one column meant Documents was a scroll away from the
     services it quotes. */
  console.log('=== the record is a workspace with panes ===');
  check('the panes are the record sections',
    (await p.locator('#crmTabs .tab').allInnerTexts()).join(',') ===
    'Overview,Contacts,Billing,Brand,Services,Documents,Activity',
    (await p.locator('#crmTabs .tab').allInnerTexts()).join(','));
  check('one pane is shown at a time', await p.locator('.rec-pane:not([hidden])').count() === 1);
  check('the facts sit in the rail, not in a pane',
    await p.locator('.rec-rail #crmFacts').count() === 1 &&
    await p.locator('.rec-rail #crmJourney').count() === 1);
  check('and identity stays above them both',
    await p.locator('.rec-head #crmClientName').isVisible() &&
    await p.locator('.rec-head #crmClientStage').isVisible());
  await pane('documents');
  check('the pane travels in the address', p.url().indexOf('tab=documents') > -1, p.url());
  await p.reload({ waitUntil: 'networkidle' }); await p.waitForTimeout(1100);
  check('a refresh lands on the same pane',
    await p.locator('.rec-pane[data-pane="documents"]').isVisible() &&
    await p.locator('#crmTabs .tab[data-pane="documents"]').getAttribute('aria-selected') === 'true');
  await pane('contacts');
  await p.goBack(); await p.waitForTimeout(500);
  check('Back returns to the pane before it',
    await p.locator('.rec-pane[data-pane="documents"]').isVisible(), p.url());
  await p.goForward(); await p.waitForTimeout(500);
  check('and Forward goes on again',
    await p.locator('.rec-pane[data-pane="contacts"]').isVisible(), p.url());
  await pane('overview');
  check('Overview is the default, so it stays out of the address',
    p.url().indexOf('tab=') < 0, p.url());

  /* One register, not three floating cards: one surface, one header, and the
     stages as labelled divider rows inside it. Three panels repeated the
     column names three times and put page ground between rows that belong to
     one list. */
  await p.locator('#crmBack').click(); await p.waitForTimeout(600);
  check('the register is one surface', await p.locator('#crmList .crm-register').count() === 1,
    String(await p.locator('#crmList .crm-register').count()));
  check('with one shared header', await p.locator('#crmList .crm-head').count() === 1,
    String(await p.locator('#crmList .crm-head').count()));
  check('and no separate panel per stage', await p.locator('#crmList .crm-group').count() === 0);
  /* innerText would come back shouting: the band is uppercased in CSS. */
  const groups = await p.locator('#crmList .crm-band')
    .evaluateAll(els => els.map(e => e.textContent.replace(/\s+/g, ' ').trim()));
  console.log('  bands: ' + groups.map(g => g.replace(/\n/g, ' ')).join(' / '));
  check('leads sit above active clients', groups[0].indexOf('Leads') === 0 && groups.some(g => g.indexOf('Active') === 0));
  check('the bands are inside the register',
    await p.locator('#crmList .crm-register > .crm-band').count() === groups.length);
  const cols = await p.locator('#crmList .crm-head span')
    .evaluateAll(els => els.map(e => e.textContent.trim()));
  check('the header names every column',
    cols.slice(0, 6).join(',') === 'Client,Stage,Industry,Value,Person in charge,Last activity',
    cols.join(','));
  check('and leaves the last one empty, over the mark that says a row opens',
    cols.length === 7 && cols[6] === '');
  check('a row is one control, so the whole of it opens the client',
    await p.locator('#crmList .crm-row').first().evaluate(el =>
      el.tagName === 'BUTTON' && el.querySelectorAll('button, a, input, select').length === 0));

  // the registered name is kept in capitals
  await p.locator('#crmList .crm-row').filter({ hasText: 'Example Living' }).click(); await p.waitForTimeout(700);
  await pane('billing');
  await p.fill('#crmLegalName', 'star living sdn bhd');
  check('company name is forced to capitals', (await p.locator('#crmLegalName').inputValue()) === 'STAR LIVING SDN BHD');

  // a call logged against the client, with a next action
  await pane('activity');
  await p.locator('#crmAddTouch').click(); await p.waitForTimeout(300);
  await p.selectOption('#tcKind', 'visit');
  await p.fill('#tcSummary', 'Walked the showroom. They want the launch video before Raya.');
  await p.fill('#tcNext', 'Send proposal');
  await p.fill('#tcNextAt', '2020-01-01');
  await p.locator('#tcSave').click(); await p.waitForTimeout(700);
  check('visit logged', await p.locator('.touch').count() === 1);
  check('the first entry makes the lead contacted', (await p.locator('#crmClientStage').inputValue()) === 'contacted' &&
    await p.evaluate(() => (window.__DB.clients.find(c => c.name === 'Example Living') || {}).stage === 'contacted'));
  check('the log records who wrote it', (await p.locator('.touch-meta').innerText()).includes('adspacestudios'));
  check('an overdue next action is marked', await p.locator('.touch.is-due').count() === 1);
  check('the main contact is offered as who it was with', (await p.locator('#crmContactNames option').count()) >= 1);

  // reversibility: edit a log entry, remove it, put it back; mark its action done
  await p.locator('.touch [data-a="edit"]').first().click(); await p.waitForTimeout(300);
  check('edit opens the entry prefilled', (await p.locator('#tcSummary').inputValue()).includes('Walked the showroom'));
  await p.fill('#tcSummary', 'Walked the showroom. Budget confirmed at S$ 20k.');
  await p.locator('#tcSave').click(); await p.waitForTimeout(600);
  check('the edit is saved and marked as edited',
    (await p.locator('.touch-summary').first().innerText()).includes('20k') &&
    (await p.locator('.touch-meta').first().innerText()).includes('edited'));
  await p.locator('.touch [data-a="del"]').first().click(); await p.waitForTimeout(500);
  check('removing hides rather than deletes', await p.locator('.touch:not(.is-off)').count() === 0 &&
    await p.evaluate(() => window.__DB.client_touches.length === 1));
  check('an Undo is offered', await p.locator('#crmUndo').isVisible());
  await p.locator('#crmUndo button').click(); await p.waitForTimeout(600);
  check('undo puts it back', await p.locator('.touch:not(.is-off)').count() === 1);
  await p.locator('.touch [data-a="done"]').first().click(); await p.waitForTimeout(500);
  check('a next action can be marked done', await p.locator('.touch-next.is-done').count() === 1);
  await p.locator('.touch [data-a="undone"]').first().click(); await p.waitForTimeout(500);
  check('and reopened', await p.locator('.touch-next.is-done').count() === 0);

  // contacts: edit in place, remove with undo, put back
  await pane('contacts');
  await p.locator('#crmContacts .ct-row:not(.crm-head) [data-a="menu"]').first().click(); await p.waitForTimeout(250);
  await p.locator('#crmContacts [data-a="edit"]').first().click(); await p.waitForTimeout(300);
  check('contact edit opens prefilled', (await p.locator('#ctName').inputValue()) === 'Mr Lim');
  await p.fill('#ctRole', 'Marketing Director');
  await p.locator('#ctSave').click(); await p.waitForTimeout(600);
  check('contact edit saved', (await p.locator('#crmContacts').innerText()).includes('Marketing Director'));
  await p.locator('#crmContacts .ct-row:not(.crm-head) [data-a="menu"]').first().click(); await p.waitForTimeout(250);
  await p.locator('#crmContacts [data-a="del"]').first().click(); await p.waitForTimeout(500);
  check('contact removal is a hide, and can be shown again',
    await p.evaluate(() => window.__DB.client_contacts.filter(c => c.client_id !== 'c1').length === 2) &&
    await p.locator('.crm-removed-toggle').count() === 1);
  await p.locator('.crm-removed-toggle').click(); await p.waitForTimeout(400);
  await p.locator('#crmContacts .ct-row.is-off [data-a="menu"]').click(); await p.waitForTimeout(250);
  await p.locator('#crmContacts [data-a="restore"]').click(); await p.waitForTimeout(600);
  check('a removed contact can be put back', await p.locator('#crmContacts .ct-row:not(.is-off):not(.crm-head)').count() === 2);

  /* Remove keeps the row so calls, letters and the billing contact still make
     sense; Delete is the second step, for a contact keyed in by mistake or a
     person whose data we should not be keeping. Admin only, and asked first. */
  // A throwaway, so the letter and billing tests below keep their people.
  await p.locator('#crmAddContact').click(); await p.waitForTimeout(300);
  await p.fill('#ctName', 'Ms Temp');
  await p.locator('#ctSave').click(); await p.waitForTimeout(700);
  const temp = p.locator('#crmContacts .ct-row:not(.crm-head)', { hasText: 'Ms Temp' });
  await temp.locator('[data-a="menu"]').click(); await p.waitForTimeout(250);
  check('a live contact is not offered a permanent delete',
    await temp.locator('[data-a="del"][data-soft]').count() === 1 &&
    await temp.locator('[data-a="del"]:not([data-soft])').count() === 0);
  await temp.locator('[data-a="del"]').click(); await p.waitForTimeout(600);
  // The toggle may already be open from the restore above; clicking it blind
  // would close it and hide the row this block is about.
  if (await p.locator('#crmContacts .ct-row.is-off').count() === 0) {
    await p.locator('.crm-removed-toggle').click(); await p.waitForTimeout(400);
  }
  const gone = p.locator('#crmContacts .ct-row.is-off', { hasText: 'Ms Temp' });
  const wasCount = await p.evaluate(() => window.__DB.client_contacts.length);
  await gone.locator('[data-a="menu"]').click(); await p.waitForTimeout(250);
  check('a removed one is', await gone.locator('[data-a="del"]').count() === 1);
  p.removeAllListeners('dialog');
  p.once('dialog', d => d.dismiss());
  await gone.locator('[data-a="del"]').click(); await p.waitForTimeout(400);
  check('a dismissed confirmation deletes nothing',
    await p.evaluate(() => window.__DB.client_contacts.length) === wasCount);
  p.on('dialog', d => d.accept());
  await gone.locator('[data-a="menu"]').click(); await p.waitForTimeout(250);
  await gone.locator('[data-a="del"]').click(); await p.waitForTimeout(700);
  check('confirmed, the row is gone for good and logged',
    await p.evaluate(() => window.__DB.client_contacts.length) === wasCount - 1 &&
    await p.evaluate(() => !window.__DB.client_contacts.some(c => c.name === 'Ms Temp')) &&
    await p.evaluate(() => window.__DB.activity_log.some(a => a.action === 'contact.deleted')));

  // services: a line from the rate card, then a custom line, confirmed; the value follows
  await pane('services');
  await p.locator('#crmAddService').click(); await p.waitForTimeout(400);
  check('the rate card is offered, grouped', await p.locator('#svPick optgroup').count() >= 2);
  await p.selectOption('#svPick', 'pkg-b'); await p.waitForTimeout(150);
  check('picking a package fills its rate', (await p.locator('#svRate').inputValue()) === '2830');
  check('and the minimum term the rate card prints', (await p.locator('#svTenure').inputValue()) === '6');
  check('and what the package includes', (await p.locator('#svDetail').inputValue()).includes('4 contents each month'));
  await p.fill('#svQty', '3');
  await p.selectOption('#svState', 'quoted');
  await p.locator('#svSave').click(); await p.waitForTimeout(900);
  // 3 x RM 2,830.00 x 6 months: the term is what the client commits to.
  check('the line is listed with its amount', (await p.locator('#crmServices').innerText()).includes('50,940'));
  check('a quoted total is the value until something is confirmed',
    (await p.locator('#crmFacts').innerText()).includes('50,940'));
  await p.locator('#crmAddService').click(); await p.waitForTimeout(400);
  await p.selectOption('#svPick', 'custom'); await p.waitForTimeout(150);
  check('a custom line asks for its name', await p.locator('#svLabelRow').isVisible());
  await p.fill('#svLabel', 'Launch video');
  await p.fill('#svRate', '20000');
  await p.selectOption('#svState', 'confirmed');
  await p.locator('#svSave').click(); await p.waitForTimeout(900);
  check('confirmed lines set the value', (await p.locator('#crmFacts').innerText()).includes('20,000'));
  await p.locator('#crmServices .svc-row:not(.crm-head)').first().locator('select[data-f="state"]').selectOption('confirmed'); await p.waitForTimeout(900);
  check('confirming the second line adds it up', (await p.locator('#crmFacts').innerText()).includes('70,940'));

  // The term the client commits to changes the rate they are billed: six
  // months is the baseline, three holds the margin a longer term would have
  // earned. RM 2,830 over three months is 2,830 / 0.9 = RM 3,144.44 a month.
  console.log('=== the term prices the line ===');
  await p.locator('#crmServices .svc-row:not(.crm-head)').first().locator('[data-a="menu"]').click();
  await p.waitForTimeout(250);
  await p.locator('#crmServices [data-a="edit"]').first().click(); await p.waitForTimeout(400);
  await p.fill('#svTenure', '3');
  await p.locator('#svSave').click(); await p.waitForTimeout(900);
  const three = await p.locator('#crmServices').innerText();
  check('three months is billed at the short term rate', three.includes('3,144.44'), three.split('\n').slice(0, 6).join(' / '));
  check('and the line says why it is not the rate card figure', three.includes('3 month term, 10% short term adjustment'));
  /* 3 x RM 3,144.44 x 3 months = RM 28,299.96, not RM 28,300.00: the rate is
     rounded to the cent where it is charged, because that is the figure that
     goes on each monthly invoice, and the total has to be the sum of them. */
  check('the amount is the sum of the invoices, not the unrounded maths', three.includes('28,299.96'));
  await p.locator('#crmServices .svc-row:not(.crm-head)').first().locator('[data-a="menu"]').click();
  await p.waitForTimeout(250);
  await p.locator('#crmServices [data-a="edit"]').first().click(); await p.waitForTimeout(400);
  await p.fill('#svTenure', '12');
  await p.locator('#svSave').click(); await p.waitForTimeout(900);
  const twelve = await p.locator('#crmServices').innerText();
  check('twelve months earns the discount', twelve.includes('2,688.50') && twelve.includes('12 month term, 5% discount'));
  await p.locator('#crmServices .svc-row:not(.crm-head)').first().locator('[data-a="menu"]').click();
  await p.waitForTimeout(250);
  await p.locator('#crmServices [data-a="edit"]').first().click(); await p.waitForTimeout(400);
  await p.fill('#svTenure', '6');
  await p.locator('#svSave').click(); await p.waitForTimeout(900);
  const six = await p.locator('#crmServices').innerText();
  check('six months is the baseline and says nothing', six.includes('2,830.00') && !six.includes('term,'));

  // a Letter of Offer from the quoted lines only, numbered for the month, kept as issued
  await p.locator('#crmServices .svc-row:not(.crm-head)').first().locator('select[data-f="state"]').selectOption('quoted'); await p.waitForTimeout(900);
  await pane('documents');
  const dl = p.waitForEvent('download', { timeout: 8000 }).catch(() => null);
  await p.locator('#crmCover').click();
  const got = await dl; await p.waitForTimeout(600);
  const ymd = new Date().toISOString().slice(2, 10).replace(/-/g, '');
  const yymm = ymd.slice(0, 4);
  check('the letter downloads under its number', !!got && got.suggestedFilename() === 'AQT-INT-' + yymm + '001.pdf',
    got ? got.suggestedFilename() : 'no download');
  check('the letter carries the quoted lines only, the contact and who signed it', await p.evaluate(() => {
    const d = window.__DB.client_documents[0];
    return !!d && d.kind === 'offer' && d.issued_by === 'ADspace' && d.lines.length === 1 && d.lines[0].state === 'quoted' &&
      d.total === 50940 && d.tax === 0 && d.bill_to.contact === 'Mr Lim' && d.bill_to.owner === 'Alex Doe' &&
      d.lines[0].tenure === 6 && /4 contents each month/.test(d.lines[0].detail || '');
  }));
  // The client accepts a monthly figure; the whole commitment is disclosed
  // in the terms, in words, so it is never the number in bold.
  check('the PDF headlines the month and discloses the commitment', await p.evaluate(() => {
    const all = window.__drawn.join(' ');
    return /Payable monthly/.test(all) && /8,490\.00/.test(all) && !/^Total$/m.test(all) &&
      /billed monthly in advance for a minimum term of 6 months/.test(all) &&
      /total payable over the 6 month term is S\$ 50,940\.00/.test(all);
  }));
  check('the PDF carries the number, the client, the contact, the total and the acceptance block',
    await p.evaluate(yymm => { const all = window.__drawn.join(' ');
      return window.__drawn.some(s => s === 'AQT/INT/' + yymm + '001') && /Example Living/i.test(all) && /Mr Lim/.test(all) && /50,940/.test(all) &&
        /LETTER OF OFFER/.test(all) && /pleased to set out/.test(all) && /Confirmed and accepted/.test(all); }, yymm));
  check('the document is listed', await p.locator('#crmDocuments .doc-row:not(.crm-head)').count() === 1);
  await p.locator('#crmCover').click(); await p.waitForTimeout(800);
  check('the next one this month takes the next number',
    await p.evaluate(yymm => window.__DB.client_documents.some(d => d.number === 'AQT/INT/' + yymm + '002'), yymm));
  await pane('services');
  await p.locator('#crmServices .svc-row:not(.crm-head)').first().locator('select[data-f="state"]').selectOption('confirmed'); await p.waitForTimeout(900);
  await pane('documents');
  await p.locator('#crmCover').click(); await p.waitForTimeout(600);
  check('with nothing quoted there is no letter to issue', /No lines to quote/.test(await p.locator('#crmDocMsg').innerText()) &&
    await p.evaluate(() => window.__DB.client_documents.length === 2));

  // the billing contact is one of the contacts, the main one unless chosen
  await p.locator('#crmBack').click(); await p.waitForTimeout(600);
  await p.locator('#crmList .crm-row').filter({ hasText: 'Example Gardens' }).click(); await p.waitForTimeout(800);
  await pane('billing');
  check('an active client with a main contact has billing complete', (await p.locator('#crmBillSummary').innerText()).includes('Complete'));
  check('the billing contact is prefilled with the main contact',
    (await p.locator('#crmBillContact option:checked').innerText()).includes('Mr Lim'));
  await pane('services');
  await p.locator('#crmAddService').click(); await p.waitForTimeout(300);
  await p.selectOption('#svPick', 'koc-10'); await p.selectOption('#svState', 'confirmed');
  await p.locator('#svSave').click(); await p.waitForTimeout(900);
  await p.locator('#crmAddService').click(); await p.waitForTimeout(300);
  await p.selectOption('#svPick', 'static-graphic'); await p.selectOption('#svState', 'quoted');
  await p.fill('#svTenure', '6'); await p.fill('#svStart', '2026-10-12');
  await p.locator('#svSave').click(); await p.waitForTimeout(900);
  check('a line can run for a term from a start date',
    (await p.locator('#crmServices').innerText()).includes('2,160') &&
    (await p.locator('#crmServices').innerText()).includes('6 months from 12 Oct 2026'));
  await pane('overview');
  check('engagements show on an active client', await p.locator('#crmEngage').isVisible());
  await p.evaluate(() => {
    window.__DB.campaigns.push({ id: 'cmp1', client_id: 'c1', title: 'Promote Newly Launch Project',
      state: 'open', slots: 10, created_at: '2026-09-01T00:00:00Z' });
    window.__persist();
  });
  await p.reload({ waitUntil: 'networkidle' }); await p.waitForTimeout(900);
  /* The campaign's state on the record is the campaigns page's own word, from
     js/words.js, drawn as the chip every other state is. A private map here
     is how "With the client" came to mean "Open for selection" on one screen
     and nothing on the other. */
  check('the campaign state reads the shared vocabulary as a chip', await p.evaluate(() => {
    const row = document.querySelector('#crmEngage .work-row-name .tone');
    return !!row && row.textContent === window.ADspaceWords.en.campState.open;
  }), await p.locator('#crmEngage').innerText());
  await pane('documents');
  await p.locator('#crmCover').click(); await p.waitForTimeout(900);
  check('the letter takes the quoted line only, with SST', await p.evaluate(() => {
    const d = window.__DB.client_documents.find(x => x.client_id === 'c1');
    return !!d && d.lines.length === 1 && d.subtotal === 2160 && d.tax === 172.8 && d.total === 2332.8 && d.bill_to.email === 'lim@lc.com';
  }));
  await p.locator('#crmDocuments .doc-row:not(.crm-head)').first().locator('select[data-f="state"]').selectOption('void'); await p.waitForTimeout(600);
  check('a document can be voided and stays listed', await p.locator('#crmDocuments .doc-row.is-off').count() === 1 &&
    await p.evaluate(() => window.__DB.client_documents.length === 3));
  // the voided row keeps a working menu, and only a voided document can be deleted
  await p.locator('#crmDocuments .doc-row.is-off [data-a="menu"]').click(); await p.waitForTimeout(250);
  check('a voided document still opens its menu', await p.locator('#crmDocuments .doc-row.is-off [data-a="del"]').isVisible());
  await p.locator('#crmDocuments .doc-row.is-off [data-a="del"]').click(); await p.waitForTimeout(600);
  check('a voided document can be deleted', await p.locator('#crmDocuments .doc-row:not(.crm-head)').count() === 0 &&
    await p.evaluate(() => window.__DB.client_documents.length === 2));
  await p.locator('#crmBack').click(); await p.waitForTimeout(600);
  await p.locator('#crmList .crm-row').filter({ hasText: 'Example Living' }).click(); await p.waitForTimeout(800);

  // the brand profile is its own pane with its own save
  await pane('brand');
  check('the Brand pane opens its fields', await p.locator('#crmBrandBody').isVisible());
  await p.fill('#crmSocialIg', '@starliving');
  await p.fill('#crmNotes', 'Warm, family first. No hard sell.');
  await p.locator('#crmBrandSave').click(); await p.waitForTimeout(800);
  check('brand links and notes save together',
    await p.evaluate(() => { const c = window.__DB.clients.find(c => c.name === 'Example Living'); return c.social_ig === '@starliving' && /family/.test(c.brand_notes); }));
  check('the head shows the link', await p.locator('#crmLinks .plink').count() >= 1);
  await p.locator('#crmBack').click(); await p.waitForTimeout(800);
  check('the stage band carries its value', (await p.locator('.crm-band-worth').first().innerText()).includes('70,940'));
  check('next actions are gathered at the top of the list', await p.locator('#crmDue').isVisible() &&
    (await p.locator('.due-row').count()) >= 1);
  check('the overdue one is marked', await p.locator('.due-row.is-due').count() >= 1);
  await p.locator('.due-row [data-a="done"]').first().click(); await p.waitForTimeout(600);
  check('done clears it from the strip', await p.locator('.due-row').count() === 0 || await p.locator('#crmDue').isHidden());

  // Content Review no longer creates clients
  await p.locator('.navitem[data-section="review"]').click(); await p.waitForTimeout(500);
  check('Content Review no longer offers to create a client',
    await p.locator('#addClientBox').count() === 0 && await p.locator('#goToCrm').isVisible());
  await p.waitForTimeout(500);
  const reviewNames = await p.locator('#clientCards .crm-c-name').allInnerTexts();
  console.log('  content review lists: ' + reviewNames.join(', '));
  check('Content Review lists only active clients', reviewNames.indexOf('Example Living') < 0 && reviewNames.indexOf('Example Gardens') > -1);
  await p.locator('#goToCrm').click(); await p.waitForTimeout(500);
  check('and sends you to the CRM instead', await p.locator('#sectionClients').isVisible());

  /* Ageing. A lead has 48 hours to be contacted; a proposal may sit 21 days.
     Calendar days, not working days: a lead that came in on Friday is just as
     cold on Monday. Contacted has no limit set, so it is never marked. The
     word rides with the colour, so the mark survives a reader who cannot tell
     warn from mute. */
  console.log('=== a stage that has run too long says so ===');
  const age = async (name, stage, hours) => {
    await p.evaluate(([n, st, h]) => {
      const c = window.__DB.clients.find(x => x.name === n);
      c.stage = st;
      c.stage_since = new Date(Date.now() - h * 3600000).toISOString();
      window.__persist();
    }, [name, stage, hours]);
    // Straight to the list: a reload restores whatever record was open.
    await p.goto('http://127.0.0.1:8899/admin/?s=clients', { waitUntil: 'networkidle' });
    await p.waitForTimeout(900);
  };
  const rowOf = n => p.locator('#crmList .crm-row', { hasText: n }).first();
  const groupOf = n => p.locator('.crm-band', { hasText: n }).first();

  await age('Example Living', 'lead', 40);
  check('a lead inside 48 hours is not marked', !/Overdue/.test(await rowOf('Example Living').innerText()));
  await age('Example Living', 'lead', 49);
  check('a lead past 48 hours is overdue', /Overdue/.test(await rowOf('Example Living').innerText()));
  check('the group counts them', /1 overdue/.test(await groupOf('Leads').innerText()));

  await age('Furiku Matcha', 'proposal', 20 * 24);
  check('a proposal inside 21 days is not marked', !/Overdue/.test(await rowOf('Furiku Matcha').innerText()));
  await age('Furiku Matcha', 'proposal', 22 * 24);
  check('a proposal past 21 days is overdue', /Overdue/.test(await rowOf('Furiku Matcha').innerText()));

  await age('Example Living', 'contacted', 200 * 24);
  check('contacted carries no limit, so it is never marked',
    !/Overdue/.test(await rowOf('Example Living').innerText()));
  await age('Example Gardens', 'active', 400 * 24);
  check('an active client is never marked', !/Overdue/.test(await rowOf('Example Gardens').innerText()));
  check('and a group with none over stays quiet',
    !/overdue/.test(await groupOf('Active clients').innerText()));

  /* ---- Rate card: inactive, then gone -------------------------------------
     A line can be taken off the card and then out of it, as a letter is voided
     then deleted. What it cannot do is disappear from under a client who is
     quoted on it. */
  await p.goto('http://127.0.0.1:8899/admin/?s=services', { waitUntil: 'networkidle' });
  await p.evaluate(() => window.__signIn('adspacestudios@gmail.com'));
  await p.waitForTimeout(900);
  const svcRow = (name) => p.locator('.svc-row').filter({ hasText: name }).first();
  const openMenu = async (row) => { await row.locator('[data-a="menu"]').click(); await p.waitForTimeout(150); };
  await openMenu(svcRow('Urgent fee'));
  check('an active rate card line cannot be deleted',
    await svcRow('Urgent fee').locator('[data-a="del"]').count() === 0);
  /* Nearly every line is active, so Active costs no column and no accent:
     the row is the name and the price, and Inactive is what gets named. */
  check('no rate card row is painted with the accent',
    await p.locator('#svcList .state-select').count() === 0);
  check('and the state is changed from the \u22ef',
    (await svcRow('Urgent fee').locator('[data-a="state"]').innerText()) === 'Set inactive');
  await svcRow('Urgent fee').locator('[data-a="state"]').click();
  await p.waitForTimeout(600);
  check('an inactive line names itself on the row',
    /Inactive/.test(await svcRow('Urgent fee').innerText()));
  await openMenu(svcRow('Urgent fee'));
  check('an inactive one can', await svcRow('Urgent fee').locator('[data-a="del"]').isVisible());
  await svcRow('Urgent fee').locator('[data-a="del"]').click(); await p.waitForTimeout(600);
  check('and it goes', await p.evaluate(() => !window.__DB.services.some(s => s.slug === 'urgent')));

  // One a client is on is refused, with the count as the reason.
  await p.evaluate(() => {
    const s = window.__DB.services.find(x => x.slug === 'rev-minor');
    s.active = false;
    window.__DB.client_services.push({ id: 'cs-keep', client_id: window.__DB.clients[0].id,
      service_slug: 'rev-minor', label: s.name, qty: 1, rate: s.rate, state: 'confirmed' });
    window.__persist && window.__persist();
  });
  await p.reload({ waitUntil: 'networkidle' });
  await p.evaluate(() => window.__signIn('adspacestudios@gmail.com'));
  await p.waitForTimeout(900);
  await openMenu(svcRow('Minor revision'));
  await svcRow('Minor revision').locator('[data-a="del"]').click(); await p.waitForTimeout(600);
  check('a line a client is quoted on is not deleted',
    await p.evaluate(() => window.__DB.services.some(s => s.slug === 'rev-minor')));
  check('and the message says how many lines hold it',
    /is on 1 client service line/.test(await p.locator('#svcListMsg').innerText()),
    await p.locator('#svcListMsg').innerText());

  console.log('=== errors ===\n' + (errs.join('\n') || 'none'));
  if (errs.length) bad++;
  await b.close();
  console.log(bad ? 'crm: PROBLEM' : 'crm: ok');
})();
