const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');

const INVOICE = path.join(__dirname, '..', 'invoice.html');

function boot(seedSettings){
  let html = fs.readFileSync(INVOICE, 'utf8');
  html = html.replace(/<script src="https:[^"]*"><\/script>/, '');
  const dom = new JSDOM(html, {
    runScripts: 'dangerously',
    url: 'https://local.test/invoice.html'
  });
  if(seedSettings !== undefined){
    dom.window.localStorage.setItem('invoice_settings_v1', seedSettings);
    dom.window.eval('loadSettings()');
  }
  return dom;
}

test('settings store exists: SETTINGS, ROWS, loadSettings, saveSettings', () => {
  const dom = boot();
  assert.strictEqual(dom.window.eval('typeof SETTINGS'), 'object');
  assert.strictEqual(dom.window.eval('typeof loadSettings'), 'function');
  assert.strictEqual(dom.window.eval('typeof saveSettings'), 'function');
});

test('defaults are Arial / 14.5 / 34 / 25 and ROWS follows rows', () => {
  const dom = boot('{}');
  assert.deepStrictEqual(
    JSON.parse(dom.window.eval('JSON.stringify(SETTINGS)')),
    { font:'Arial', tableFont:14.5, rows:34, rowHeight:25, units:[], printTemplate:'a4' }
  );
  assert.strictEqual(dom.window.eval('ROWS'), 34);
});

test('out-of-range and invalid stored values are clamped', () => {
  const dom = boot(JSON.stringify({ rows:999, tableFont:999, rowHeight:-5, font:'Comic Sans' }));
  const s = JSON.parse(dom.window.eval('JSON.stringify(SETTINGS)'));
  assert.deepStrictEqual(s, { font:'Arial', tableFont:20, rows:50, rowHeight:20, units:[], printTemplate:'a4' });
  assert.strictEqual(dom.window.eval('ROWS'), 50);
});

test('valid stored values are applied and ROWS follows', () => {
  const dom = boot(JSON.stringify({ font:'Tahoma', tableFont:16, rows:20, rowHeight:30 }));
  const s = JSON.parse(dom.window.eval('JSON.stringify(SETTINGS)'));
  assert.deepStrictEqual(s, { font:'Tahoma', tableFont:16, rows:20, rowHeight:30, units:[], printTemplate:'a4' });
  assert.strictEqual(dom.window.eval('ROWS'), 20);
});

test('saveSettings persists SETTINGS to localStorage', () => {
  const dom = boot('{}');
  dom.window.eval('SETTINGS.rows = 25; saveSettings()');
  const raw = JSON.parse(dom.window.localStorage.getItem('invoice_settings_v1'));
  assert.strictEqual(raw.rows, 25);
});
