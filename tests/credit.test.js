const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');

const INVOICE = path.join(__dirname, '..', 'invoice.html');
const SQL = path.join(__dirname, '..', 'supabase_credit_setup.sql');

function boot(){
  let html = fs.readFileSync(INVOICE, 'utf8');
  html = html.replace(/<script src="https:[^"]*"><\/script>/, '');
  return new JSDOM(html, { runScripts:'dangerously', url:'https://local.test/invoice.html' });
}
const json = v => JSON.parse(JSON.stringify(v));

const ORIG = { id:'inv_1', no:'inv-00001', date:'01-01-2026', customer:'أحمد', savedAt:1,
  items:[{ name:'أ', unit:'كغ', qty:'2', price:'10' }, { name:'ب', unit:'كغ', qty:'1', price:'5' }] };

test('credit notes show as مرتجع and their due is negative', () => {
  const dom = boot(); const w = dom.window;
  assert.strictEqual(w.eval("invStatus({ kind:'credit', items:[] }).label"), 'مرتجع');
  assert.strictEqual(w.eval("invDue({ kind:'credit', items:[{qty:'-1',price:'30'}] })"), -30);
  assert.strictEqual(w.eval("invDue({ kind:'credit', paid:10, items:[{qty:'-1',price:'30'}] })"), -40);
});

test('customer stats let a credit reduce the remaining balance', () => {
  const dom = boot(); const w = dom.window;
  w.eval(`historyCache = [
    { id:'inv_1', customer:'أحمد', savedAt:3, paid:40, items:[{qty:'1',price:'100'}] },
    { id:'cred_1', customer:'أحمد', savedAt:2, kind:'credit', items:[{qty:'-1',price:'30'}] }
  ]; customersCache = ['أحمد'];`);
  const s = json(w.eval('customerStats()'))[0];
  assert.strictEqual(s.total, 70);
  assert.strictEqual(s.paid, 40);
  assert.strictEqual(s.due, 30);
  assert.strictEqual(s.count, 1, 'credit is not counted as an invoice');
});

test('credit modal lists the invoice items with return quantity inputs', () => {
  const dom = boot(); const w = dom.window, d = w.document;
  w.eval('historyCache = ' + JSON.stringify([ORIG]) + '; renderHistory(); openCredit(0);');
  assert.ok(d.getElementById('creditModal').classList.contains('open'));
  const rows = d.querySelectorAll('#creditBody tr');
  assert.strictEqual(rows.length, 2);
  assert.strictEqual(rows[0].querySelector('.creditQty').max, '2');
  assert.strictEqual(rows[1].querySelector('.creditQty').max, '1');
});

test('submitting a partial return creates a linked credit with negative qty', () => {
  const dom = boot(); const w = dom.window, d = w.document;
  w.eval('historyCache = ' + JSON.stringify([ORIG]) + '; renderHistory(); openCredit(0);');
  const input = d.querySelector('#creditBody .creditQty');
  input.value = '1';
  input.dispatchEvent(new w.Event('input', { bubbles:true }));
  assert.strictEqual(d.getElementById('creditTotal').textContent, '10');
  w.eval('submitCredit()');
  const saved = JSON.parse(w.localStorage.getItem('invoice_history_v1'));
  const credit = saved.find(x => x.kind === 'credit');
  assert.ok(credit, 'credit saved');
  assert.strictEqual(credit.refId, 'inv_1');
  assert.strictEqual(credit.no, 'cn-00001');
  assert.deepStrictEqual(credit.items, [{ name:'أ', unit:'كغ', qty:'-1', price:'10' }]);
  assert.strictEqual(credit.customer, 'أحمد');
  assert.strictEqual(saved.find(x => x.id === 'inv_1').no, 'inv-00001');
});

test('credit quantities are clamped to the original quantity', () => {
  const dom = boot(); const w = dom.window, d = w.document;
  w.eval('historyCache = ' + JSON.stringify([ORIG]) + '; renderHistory(); openCredit(0);');
  const input = d.querySelector('#creditBody .creditQty');
  input.value = '99';
  input.dispatchEvent(new w.Event('input', { bubbles:true }));
  assert.strictEqual(d.getElementById('creditTotal').textContent, '20');
  w.eval('submitCredit()');
  const credit = JSON.parse(w.localStorage.getItem('invoice_history_v1')).find(x => x.kind === 'credit');
  assert.deepStrictEqual(credit.items, [{ name:'أ', unit:'كغ', qty:'-2', price:'10' }]);
});

test('invoices and credits are numbered in separate sequences', () => {
  const dom = boot(); const w = dom.window;
  w.eval(`historyCache = [
    { id:'a', no:'', savedAt:1, items:[], customer:'x' },
    { id:'b', no:'', savedAt:2, kind:'credit', items:[{qty:'-1',price:'5'}], customer:'x' },
    { id:'c', no:'', savedAt:3, items:[], customer:'y' }
  ]; renumberInvoices();`);
  const nos = JSON.parse(w.localStorage.getItem('invoice_history_v1')).map(x => x.no);
  assert.deepStrictEqual(nos, ['inv-00001', 'cn-00001', 'inv-00002']);
});

test('credit SQL only adds nullable columns', () => {
  const sql = fs.readFileSync(SQL, 'utf8');
  assert.ok(sql.includes('alter table public.invoices add column if not exists kind text'));
  assert.ok(sql.includes('alter table public.invoices add column if not exists ref_id text'));
  assert.ok(!/drop|delete|update|truncate/i.test(sql), 'no destructive statements');
});
