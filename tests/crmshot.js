const { chromium } = require('/opt/node22/lib/node_modules/playwright');
const fs = require('fs');
const STUB = fs.readFileSync(process.argv[2] + '/stub2.js', 'utf8');
const SEED = `(function(){ var D = window.__DB; if (D.clients.length > 2) return;
  ['Example Living','XYZ Motorsport','Doe & Carter','Niro Granite','The Mill International'].forEach(function(n,i){
    D.clients.push({ id:'cs'+i, slug:n.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,''), name:n, stage:['active','proposal','lead','active','past'][i],
      market: i===2 ? 'SG':'MY', owner:['Alex Doe','Aisyah','Alex Doe','Aisyah','Alex Doe'][i],
      industry:['Retail','Automotive','Lifestyle','Retail','Property'][i], sst_applies:true,
      // Every row carries the clock, as the trigger and its backfill guarantee
      // in the database: a fixture with some rows timed and some not would put
      // uneven row heights into a screenshot that cannot happen in production.
      stage_since: new Date(Date.now() - [46, 9, 2, 128, 400][i] * 864e5).toISOString(),
      stage_log: [{ stage:'lead',      at: new Date(Date.now() - [74, 23, 2, 190, 520][i] * 864e5).toISOString() },
                  { stage:'contacted', at: new Date(Date.now() - [70, 18, 2, 180, 500][i] * 864e5).toISOString() },
                  { stage:['active','proposal','lead','active','past'][i],
                    at: new Date(Date.now() - [46, 9, 2, 128, 400][i] * 864e5).toISOString() }],
      access_token:'t'+i });
  });
  D.client_contacts.push({ id:'k1', client_id:'c1', name:'Mr Lim', role:'Marketing Manager',
    phone:'012-345 6789', whatsapp:'60123456789', email:'lim@lamancitra.com', lang:'en', is_primary:true });
  D.client_contacts.push({ id:'k2', client_id:'c1', name:'Ms Tan', role:'Admin',
    phone:'017-222 8888', email:'tan@lamancitra.com', lang:'zh', is_primary:false });
  D.campaigns.push({ id:'cq', client_id:'c1', title:'Example Gardens phase 2', slots:10,
    state:'production', deliverable:'video', push_format:'site_visit', access_token:'Q1' });
  window.__persist && window.__persist(); })();`;
(async () => {
  const b = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium-1194/chrome-linux/chrome' });
  const ctx = await b.newContext({ viewport: { width: 1440, height: 1000 } });
  const p = await ctx.newPage();
  await p.route('**/supabase-js*/**', r => r.fulfill({ contentType: 'application/javascript', body: STUB + SEED }));
  await p.route('**/qrcode*.js', r => r.fulfill({ contentType: 'application/javascript', body: 'window.QRCode=function(){};window.QRCode.CorrectLevel={H:2};' }));
  await p.route('https://mycdn.adspace.me/**', r => r.fulfill({ status: 404, body: '' }));
  await p.goto('http://127.0.0.1:8899/admin/?s=clients', { waitUntil: 'networkidle' });
  await p.evaluate(() => window.__signIn('adspacestudios@gmail.com'));
  await p.waitForTimeout(900);
  await p.screenshot({ path: process.argv[2] + '/d-crm-list.png' });
  await p.locator('#crmList .crm-row').first().click(); await p.waitForTimeout(800);
  await p.screenshot({ path: process.argv[2] + '/d-crm-client.png', fullPage: true });
  await p.locator('#crmTabs [data-pane="billing"]').click(); await p.waitForTimeout(300);
  await p.locator('#crmBillBody').screenshot({ path: process.argv[2] + '/d-billing.png' });
  await p.locator('#crmAddContact').click(); await p.waitForTimeout(300);
  await p.locator('#crmContactBox').screenshot({ path: process.argv[2] + '/d-contactform.png' });
  // the two admin forms from the screenshots
  await p.goto('http://127.0.0.1:8899/admin/?s=campaigns&campaign=cq', { waitUntil: 'networkidle' });
  await p.evaluate(() => window.__signIn('adspacestudios@gmail.com'));
  await p.waitForTimeout(900);
  await p.locator('#invoiceToggle').click(); await p.waitForTimeout(300);
  await p.locator('#invoiceBody').screenshot({ path: process.argv[2] + '/d-invoice.png' });
  await p.locator('#campEdit').click(); await p.waitForTimeout(400);
  await p.locator('#addCampBox').screenshot({ path: process.argv[2] + '/d-campform.png' });
  await b.close();
  console.log('desktop shots written');
})();
