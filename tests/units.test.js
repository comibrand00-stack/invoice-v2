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

function stubSB(w, row){
  w.eval(`SB_READY = true; OFFLINE_MODE = false;
    window.__pushes = [];
    sb = { from: (t) => ({ select: (c) => ({ eq: (k, v) => ({
      maybeSingle: () => Promise.resolve(${row === 'error'
        ? '{ data:null, error:{ message:"relation app_settings does not exist" } }'
        : row === null
        ? '{ data:null, error:null }'
        : `{ data:${JSON.stringify(row)}, error:null }`})
    })}) }) };`);
}

test('settings modal has units section with add input and chips', () => {
  const dom = boot(); const d = dom.window.document;
  assert.ok(d.getElementById('unitsInput'));
  assert.strictEqual(d.getElementById('unitsAdd').textContent.trim(), 'إضافة');
  assert.ok(d.getElementById('unitsChips'));
});

test('adding a unit trims, dedupes and persists', () => {
  const dom = boot(); const w = dom.window, d = w.document;
  d.getElementById('unitsInput').value = '  كغ  ';
  d.getElementById('unitsAdd').click();
  assert.deepStrictEqual(JSON.parse(JSON.stringify(w.eval('SETTINGS.units'))), ['كغ']);
  d.getElementById('unitsInput').value = 'كغ';
  d.getElementById('unitsAdd').click();
  assert.deepStrictEqual(JSON.parse(JSON.stringify(w.eval('SETTINGS.units'))), ['كغ']);
  assert.deepStrictEqual(JSON.parse(w.localStorage.getItem('invoice_settings_v1')).units, ['كغ']);
  assert.strictEqual(d.querySelectorAll('#unitsChips .unit-chip').length, 1);
});

test('removing a chip deletes the unit', () => {
  const dom = boot(); const w = dom.window, d = w.document;
  w.eval("SETTINGS.units = ['كغ','قطعة']; renderUnitChips();");
  d.querySelector('#unitsChips .unit-chip button').click();
  assert.deepStrictEqual(JSON.parse(JSON.stringify(w.eval('SETTINGS.units'))), ['قطعة']);
});

test('normalizeUnits cleans junk', () => {
  const dom = boot(); const w = dom.window;
  assert.deepStrictEqual(JSON.parse(JSON.stringify(w.eval("normalizeUnits([' كغ ', '', null, 'كغ', 5])"))), ['كغ','5']);
});

test('remote units are applied by pullDisplayPrefs', async () => {
  const dom = boot(); const w = dom.window;
  w.eval('localStorage.setItem("invoice_prefs_at_v1", "0");');
  stubSB(w, { value:{ font:'Arial', tableFont:14.5, rows:34, rowHeight:25, zoom:100, units:['لتر','كغ','لتر'], localAt:1 }, updated_at: 1 });
  await w.eval('pullDisplayPrefs()');
  await new Promise(r => setTimeout(r, 0));
  assert.deepStrictEqual(JSON.parse(JSON.stringify(w.eval('SETTINGS.units'))), ['لتر','كغ']);
});

test('unit suggestions come from settings units only', () => {
  const dom = boot(); const w = dom.window;
  w.eval("SETTINGS.units = ['كغ','لتر']; itemsCache = [{ name:'صنف قديم', units:[{unit:'علبة', price:'3'}] }];");
  assert.deepStrictEqual(JSON.parse(JSON.stringify(w.eval('distinctUnits()'))), ['كغ','لتر']);
  const pool = w.eval('unitSuggestPool(document.querySelector(".items-body td.col-unit"))');
  assert.deepStrictEqual(JSON.parse(JSON.stringify(pool)), ['كغ','لتر']);
});

test('items modal has no unit rows or units column', () => {
  const dom = boot(); const d = dom.window.document;
  assert.strictEqual(d.getElementById('unitRows'), null);
  assert.ok(![...d.querySelectorAll('#itemsModal th')].some(th => th.textContent.includes('الوحدات')));
});

test('editing an item keeps its stored units', () => {
  const dom = boot(); const w = dom.window, d = w.document;
  w.eval("itemsCache = [{ name:'صنف قديم', units:[{unit:'كغ', price:'5'}] }]; loadItems(); openItems(); editItem('صنف قديم');");
  d.getElementById('fName').value = 'صنف قديم';
  d.getElementById('saveBtn').click();
  const saved = JSON.parse(w.localStorage.getItem('invoice_items_v1'));
  assert.deepStrictEqual(saved.find(x => x.name === 'صنف قديم').units, [{ unit:'كغ', price:'5' }]);
});

test('new item saves with empty units', () => {
  const dom = boot(); const w = dom.window, d = w.document;
  d.getElementById('fName').value = 'صنف جديد';
  d.getElementById('saveBtn').click();
  const saved = JSON.parse(w.localStorage.getItem('invoice_items_v1'));
  assert.deepStrictEqual(saved.find(x => x.name === 'صنف جديد').units, []);
});

test('unit suggestions match the start of the letter/word only', () => {
  const dom = boot(); const w = dom.window, d = w.document;
  w.eval("SETTINGS.units = ['كغ','قطعة','كرتون'];");
  const cell = d.querySelector('.items-body td.col-unit');
  const opts = () => [...d.querySelectorAll('#suggest .opt')].map(o => o.textContent);
  const type = t => { cell.textContent = t; cell.dispatchEvent(new w.Event('input', { bubbles:true })); };
  type('ق');
  assert.deepStrictEqual(opts(), ['قطعة'], 'only units starting with the letter');
  type('كر');
  assert.deepStrictEqual(opts(), ['كرتون'], 'word prefix');
  type('غ');
  assert.deepStrictEqual(opts(), [], 'mid-word matches are hidden');
});
