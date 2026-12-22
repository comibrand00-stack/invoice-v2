const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');

const INVOICE = path.join(__dirname, '..', 'invoice.html');

function boot(seedSettings){
  let html = fs.readFileSync(INVOICE, 'utf8');
  html = html.replace(/<script src="https:[^"]*"><\/script>/, '');
  return new JSDOM(html, {
    runScripts: 'dangerously',
    url: 'https://local.test/invoice.html',
    beforeParse(window){
      if(seedSettings !== undefined){
        window.localStorage.setItem('invoice_settings_v1', seedSettings);
      }
    }
  });
}

const wait = ms => new Promise(r => setTimeout(r, ms));

function fireInput(dom, id, value){
  const el = dom.window.document.getElementById(id);
  el.value = String(value);
  el.dispatchEvent(new dom.window.Event('input', { bubbles:true }));
}

function pageNames(dom){
  return [...dom.window.document.querySelectorAll('#pages .sheet')].map(pg =>
    [...pg.querySelectorAll('.items-body tr')].map(tr => tr.cells[4].textContent)
  );
}

function flatNames(dom){
  return pageNames(dom).flat().filter(Boolean);
}

function makeItems(n){
  return Array.from({ length:n }, (_, i) => ({
    name:'item-' + String(i + 1).padStart(2,'0'), unit:'قطعة', qty:String(i + 1), price:'10'
  }));
}

test('applySettings writes the three CSS vars and updates ROWS', () => {
  const dom = boot();
  const w = dom.window;
  w.eval("SETTINGS.font='Tahoma'; SETTINGS.tableFont=16; SETTINGS.rowHeight=30; SETTINGS.rows=20; applySettings()");
  const st = w.document.documentElement.style;
  assert.ok(st.getPropertyValue('--app-font').includes('Tahoma'), 'app-font var set');
  assert.strictEqual(st.getPropertyValue('--table-font'), '16px');
  assert.strictEqual(st.getPropertyValue('--row-height'), '30px');
  assert.strictEqual(w.eval('ROWS'), 20);
});

test('font/size/height inputs apply live and persist without rebuild', async () => {
  const dom = boot();
  const w = dom.window;
  w.eval('window.__rebuilds = 0; const _rb = window.rebuildRows; window.rebuildRows = function(){ window.__rebuilds++; return _rb.apply(this, arguments); };');
  fireInput(dom, 'setFont', 'Georgia');
  w.eval("setSettingValue('tableFont', 18); setSettingValue('rowHeight', 35);");
  const st = w.document.documentElement.style;
  assert.ok(st.getPropertyValue('--app-font').includes('Georgia'));
  assert.strictEqual(st.getPropertyValue('--table-font'), '18px');
  assert.strictEqual(st.getPropertyValue('--row-height'), '35px');
  assert.strictEqual(w.document.getElementById('setSizeVal').textContent, '18');
  assert.strictEqual(w.document.getElementById('setHeightVal').textContent, '35');
  const saved = JSON.parse(w.localStorage.getItem('invoice_settings_v1'));
  assert.deepStrictEqual(saved, { font:'Georgia', tableFont:18, rows:34, rowHeight:35, units:[], printTemplate:'a4' });
  await wait(350);
  assert.strictEqual(w.__rebuilds, 0, 'font/size/height must not trigger rebuild');
});

