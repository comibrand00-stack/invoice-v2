const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');

const INVOICE = path.join(__dirname, '..', 'invoice.html');

function boot(){
  let html = fs.readFileSync(INVOICE, 'utf8');
  html = html.replace(/<script src="https:[^"]*"><\/script>/, '');
  return new JSDOM(html, { runScripts:'dangerously', url:'https://local.test/invoice.html' });
}

test('settings modal has an export backup button', () => {
  const dom = boot(); const d = dom.window.document;
  const btn = d.getElementById('exportBackup');
  assert.ok(btn, '#exportBackup exists');
  assert.strictEqual(btn.textContent.trim(), '↓');
  assert.strictEqual(btn.title, 'تصدير نسخة احتياطية');
});

test('settings action buttons use symbols with Arabic tooltips', () => {
  const dom = boot(); const d = dom.window.document;
  const expect = (sel, text, title) => {
    const b = d.querySelector(sel);
    assert.ok(b, sel + ' exists');
    assert.strictEqual(b.textContent.trim(), text, sel + ' symbol');
    assert.strictEqual(b.title, title, sel + ' tooltip');
    assert.strictEqual(b.getAttribute('aria-label'), title, sel + ' aria-label');
  };
  expect('#settingsClose', '×', 'إغلاق');
  expect('#exportBackup', '↓', 'تصدير نسخة احتياطية');
  expect('#restoreBackup', '↑', 'استعادة من نسخة احتياطية');
  expect('#resetSettings', '↺', 'استعادة الافتراضية');
});

test('buildBackup contains every stored data key with version and timestamp', () => {
  const dom = boot(); const w = dom.window;
  w.localStorage.setItem('invoice_settings_v1', JSON.stringify({ font:'Tahoma', tableFont:16, rows:20, rowHeight:30, units:['كغ'] }));
  w.localStorage.setItem('invoice_zoom_v1', '120');
  w.localStorage.setItem('invoice_items_v1', JSON.stringify([{ name:'صنف', units:[] }]));
  w.localStorage.setItem('invoice_history_v1', JSON.stringify([{ id:'inv_1', no:'1', customer:'أحمد', items:[], savedAt:1 }]));
  w.localStorage.setItem('invoice_customers_v1', JSON.stringify(['أحمد']));
  w.localStorage.setItem('invoice_draft_v1', JSON.stringify({ customer:'مسودة', items:[] }));
  const b = JSON.parse(JSON.stringify(w.eval('buildBackup()')));
  assert.strictEqual(b.app, 'invoice-app');
  assert.strictEqual(b.version, w.eval('APP_VERSION').replace(/^x/, ''));
  assert.ok(!isNaN(Date.parse(b.exportedAt)), 'exportedAt is an ISO date');
  assert.deepStrictEqual(Object.keys(b.data).sort(), [
    'invoice_customers_v1', 'invoice_draft_v1', 'invoice_history_v1',
    'invoice_items_v1', 'invoice_settings_v1', 'invoice_zoom_v1'
  ]);
  assert.deepStrictEqual(b.data.invoice_settings_v1.units, ['كغ']);
  assert.deepStrictEqual(b.data.invoice_history_v1[0].customer, 'أحمد');
});

test('backup filename is dated', () => {
  const dom = boot(); const w = dom.window;
  const name = w.eval("backupFilename(new Date('2026-12-21T05:00:00Z'))");
  assert.strictEqual(name, 'invoice-backup-2026-12-21.json');
});

test('exportBackup downloads the JSON file', () => {
  const dom = boot(); const w = dom.window;
  w.eval(`window.__blobText = null; window.__clicked = null;
    URL.createObjectURL = (b) => { window.__blob = b; return 'blob:test'; };
    URL.revokeObjectURL = () => {};
    HTMLAnchorElement.prototype.click = function(){ window.__clicked = { href:this.href, download:this.download }; };`);
  w.localStorage.setItem('invoice_customers_v1', JSON.stringify(['سارة']));
  w.eval('exportBackup()');
  const clicked = JSON.parse(JSON.stringify(w.eval('window.__clicked')));
  assert.strictEqual(clicked.href, 'blob:test');
  assert.match(clicked.download, /^invoice-backup-\d{4}-\d{2}-\d{2}\.json$/);
  assert.strictEqual(w.eval('window.__blob.type'), 'application/json');
});

