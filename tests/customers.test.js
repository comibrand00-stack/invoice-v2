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

test('adding a customer persists locally and renders in the list', () => {
  const dom = boot(); const w = dom.window, d = w.document;
  d.getElementById('custName').value = 'سارة';
  w.eval('addCustomerManual()');
  assert.ok(JSON.parse(w.localStorage.getItem('invoice_customers_v1')).includes('سارة'));
  assert.ok([...d.querySelectorAll('#customersBody tr')].some(tr => tr.textContent.includes('سارة')));
});

test('deleting a customer removes it locally and calls rowDelete', () => {
  const dom = boot(); const w = dom.window, d = w.document;
  w.eval("customersCache = ['سارة']; window.confirm = () => true; window.__del = []; rowDelete = (...a) => window.__del.push(a); renderCustomers();");
  d.querySelector('#customersBody button[data-act="del"]').click();
  assert.deepStrictEqual(JSON.parse(w.localStorage.getItem('invoice_customers_v1')), []);
  assert.deepStrictEqual(JSON.parse(JSON.stringify(w.eval('window.__del'))), [['customers', 'name', 'سارة']]);
});

test('customer statement shows rows and total, and prints into printArea', async () => {
  const dom = boot(); const w = dom.window, d = w.document;
  w.eval('window.print = () => {};');
  w.eval("historyCache = [ { id:'inv_1', no:'1', date:'01-01-2026', customer:'أحمد', items:[{name:'x', unit:'كغ', qty:'2', price:'10'}], savedAt: 1 } ]; customersCache = ['أحمد'];");
  w.eval("openStatement('أحمد')");
  assert.strictEqual(d.getElementById('statementTotal').textContent, '20');
  assert.strictEqual(d.querySelectorAll('#statementBody tr').length, 1);
  w.eval('printStatement()');
  await new Promise(r => setTimeout(r, 150));
  const area = d.getElementById('printArea');
  assert.ok(area.textContent.includes('كشف حساب'));
  assert.ok(area.textContent.includes('أحمد'));
  assert.ok(area.textContent.includes('20'));
});

test('item statement counts qty and value from history', () => {
  const dom = boot(); const w = dom.window, d = w.document;
  w.eval("historyCache = [ { id:'inv_1', no:'1', date:'01-01-2026', customer:'أحمد', items:[{name:'صنف أ', unit:'كغ', qty:'3', price:'5'},{name:'صنف أ', unit:'كغ', qty:'2', price:'5'}], savedAt: 1 } ];");
  w.eval("openItemStatement('صنف أ')");
  assert.strictEqual(d.getElementById('itemStmtQty').textContent, '5');
  assert.strictEqual(d.getElementById('itemStmtTotal').textContent, '25');
  assert.strictEqual(d.querySelectorAll('#itemStmtBody tr').length, 2);
});

test('printing the invoice calls window.print and saves it', async () => {
  const dom = boot(); const w = dom.window, d = w.document;
  w.eval('window.__printed = 0; window.print = () => window.__printed++;');
  d.getElementById('customer').value = 'عميل طباعة';
  w.eval('printCurrent()');
  await new Promise(r => setTimeout(r, 200));
  assert.strictEqual(w.eval('window.__printed'), 1);
  const hist = JSON.parse(w.localStorage.getItem('invoice_history_v1'));
  assert.ok(hist.some(v => v.customer === 'عميل طباعة'));
});
