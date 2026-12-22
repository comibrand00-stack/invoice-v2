const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');

const INVOICE = path.join(__dirname, '..', 'invoice.html');
const SQL = path.join(__dirname, '..', 'supabase_paid_setup.sql');

function boot(){
  let html = fs.readFileSync(INVOICE, 'utf8');
  html = html.replace(/<script src="https:[^"]*"><\/script>/, '');
  return new JSDOM(html, { runScripts:'dangerously', url:'https://local.test/invoice.html' });
}

const HIST = [
  { id:'inv_1', no:'1', date:'01-01-2026', customer:'أحمد', savedAt:3, paid:50, items:[{ name:'أ', unit:'كغ', qty:'2', price:'50' }] },
  { id:'inv_2', no:'2', date:'02-01-2026', customer:'أحمد', savedAt:2, items:[{ name:'ب', unit:'كغ', qty:'1', price:'30' }] },
  { id:'inv_3', no:'3', date:'03-01-2026', customer:'سارة', savedAt:1, paid:40, items:[{ name:'ج', unit:'كغ', qty:'2', price:'20' }] }
];
const json = v => JSON.parse(JSON.stringify(v));

test('invoice status derives unknown/unpaid/partial/paid and due', () => {
  const dom = boot(); const w = dom.window;
  assert.strictEqual(w.eval("invStatus({ items:[{qty:'1',price:'10'}] }).label"), 'غير محددة');
  assert.strictEqual(w.eval("invStatus({ paid:0, items:[{qty:'1',price:'10'}] }).label"), 'غير مدفوعة');
  assert.strictEqual(w.eval("invStatus({ paid:5, items:[{qty:'1',price:'10'}] }).label"), 'جزئية');
  assert.strictEqual(w.eval("invStatus({ paid:5, items:[{qty:'1',price:'10'}] }).symbol"), '◐');
  assert.strictEqual(w.eval("invStatus({ kind:'credit', items:[] }).symbol"), '↩');
  assert.strictEqual(w.eval("invStatus({ paid:10, items:[{qty:'1',price:'10'}] }).label"), 'مدفوعة');
  assert.strictEqual(w.eval("invDue({ paid:5, items:[{qty:'1',price:'10'}] })"), 5);
  assert.strictEqual(w.eval("invDue({ items:[{qty:'1',price:'10'}] })"), null);
  assert.strictEqual(w.eval("invDue({ paid:20, items:[{qty:'1',price:'10'}] })"), 0);
});

test('history shows the status and quick pay updates the record', () => {
  const dom = boot(); const w = dom.window, d = w.document;
  w.eval('historyCache = ' + JSON.stringify(HIST) + '; renderHistory();');
  const rows = [...d.querySelectorAll('#historyBody > tr:not(.hist-detail)')];
  const btnOf = r => r.querySelector('button[data-act="pay"]');
  assert.strictEqual(btnOf(rows[0]).textContent, '◐');
  assert.strictEqual(btnOf(rows[0]).title, 'جزئية');
  assert.strictEqual(btnOf(rows[1]).textContent, '–');
  assert.strictEqual(btnOf(rows[1]).title, 'غير محددة');
  assert.strictEqual(btnOf(rows[2]).textContent, '✓');
  assert.strictEqual(btnOf(rows[2]).title, 'مدفوعة');
  w.eval("window.prompt = () => '100'; window.__up = []; rowUpsert = (t, r) => window.__up.push([t, r]);");
  d.querySelector('button[data-act="pay"][data-i="0"]').click();
  const saved = JSON.parse(w.localStorage.getItem('invoice_history_v1'));
  assert.strictEqual(saved.find(x => x.id === 'inv_1').paid, 100);
  assert.strictEqual(w.eval('window.__up[0][0]'), 'invoices');
  assert.strictEqual(w.eval('window.__up[0][1].paid'), 100);
});

test('cancelling the pay prompt changes nothing', () => {
  const dom = boot(); const w = dom.window, d = w.document;
  w.eval('historyCache = ' + JSON.stringify(HIST) + '; renderHistory(); window.prompt = () => null;');
  d.querySelector('button[data-act="pay"][data-i="0"]').click();
  assert.strictEqual(w.localStorage.getItem('invoice_history_v1'), null);
});

test('customer stats exclude unknown invoices from due and sum paid', () => {
  const dom = boot(); const w = dom.window;
  w.eval('historyCache = ' + JSON.stringify(HIST) + '; customersCache = ["أحمد","سارة"]; renderCustomers();');
  const s = json(w.eval('customerStats()'));
  const ahmed = s.find(x => x.name === 'أحمد');
  assert.strictEqual(ahmed.total, 130);
  assert.strictEqual(ahmed.paid, 50);
  assert.strictEqual(ahmed.due, 50);
  assert.strictEqual(s.find(x => x.name === 'سارة').due, 0);
});

test('statement lists paid and remaining per invoice and totals them', () => {
  const dom = boot(); const w = dom.window, d = w.document;
  w.eval('historyCache = ' + JSON.stringify(HIST) + ';');
  w.eval("openStatement('أحمد')");
  const rows = [...d.querySelectorAll('#statementBody tr')];
  assert.strictEqual(rows.length, 2);
  assert.ok(rows[1].textContent.includes('50'), 'paid/remaining of the defined invoice');
  assert.strictEqual(d.getElementById('statementDue').textContent, '50');
  assert.strictEqual(d.getElementById('statementPaid').textContent, '50');
});

test('saving keeps the paid value of the record and new invoices start unspecified', () => {
  const dom = boot(); const w = dom.window, d = w.document;
  w.eval("historyCache = [{ id:'inv_1', no:'inv-00001', customer:'أحمد', savedAt:1, paid:50, items:[] }]; currentId = 'inv_1'; fillForm(historyCache[0]);");
  w.eval('saveInvoice(true)');
  let saved = JSON.parse(w.localStorage.getItem('invoice_history_v1'));
  assert.strictEqual(saved.find(x => x.id === 'inv_1').paid, 50, 'edit keeps paid');
  w.eval("currentId = null; document.getElementById('customer').value = 'عميل جديد'; saveInvoice(true);");
  saved = JSON.parse(w.localStorage.getItem('invoice_history_v1'));
  const fresh = saved.find(x => x.customer === 'عميل جديد');
  assert.ok(fresh);
  assert.ok(fresh.paid === undefined || fresh.paid === null || fresh.paid === '', 'new invoice is unspecified');
});

test('invoiceRow sends paid as number or null', () => {
  const dom = boot(); const w = dom.window;
  assert.strictEqual(w.eval("invoiceRow({ id:'x', items:[], paid:'25' }).paid"), 25);
  assert.strictEqual(w.eval("invoiceRow({ id:'x', items:[] }).paid"), null);
});

test('paid SQL only adds a nullable column', () => {
  const sql = fs.readFileSync(SQL, 'utf8');
  assert.ok(sql.includes('alter table public.invoices add column if not exists paid numeric'));
  assert.ok(!/drop|delete|update|truncate/i.test(sql), 'no destructive statements');
});
