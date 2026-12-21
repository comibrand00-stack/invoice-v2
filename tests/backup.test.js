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
  assert.strictEqual(btn.textContent.trim(), 'تصدير نسخة احتياطية');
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
