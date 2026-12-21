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

const SEED = [{
  id:'inv_1', no:'1025', date:'20-12-2026', customer:'أحمد', savedAt: 1766200000000,
  items:[
    { name:'قطعة برادة', unit:'كغ', qty:'50', price:'5' },
    { name:'لابتوب ايسر', unit:'قطعة', qty:'1', price:'1200' }
  ]
}];

function seed(dom, history, items){
  const w = dom.window;
  w.eval('historyCache = ' + JSON.stringify(history) + '; itemsCache = ' + JSON.stringify(items || []) + '; renderHistory();');
}

test('invoice row has an expand toggle and detail row is hidden initially', () => {
  const dom = boot();
  seed(dom, SEED);
  const d = dom.window.document;
  const rows = d.querySelectorAll('#historyBody > tr');
  assert.strictEqual(rows.length, 2); // main row + detail row
  const toggle = rows[0].querySelector('button[data-act="expand"]');
  assert.ok(toggle, 'main row has expand toggle');
  assert.ok(rows[1].classList.contains('hist-detail'));
  assert.strictEqual(rows[1].style.display, 'none');
});

test('expand toggles independently per row and collapses back', () => {
  const dom = boot();
  const w = dom.window, d = w.document;
  seed(dom, SEED.concat([{ id:'inv_2', no:'1026', date:'21-12-2026', customer:'خالد', savedAt: 1766300000000, items:[] }]));
  const click = sel => d.querySelector(sel).click();
  click('button[data-act="expand"][data-i="0"]');
  assert.strictEqual(d.querySelector('tr.hist-detail[data-d-i="0"]').style.display, '');
  click('button[data-act="expand"][data-i="1"]');           // open second too
  assert.strictEqual(d.querySelector('tr.hist-detail[data-d-i="1"]').style.display, '');
  assert.strictEqual(d.querySelector('tr.hist-detail[data-d-i="0"]').style.display, ''); // still open
  click('button[data-act="expand"][data-i="0"]');           // collapse first
  assert.strictEqual(d.querySelector('tr.hist-detail[data-d-i="0"]').style.display, 'none');
  assert.strictEqual(d.querySelector('tr.hist-detail[data-d-i="1"]').style.display, ''); // unaffected
  assert.strictEqual(d.querySelector('button[data-act="expand"][data-i="0"]').textContent, '▼');
});

test('detail row lists items with name, unit, qty, price and an hadd button', () => {
  const dom = boot();
  seed(dom, SEED);
  const d = dom.window.document;
  d.querySelector('button[data-act="expand"][data-i="0"]').click();
  const detail = d.querySelector('tr.hist-detail[data-d-i="0"]');
  const itemRows = detail.querySelectorAll('tr[data-j]');
  assert.strictEqual(itemRows.length, 2);
  const first = itemRows[0];
  assert.ok(first.textContent.includes('قطعة برادة'));
  assert.ok(first.textContent.includes('كغ'));
  assert.ok(first.textContent.includes('50'));
  assert.ok(first.textContent.includes('5'));
  const btn = first.querySelector('button[data-act="hadd"][data-i="0"][data-j="0"]');
  assert.ok(btn, 'hadd button present with data-i/data-j');
  assert.strictEqual(btn.title, 'إضافة لقائمة الأصناف');
});

test('invoice with zero items shows empty message and no hadd buttons', () => {
  const dom = boot();
  seed(dom, [{ id:'inv_2', no:'1026', date:'21-12-2026', customer:'خالد', savedAt: 1766300000000, items:[] }]);
  const d = dom.window.document;
  d.querySelector('button[data-act="expand"][data-i="0"]').click();
  const detail = d.querySelector('tr.hist-detail[data-d-i="0"]');
  assert.ok(detail.textContent.includes('لا توجد أصناف في هذه الفاتورة'));
  assert.strictEqual(detail.querySelectorAll('button[data-act="hadd"]').length, 0);
});

test('detail row escapes item names', () => {
  const dom = boot();
  seed(dom, [{ id:'inv_3', no:'1027', date:'22-12-2026', customer:'<img src=x>', savedAt: 1766400000000,
    items:[{ name:'<b>صنف</b>', unit:'كغ', qty:'1', price:'2' }] }]);
  const d = dom.window.document;
  d.querySelector('button[data-act="expand"][data-i="0"]').click();
  const detail = d.querySelector('tr.hist-detail[data-d-i="0"]');
  assert.strictEqual(detail.querySelector('td img'), null, 'no element created from name');
  assert.ok(detail.textContent.includes('<b>صنف</b>'), 'markup shows as literal text');
});