test('restore controls exist in the settings modal', () => {
  const dom = boot(); const d = dom.window.document;
  assert.ok(d.getElementById('restoreFile'), 'hidden file input exists');
  assert.strictEqual(d.getElementById('restoreFile').type, 'file');
  assert.strictEqual(d.getElementById('restoreBackup').textContent.trim(), '↑');
});

test('parseBackup rejects files that are not app backups', () => {
  const dom = boot(); const w = dom.window;
  assert.throws(() => w.eval("parseBackup('{\"a\":1}')"));
  assert.throws(() => w.eval("parseBackup('not json')"));
});

test('parseBackup keeps only known data keys', () => {
  const dom = boot(); const w = dom.window;
  const b = JSON.parse(JSON.stringify(w.eval(
    "parseBackup('{\"app\":\"invoice-app\",\"data\":{\"invoice_items_v1\":[1],\"evil\":2}}')")));
  assert.deepStrictEqual(Object.keys(b.data), ['invoice_items_v1']);
});

test('restoreBackup writes local data, updates caches and pushes to the server', () => {
  const dom = boot(); const w = dom.window;
  w.localStorage.setItem('invoice_settings_v1', JSON.stringify({ font:'Tahoma', tableFont:16, rows:20, rowHeight:30, units:['كغ'] }));
  w.localStorage.setItem('invoice_items_v1', JSON.stringify([{ name:'صنف مستعاد', units:[] }]));
  w.localStorage.setItem('invoice_history_v1', JSON.stringify([{ id:'inv_9', no:'9', date:'01-01-2026', customer:'أحمد', items:[], savedAt:1 }]));
  w.localStorage.setItem('invoice_customers_v1', JSON.stringify(['أحمد']));
  const backup = w.eval('JSON.stringify(buildBackup())');
  w.eval("localStorage.clear(); SETTINGS.font='Arial'; itemsCache=[]; customersCache=[]; historyCache=[];");
  w.eval("window.__up=[]; window.__del=[]; rowUpsert=(t,r)=>window.__up.push([t,r]); rowDelete=(...a)=>window.__del.push(a);");
  w.eval('restoreBackup(parseBackup(' + JSON.stringify(backup) + '))');
  assert.strictEqual(w.eval('SETTINGS.font'), 'Tahoma');
  assert.deepStrictEqual(JSON.parse(JSON.stringify(w.eval('SETTINGS.units'))), ['كغ']);
  assert.strictEqual(JSON.parse(w.localStorage.getItem('invoice_settings_v1')).font, 'Tahoma');
  assert.strictEqual(w.eval('itemsCache.length'), 1);
  const tables = new Set(JSON.parse(JSON.stringify(w.eval('window.__up'))).map(x => x[0]));
  ['items', 'customers', 'invoices', 'app_settings'].forEach(t => assert.ok(tables.has(t), 'pushed ' + t));
  assert.deepStrictEqual(JSON.parse(JSON.stringify(w.eval('window.__del'))), [], 'never deletes');
});

test('backupSummary reports counts', () => {
  const dom = boot(); const w = dom.window;
  w.eval("window.__b = parseBackup('{\"app\":\"invoice-app\",\"exportedAt\":\"2026-12-21T05:00:00Z\",\"data\":{\"invoice_history_v1\":[{\"id\":\"i1\"},{\"id\":\"i2\"}],\"invoice_items_v1\":[{\"name\":\"a\"}],\"invoice_customers_v1\":[\"a\",\"b\",\"c\"]}}')");
  const s = w.eval('backupSummary(window.__b)');
  assert.ok(s.includes('فواتير: 2'), s);
  assert.ok(s.includes('أصناف: 1'), s);
  assert.ok(s.includes('عملاء: 3'), s);
  assert.ok(s.includes('2026-12-21'), s);
});

