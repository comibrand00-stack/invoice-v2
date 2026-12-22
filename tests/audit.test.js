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

test('a structurally malformed backup is sanitized before it can crash the app', () => {
  const dom = boot(); const w = dom.window;
  const b = w.eval(`parseBackup(JSON.stringify({ app:'invoice-app', data:{
    invoice_history_v1: ['not-an-invoice', { id:'inv_1', items:'abc', customer:5 }],
    invoice_items_v1: [null, { name:'صنف', units:'bad' }],
    invoice_customers_v1: [1, '  أحمد  '],
    invoice_settings_v1: { font:'X', rows:9999 },
    invoice_zoom_v1: 5000
  }}))`);
  const data = JSON.parse(JSON.stringify(b.data));
  assert.strictEqual(data.invoice_history_v1.length, 1);
  assert.deepStrictEqual(data.invoice_history_v1[0].items, []);
  assert.strictEqual(data.invoice_history_v1[0].customer, '5');
  assert.deepStrictEqual(data.invoice_items_v1, [{ name:'صنف', units:[] }]);
  assert.deepStrictEqual(data.invoice_customers_v1, ['أحمد']);
  assert.strictEqual(data.invoice_settings_v1.rows, 50);
  assert.strictEqual(data.invoice_zoom_v1, 150);
});

test('oversized backup files are refused', () => {
  const dom = boot(); const w = dom.window;
  assert.strictEqual(w.eval('backupFileTooLarge(6 * 1024 * 1024)'), true);
  assert.strictEqual(w.eval('backupFileTooLarge(1024)'), false);
});

test('return quantity can never go negative for a negative original qty', () => {
  const dom = boot(); const w = dom.window, d = w.document;
  w.eval('historyCache = ' + JSON.stringify([{ id:'inv_1', no:'1', customer:'x', savedAt:1,
    items:[{ name:'أ', unit:'كغ', qty:'-3', price:'10' }] }]) + '; renderHistory(); openCredit(0);');
  const input = d.querySelector('#creditBody .creditQty');
  input.value = '5';
  input.dispatchEvent(new w.Event('input', { bubbles:true }));
  assert.strictEqual(d.getElementById('creditTotal').textContent, '0');
});

test('renumbering is stable for equal savedAt values', () => {
  const dom = boot(); const w = dom.window;
  w.eval(`historyCache = [
    { id:'b', no:'', savedAt:5, items:[], customer:'x' },
    { id:'a', no:'', savedAt:5, items:[], customer:'y' }
  ]; renumberInvoices();`);
  const byId = {};
  JSON.parse(w.localStorage.getItem('invoice_history_v1')).forEach(v => { byId[v.id] = v.no; });
  assert.strictEqual(byId.a, 'inv-00001');
  assert.strictEqual(byId.b, 'inv-00002');
});