test('expand state follows the invoice id when a row above is deleted', () => {
  const dom = boot();
  // newest first: inv_2 at index 0, inv_1 at index 1
  seed(dom, SEED.concat([{ id:'inv_2', no:'1026', date:'21-12-2026', customer:'خالد', savedAt: 1766300000000,
    items:[{ name:'قلم', unit:'قطعة', qty:'2', price:'3' }] }]));
  const w = dom.window, d = w.document;
  d.querySelector('button[data-act="expand"][data-i="1"]').click(); // expand inv_1
  assert.strictEqual(d.querySelector('tr.hist-detail[data-d-i="1"]').style.display, '');
  w.eval("historyCache = historyCache.filter(x => x.id !== 'inv_2'); renderHistory();");
  const rows = d.querySelectorAll('#historyBody > tr');
  assert.strictEqual(rows.length, 2); // remaining invoice + its detail row
  const detail = d.querySelector('tr.hist-detail[data-d-i="0"]');
  assert.strictEqual(detail.style.display, '', 'inv_1 stays expanded after its row index shifted');
  assert.ok(detail.textContent.includes('قطعة برادة'), 'expanded detail belongs to inv_1');
  d.querySelector('button[data-act="expand"][data-i="0"]').click(); // collapse by id
  assert.strictEqual(d.querySelector('tr.hist-detail[data-d-i="0"]').style.display, 'none');
});

test('numeric zero qty and price render as 0', () => {
  const dom = boot();
  seed(dom, [{ id:'inv_4', no:'1028', date:'23-12-2026', customer:'سالم', savedAt: 1766500000000,
    items:[{ name:'هدية', unit:'قطعة', qty: 0, price: 0 }] }]);
  const d = dom.window.document;
  d.querySelector('button[data-act="expand"][data-i="0"]').click();
  const tds = d.querySelectorAll('tr.hist-detail[data-d-i="0"] tr[data-j] td');
  assert.strictEqual(tds[2].textContent, '0');
  assert.strictEqual(tds[3].textContent, '0');
});

test('records without id fall back to index for expand state', () => {
  const dom = boot();
  seed(dom, [{ no:'2001', date:'20-12-2026', customer:'بدون معرف', savedAt: 1766200000000, items:[] }]);
  const d = dom.window.document;
  d.querySelector('button[data-act="expand"][data-i="0"]').click();
  assert.strictEqual(d.querySelector('tr.hist-detail[data-d-i="0"]').style.display, '');
  d.querySelector('button[data-act="expand"][data-i="0"]').click();
  assert.strictEqual(d.querySelector('tr.hist-detail[data-d-i="0"]').style.display, 'none');
});

test('+ adds new item via catalog save path', () => {
  const dom = boot();
  const w = dom.window, d = w.document;
  seed(dom, SEED, []);
  d.querySelector('button[data-act="expand"][data-i="0"]').click();
  d.querySelector('button[data-act="hadd"][data-i="0"][data-j="0"]').click();
  const saved = JSON.parse(w.localStorage.getItem('invoice_items_v1'));
  assert.strictEqual(saved.length, 1);
  assert.strictEqual(saved[0].name, 'قطعة برادة');
  assert.deepStrictEqual(saved[0].units, []); // name only: units live in settings now
  const loaded = w.eval('loadItems()');
  assert.strictEqual(loaded.length, 1);
  const btn = d.querySelector('button[data-act="hadd"][data-i="0"][data-j="0"]');
  assert.strictEqual(btn.disabled, true);
  assert.strictEqual(btn.textContent.trim(), 'تمت الإضافة');
  assert.strictEqual(btn.title, 'تمت الإضافة');
  assert.ok(btn.classList.contains('gray'));
});

test('existing catalog name renders disabled ✓ and catalog unchanged after click', () => {
  const dom = boot();
  const w = dom.window, d = w.document;
  const before = [{ name:'قطعة برادة', units:[{ unit:'كغ', price:'9' }] }];
  seed(dom, SEED, before);
  d.querySelector('button[data-act="expand"][data-i="0"]').click();
  const btn = d.querySelector('button[data-act="hadd"][data-i="0"][data-j="0"]');
  assert.strictEqual(btn.disabled, true);
  assert.strictEqual(btn.textContent.trim(), '✓');
  btn.click();
  assert.deepStrictEqual(JSON.parse(JSON.stringify(w.eval('loadItems()'))), before, 'catalog untouched');
});

test('line with empty unit still adds the name', () => {
  const dom = boot();
  const w = dom.window, d = w.document;
  seed(dom, [{ id:'inv_4', no:'1028', date:'22-12-2026', customer:'x', savedAt: 1766500000000,
    items:[{ name:'صنف بلا وحدة', unit:'', qty:'1', price:'3' }] }], []);
  d.querySelector('button[data-act="expand"][data-i="0"]').click();
  const btn = d.querySelector('button[data-act="hadd"][data-i="0"][data-j="0"]');
  assert.strictEqual(btn.disabled, false);
  btn.click();
  const saved = JSON.parse(w.localStorage.getItem('invoice_items_v1'));
  assert.deepStrictEqual(saved, [{ name:'صنف بلا وحدة', units:[] }]);
});

