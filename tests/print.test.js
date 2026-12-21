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

test('settings modal offers the three print templates', () => {
  const dom = boot(); const d = dom.window.document;
  const sel = d.getElementById('setPrint');
  assert.ok(sel, '#setPrint exists');
  assert.deepStrictEqual([...sel.options].map(o => o.value), ['a4', 'a5', '80']);
  assert.deepStrictEqual([...sel.options].map(o => o.textContent), ['A4', 'A5', 'حراري 80مم']);
});

test('print template defaults to a4 and rejects unknown values', () => {
  const dom = boot(); const w = dom.window;
  assert.strictEqual(w.eval('SETTINGS.printTemplate'), 'a4');
  assert.strictEqual(w.eval("normalizeSettings({ printTemplate:'letter' }).printTemplate"), 'a4');
  assert.strictEqual(w.eval("normalizeSettings({ printTemplate:'80' }).printTemplate"), '80');
});

test('boot injects the A4 page rule', () => {
  const dom = boot(); const d = dom.window.document;
  const st = d.getElementById('printTemplateStyle');
  assert.ok(st, 'dynamic @page style exists');
  assert.match(st.textContent, /size:A4/);
  assert.strictEqual(d.documentElement.dataset.print, 'a4');
});

test('choosing a template applies and persists it', () => {
  const dom = boot(); const w = dom.window, d = w.document;
  const sel = d.getElementById('setPrint');
  sel.value = '80';
  sel.dispatchEvent(new w.Event('input', { bubbles:true }));
  assert.strictEqual(w.eval('SETTINGS.printTemplate'), '80');
  assert.strictEqual(d.documentElement.dataset.print, '80');
  assert.match(d.getElementById('printTemplateStyle').textContent, /size:80mm/);
  assert.strictEqual(JSON.parse(w.localStorage.getItem('invoice_settings_v1')).printTemplate, '80');
  sel.value = 'a5';
  sel.dispatchEvent(new w.Event('input', { bubbles:true }));
  assert.match(d.getElementById('printTemplateStyle').textContent, /size:A5/);
});

test('thermal template has its own print layout rules', () => {
  let html = fs.readFileSync(INVOICE, 'utf8');
  const css = html.match(/<style>([\s\S]*?)<\/style>/)[1];
  assert.match(css, /html\[data-print="80"\]/);
  assert.match(css, /html\[data-print="80"\][^}]*\.doc-head\{[^}]*grid-template-columns:1fr/);
});
