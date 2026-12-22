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

test('gear button exists in toolbar end group', () => {
  const dom = boot();
  const d = dom.window.document;
  const btn = [...d.querySelectorAll('.tb-end button')].find(b => b.getAttribute('onclick') === 'openSettings()');
  assert.ok(btn, 'gear button with onclick=openSettings() in .tb-end');
  assert.strictEqual(btn.title, 'الإعدادات');
  assert.ok(btn.querySelector('svg'), 'gear button has an svg icon');
});

test('settings modal has the three sections with exact control ranges', () => {
  const dom = boot();
  const d = dom.window.document;
  const modal = d.getElementById('settingsModal');
  assert.ok(modal, '#settingsModal exists');
  assert.ok(modal.querySelector('.modal-head'), 'has modal-head');
  const setFont = d.getElementById('setFont');
  assert.strictEqual(setFont.tagName, 'SELECT');
  const opts = [...setFont.options].map(o => o.value);
  assert.deepStrictEqual(opts, ['Arial','Tahoma','Calibri','Times New Roman','Segoe UI','Georgia']);
  const expectStepper = id => {
    assert.ok(d.getElementById(id + 'Minus'), id + ' minus button');
    assert.ok(d.getElementById(id + 'Plus'), id + ' plus button');
    assert.ok(d.getElementById(id + 'Val'), id + ' value label');
  };
  expectStepper('setSize');
  expectStepper('setRows');
  expectStepper('setHeight');
  assert.ok(d.getElementById('resetSettings'), 'reset button exists');
});

test('openSettings opens the modal with current settings filled in', () => {  const dom = boot();
  const w = dom.window, d = w.document;
  w.eval("SETTINGS.font = 'Tahoma'; SETTINGS.tableFont = 16; SETTINGS.rows = 20; SETTINGS.rowHeight = 30;");
  w.eval('openSettings()');
  assert.ok(d.getElementById('settingsModal').classList.contains('open'));
  assert.strictEqual(d.getElementById('setFont').value, 'Tahoma');
  assert.strictEqual(d.getElementById('setSizeVal').textContent, '16');
  assert.strictEqual(d.getElementById('setRowsVal').textContent, '20');
  assert.strictEqual(d.getElementById('setHeightVal').textContent, '30');
  w.eval('closeSettings()');
  assert.ok(!d.getElementById('settingsModal').classList.contains('open'));
});

test('settings are grouped into collapsible sections', () => {
  const dom = boot(); const w = dom.window, d = w.document;
  w.eval('openSettings()');
  const disp = d.getElementById('secDisplay'), units = d.getElementById('secUnits');
  assert.ok(disp && units, 'both section bodies exist');
  assert.strictEqual(d.querySelector('[data-sec="display"] .set-sec-head span').textContent, 'إعدادات العرض');
  assert.strictEqual(d.querySelector('[data-sec="units"] .set-sec-head span').textContent, 'الوحدات');
  assert.strictEqual(disp.style.display, '', 'display section open by default');
  assert.strictEqual(units.style.display, 'none', 'units section collapsed by default');
  assert.strictEqual(d.getElementById('secArrowDisplay').textContent, '▲');
  d.querySelector('[data-sec="units"] .set-sec-head').click();
  assert.strictEqual(units.style.display, '');
  assert.strictEqual(d.getElementById('secArrowUnits').textContent, '▲');
  d.querySelector('[data-sec="display"] .set-sec-head').click();
  assert.strictEqual(disp.style.display, 'none');
  assert.strictEqual(d.getElementById('secArrowDisplay').textContent, '▼');
});
