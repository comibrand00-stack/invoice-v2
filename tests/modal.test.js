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
  const expectRange = (id, min, max, step) => {
    const el = d.getElementById(id);
    assert.strictEqual(el.type, 'range', id + ' is a range input');
    assert.strictEqual(el.min, String(min), id + '.min');
    assert.strictEqual(el.max, String(max), id + '.max');
    assert.strictEqual(el.step, String(step), id + '.step');
    assert.ok(d.getElementById(id + 'Val'), id + ' has a value label');
  };
  expectRange('setSize', 12, 20, 0.5);
  expectRange('setRows', 15, 50, 1);
  expectRange('setHeight', 20, 40, 1);
  assert.ok(d.getElementById('resetSettings'), 'reset button exists');
});

test('openSettings opens the modal with current settings filled in', () => {
  const dom = boot();
  const w = dom.window, d = w.document;
  w.eval("SETTINGS.font = 'Tahoma'; SETTINGS.tableFont = 16; SETTINGS.rows = 20; SETTINGS.rowHeight = 30;");
  w.eval('openSettings()');
  assert.ok(d.getElementById('settingsModal').classList.contains('open'));
  assert.strictEqual(d.getElementById('setFont').value, 'Tahoma');
  assert.strictEqual(d.getElementById('setSize').value, '16');
  assert.strictEqual(d.getElementById('setSizeVal').textContent, '16');
  assert.strictEqual(d.getElementById('setRows').value, '20');
  assert.strictEqual(d.getElementById('setRowsVal').textContent, '20');
  assert.strictEqual(d.getElementById('setHeight').value, '30');
  assert.strictEqual(d.getElementById('setHeightVal').textContent, '30');
  w.eval('closeSettings()');
  assert.ok(!d.getElementById('settingsModal').classList.contains('open'));
});
