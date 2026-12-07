/* Render one quotation PDF (the console's draw) to PNGs.
 *   node render.js <quotepdf.js path | live> <outdir> [case]
 */
const fs = require('fs');
const path = require('path');
const { chromium } = require('/opt/node22/lib/node_modules/playwright');
const T = '/home/user/digital-form/tests';
const VARIANT = process.argv[2], OUT = process.argv[3], CASE = process.argv[4] || 'main';
const BASE = 'http://127.0.0.1:8899';
const STUB = fs.readFileSync(T + '/stub2.js', 'utf8');
const SEED = JSON.parse(fs.readFileSync(T + '/fixtures/quote-web.json', 'utf8')).seed;
const LIB = (p) => fs.readFileSync(path.join(T, 'pdfx/node_modules', p), 'utf8');
const STYLE = process.argv[5] || 'A';
const NOW = new Date('2026-12-07T02:00:00Z');
fs.mkdirSync(OUT, { recursive: true });

(async () => {
  const b = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium' });
  const ctx = await b.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block' });
  const p = await ctx.newPage();
  await p.clock.setFixedTime(NOW);
  await p.addInitScript(s => { window.__QSTYLE = s; }, STYLE);
  p.on('pageerror', e => console.log('PAGEERROR ' + e.message));
  p.on('console', m => { if (m.type() === 'error') console.log('CONSOLE ' + m.text()); });
  await p.route('**/supabase-js*/**', r => r.fulfill({ contentType: 'application/javascript', body: STUB + SEED }));
  await p.route('**/pdf-lib*', r => r.fulfill({ contentType: 'application/javascript', body: LIB('pdf-lib/dist/pdf-lib.min.js') }));
  await p.route('**/fontkit*', r => r.fulfill({ contentType: 'application/javascript', body: LIB('@pdf-lib/fontkit/dist/fontkit.umd.min.js') }));
  await p.route('**/qrcode*.js', r => r.fulfill({ contentType: 'application/javascript', body: 'window.QRCode=function(){};window.QRCode.CorrectLevel={H:2};' }));
  await p.route('https://mycdn.adspace.me/**', r => r.fulfill({ status: 404, body: '' }));
  if (VARIANT !== 'live') {
    const body = fs.readFileSync(VARIANT, 'utf8');
    await p.route(/\/js\/quotepdf\.js/, r => r.fulfill({ contentType: 'application/javascript', body }));
  }
  await p.goto(BASE + '/admin/?s=clients', { waitUntil: 'networkidle' });
  await p.evaluate(e => window.__signIn(e), 'adspacestudios@gmail.com');
  await p.waitForTimeout(1500);
  await p.evaluate(() => window.ADspaceAdmin.need('*'));
  await p.waitForTimeout(800);
  const res = await p.evaluate(async (CASE) => {
    const b64 = (u) => { let s = ''; u = new Uint8Array(u); for (let i = 0; i < u.length; i++) s += String.fromCharCode(u[i]); return btoa(s); };
    const plan = { kind: 'plan', label: 'Social Media Growth Package', basis: 'month', qty: 1, rate: 3800, months: 12, amount: 3800,
      detail: ['Content strategy and a monthly content calendar', '12 content pieces a month: 8 posts and 4 reels', 'Copywriting in English and Bahasa Malaysia',
        'Community management, Monday to Friday', 'Monthly performance report with recommendations'] };
    const reels = { kind: 'extra', label: 'Additional Short-form Reels', basis: 'month', qty: 2, rate: 450, months: 12, amount: 900,
      detail: ['Up to 60 seconds, edited with captions and licensed music'] };
    const shoot = { kind: 'once', label: 'Brand Photography, half day', basis: 'once', qty: 1, rate: 2500, amount: 2500,
      detail: ['On location in Johor Bahru, up to 4 hours', '30 retouched images'] };
    const m = { subtotal: 4700, term: -235, excl: 4465, sst: 357.2, incl: 4822.2 };
    const totals = { layout: 2, title: 'Social Media Management for 2027', term: 12, term_pct: -5, sst_pct: 8, pay_days: 14,
      commitment: 60566.4, month: m, once: { subtotal: 2500, sst: 200, incl: 2700 },
      addons: [{ name: 'Additional content piece', kind: 'extra', rate: 380, unit: 'per piece' }, { name: 'Raw footage', kind: 'extra', rate: 150, unit: 'per content piece' },
        { name: 'Extra revision round', kind: 'extra', rate: 120, unit: 'per round' }, { name: 'Translation, one added language', kind: 'extra', rate: 60, unit: 'per piece' }] };
    const q = { id: 'qt-mock', ref: 'ADP/QT2612-A01', version: '2.0.6', brand: 'Kopi Senja', issued_at: '2026-12-07T02:00:00Z', valid_until: '2027-01-06',
      lines: [plan, reels, shoot], totals };
    window.__DB.quotations = window.__DB.quotations || [];
    window.__DB.quotations.push({ id: 'qt-mock', ref: q.ref, doc_code: 'K7QX-M4PA' });
    const opts = { attention: 'Ms Tan Mei Ling', attentionRole: 'Marketing Director',
      to: { name: 'Kopi Senja Holdings Sdn Bhd', address: 'Lot 12, Jalan Harmonium 23/7\nTaman Desa Tebrau\n81100 Johor Bahru, Johor' },
      preparedBy: { name: 'Aiman Hakim', designation: 'Account Director', day: '2026-12-07' } };
    if (CASE === 'signed') opts.signed = { name: 'Tan Mei Ling', designation: 'Marketing Director', day: '2026-12-09', via: 'paper' };
    const blob = await window.ADspaceQuotePdf.draw(q, opts);
    return b64(await blob.arrayBuffer());
  }, CASE);
  const bytes = Buffer.from(res, 'base64');
  fs.writeFileSync(path.join(OUT, 'quote.pdf'), bytes);
  const r = await b.newPage({ viewport: { width: 900, height: 1200 } });
  await r.route('http://pdfjs.local/**', x => x.fulfill({ contentType: 'application/javascript', body: LIB('pdfjs-dist/legacy/build/' + x.request().url().split('/').pop()) }));
  await r.route('http://pdfjs.local/', x => x.fulfill({ contentType: 'text/html', body: '<html><body style="margin:0"></body></html>' }));
  await r.goto('http://pdfjs.local/');
  await r.addScriptTag({ url: 'http://pdfjs.local/pdf.min.js' });
  const pngs = await r.evaluate(async (b64) => {
    const lib = window.pdfjsLib; lib.GlobalWorkerOptions.workerSrc = 'http://pdfjs.local/pdf.worker.min.js';
    const d = await lib.getDocument({ data: Uint8Array.from(atob(b64), c => c.charCodeAt(0)) }).promise, out = [];
    for (let i = 1; i <= d.numPages; i++) {
      const pg = await d.getPage(i), vp = pg.getViewport({ scale: 2 }), c = document.createElement('canvas');
      c.width = vp.width; c.height = vp.height;
      const cx = c.getContext('2d'); cx.fillStyle = '#fff'; cx.fillRect(0, 0, c.width, c.height);
      await pg.render({ canvasContext: cx, viewport: vp }).promise;
      out.push(c.toDataURL('image/png').split(',')[1]);
    }
    return out;
  }, res);
  pngs.forEach((x, i) => fs.writeFileSync(path.join(OUT, 'p' + (i + 1) + '.png'), Buffer.from(x, 'base64')));
  console.log('pages ' + pngs.length);
  await b.close();
})().catch(e => { console.error('FAIL', e); process.exit(1); });