test('stale + on another open row flips to ✓ in place and does not duplicate', () => {
  const dom = boot();
  const w = dom.window, d = w.document;
  const line = { name:'قطعة برادة', unit:'كغ', qty:'50', price:'5' };
  seed(dom, [
    { id:'inv_1', no:'1025', date:'20-12-2026', customer:'أحمد', savedAt: 1766200000000, items:[line] },
    { id:'inv_2', no:'1026', date:'21-12-2026', customer:'خالد', savedAt: 1766300000000, items:[line] }
  ], []);
  d.querySelector('button[data-act="expand"][data-i="0"]').click();
  d.querySelector('button[data-act="expand"][data-i="1"]').click();
  const first = d.querySelector('button[data-act="hadd"][data-i="0"][data-j="0"]');
  const second = d.querySelector('button[data-act="hadd"][data-i="1"][data-j="0"]');
  first.click();
  assert.strictEqual(w.eval('loadItems().length'), 1);
  assert.strictEqual(second.disabled, false, 'other open row not re-rendered');
  second.click();
  assert.strictEqual(d.querySelector('button[data-act="hadd"][data-i="1"][data-j="0"]'), second, 'flipped in place, no re-render');
  assert.strictEqual(second.disabled, true);
  assert.strictEqual(second.textContent.trim(), '✓');
  assert.strictEqual(second.title, 'موجود');
  assert.ok(second.classList.contains('gray'));
  assert.strictEqual(first.textContent.trim(), 'تمت الإضافة');
  assert.strictEqual(w.eval('loadItems().length'), 1);
});

test('history search filters by number, customer and date with Arabic normalization', () => {
  const dom = boot(); const w = dom.window, d = w.document;
  seed(dom, [
    { id:'inv_1', no:'1025', date:'20-12-2026', customer:'أحمد', savedAt:3, items:[] },
    { id:'inv_2', no:'1026', date:'21-12-2026', customer:'خالد', savedAt:2, items:[] },
    { id:'inv_3', no:'1027', date:'22-01-2027', customer:'سارة', savedAt:1, items:[] }
  ]);
  w.eval('openHistory()');
  const input = d.getElementById('historySearch');
  const mainRows = () => [...d.querySelectorAll('#historyBody > tr:not(.hist-detail)')];
  const type = t => { input.value = t; input.dispatchEvent(new w.Event('input', { bubbles:true })); };
  type('1026');
  assert.strictEqual(mainRows().length, 1);
  assert.ok(mainRows()[0].textContent.includes('خالد'));
  type('احمد');                       // alef without hamza matches «أحمد»
  assert.strictEqual(mainRows().length, 1);
  assert.ok(mainRows()[0].textContent.includes('أحمد'));
  type('22-01');
  assert.strictEqual(mainRows().length, 1);
  assert.ok(mainRows()[0].textContent.includes('سارة'));
  type('zzz');
  assert.strictEqual(mainRows().length, 0);
  assert.strictEqual(d.getElementById('historyEmpty').style.display, 'block');
});

test('history search summary reflects filtered results and Esc clears it', () => {
  const dom = boot(); const w = dom.window, d = w.document;
  seed(dom, [
    { id:'inv_1', no:'1025', date:'20-12-2026', customer:'أحمد', savedAt:2,
      items:[{ name:'x', unit:'كغ', qty:'2', price:'10' }] },
    { id:'inv_2', no:'1026', date:'21-12-2026', customer:'خالد', savedAt:1, items:[] }
  ]);
  w.eval('openHistory()');
  const input = d.getElementById('historySearch');
  input.value = '1026';
  input.dispatchEvent(new w.Event('input', { bubbles:true }));
  const sum = d.getElementById('historySummary').textContent;
  assert.ok(sum.includes('عدد الفواتير: 1'), sum);
  assert.ok(sum.includes('مجموع القيمة: 0'), sum);
  input.dispatchEvent(new w.KeyboardEvent('keydown', { key:'Escape', bubbles:true }));
  assert.strictEqual(input.value, '');
  assert.strictEqual(d.querySelectorAll('#historyBody > tr:not(.hist-detail)').length, 2);
});

test('opening history resets the search field', () => {
  const dom = boot(); const w = dom.window, d = w.document;
  seed(dom, [{ id:'inv_1', no:'1025', date:'20-12-2026', customer:'أحمد', savedAt:1, items:[] }]);
  w.eval('openHistory()');
  const input = d.getElementById('historySearch');
  input.value = '1025';
  input.dispatchEvent(new w.Event('input', { bubbles:true }));
  w.eval('closeHistory(); openHistory()');
  assert.strictEqual(input.value, '');
});