test('rows input rebuilds once, preserving all items in order and totals', async () => {
  const dom = boot();
  const w = dom.window;
  const items = makeItems(40);
  w.eval('window.__rebuilds = 0; const _rb = window.rebuildRows; window.rebuildRows = function(){ window.__rebuilds++; return _rb.apply(this, arguments); };');
  w.eval('window.__seed = ' + JSON.stringify({ no:'inv-00001', date:'01/01/26', customer:'عميل', items }));
  w.eval('fillForm(window.__seed)');
  const before = flatNames(dom);
  assert.strictEqual(before.length, 40, 'seeded 40 rows before rebuild');
  const totalBefore = w.document.querySelector('#pages .sheet:last-child .grand-total').textContent;

  w.eval("setSettingValue('rows', 20)");
  await wait(400);
  assert.strictEqual(w.__rebuilds, 1, 'exactly one rebuild after debounce');
  const pages = pageNames(dom);
  assert.strictEqual(pages.length, 2, '40 items at 20 rows = 2 pages');
  assert.strictEqual(pages[0].length, 20);
  assert.strictEqual(pages[1].length, 20);
  assert.deepStrictEqual(flatNames(dom), before, 'items preserved in original order');
  assert.strictEqual(w.document.getElementById('invNo').value, 'inv-00001');
  assert.strictEqual(w.document.getElementById('customer').value, 'عميل');
  const totalAfter = w.document.querySelector('#pages .sheet:last-child .grand-total').textContent;
  assert.strictEqual(totalAfter, totalBefore, 'grand total unchanged');
});

test('unchanged rows value does not rebuild; rapid changes lose nothing', async () => {
  const dom = boot();
  const w = dom.window;
  const items = makeItems(40);
  w.eval('window.__rebuilds = 0; const _rb = window.rebuildRows; window.rebuildRows = function(){ window.__rebuilds++; return _rb.apply(this, arguments); };');
  w.eval('window.__seed = ' + JSON.stringify({ no:'inv-00001', date:'01/01/26', customer:'عميل', items }));
  w.eval('fillForm(window.__seed)');

  w.eval("setSettingValue('rows', 34)"); // same as current — must not rebuild
  await wait(400);
  assert.strictEqual(w.__rebuilds, 0, 'same value → no rebuild');

  w.eval("[40, 15, 50, 25, 20].forEach(v => setSettingValue('rows', v))"); // rapid changes
  await wait(400);
  assert.strictEqual(w.__rebuilds, 1, 'debounced to a single rebuild');
  const names = flatNames(dom);
  assert.strictEqual(names.length, 40, 'no items lost');
  assert.deepStrictEqual(names, items.map(i => i.name), 'order intact after rapid changes');
});

test('startup applies saved rows count before first page build', () => {
  const dom = boot(JSON.stringify({ font:'Arial', tableFont:14.5, rows:20, rowHeight:25 }));
  const first = dom.window.document.querySelector('#pages .sheet .items-body');
  assert.strictEqual(first.rows.length, 20, 'first page built with saved rows=20');
});

test('reset button restores defaults everywhere and rebuilds', async () => {
  const dom = boot();
  const w = dom.window;
  w.eval('window.__rebuilds = 0; const _rb = window.rebuildRows; window.rebuildRows = function(){ window.__rebuilds++; return _rb.apply(this, arguments); };');
  w.eval("SETTINGS.font='Georgia'; SETTINGS.tableFont=18; SETTINGS.rowHeight=35; applySettings(); saveSettings();");
  w.eval("setSettingValue('rows', 20)");
  await wait(400);
  w.document.getElementById('resetSettings').click();
  await wait(400);
  assert.deepStrictEqual(
    JSON.parse(w.eval('JSON.stringify(SETTINGS)')),
    { font:'Arial', tableFont:14.5, rows:34, rowHeight:25, units:[], printTemplate:'a4' }
  );
  const st = w.document.documentElement.style;
  assert.ok(st.getPropertyValue('--app-font').includes('Arial'));
  assert.strictEqual(st.getPropertyValue('--table-font'), '14.5px');
  assert.strictEqual(st.getPropertyValue('--row-height'), '25px');
  const saved = JSON.parse(w.localStorage.getItem('invoice_settings_v1'));
  assert.deepStrictEqual(saved, { font:'Arial', tableFont:14.5, rows:34, rowHeight:25, units:[], printTemplate:'a4' });
  assert.strictEqual(w.document.getElementById('setFont').value, 'Arial');
  assert.strictEqual(w.document.getElementById('setSizeVal').textContent, '14.5');
  assert.strictEqual(w.__rebuilds, 2, 'rows change + reset each rebuild once');
  const first = w.document.querySelector('#pages .sheet .items-body');
  assert.strictEqual(first.rows.length, 34, 'pages rebuilt at default 34 rows');
});
