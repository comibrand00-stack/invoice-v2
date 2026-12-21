const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');

const INVOICE = path.join(__dirname, '..', 'invoice.html');

function boot(seedZoom){
  let html = fs.readFileSync(INVOICE, 'utf8');
  html = html.replace(/<script src="https:[^"]*"><\/script>/, '');
  return new JSDOM(html, {
    runScripts: 'dangerously',
    url: 'https://local.test/invoice.html',
    beforeParse(window){
      if(seedZoom !== undefined){
        window.localStorage.setItem('invoice_zoom_v1', String(seedZoom));
      }
    }
  });
}

test('loadZoom clamps and snaps stored values', () => {
  const cases = [
    ['0', 70], ['999', 150], ['abc', 100], [null, 100],
    ['137', 140], ['133', 130], ['100', 100], ['75', 80]
  ];
  for(const [seed, expected] of cases){
    const dom = boot(seed);
    assert.strictEqual(dom.window.eval('loadZoom(), ZOOM'), expected,
      'seed ' + JSON.stringify(seed) + ' → ' + expected);
  }
});

test('applyZoom sets #pages inline zoom from ZOOM', () => {
  const dom = boot();
  dom.window.eval('ZOOM = 130; applyZoom()');
  assert.strictEqual(dom.window.document.getElementById('pages').style.zoom, '1.3');
});

test('startup applies stored zoom before pages build', () => {
  const dom = boot('130');
  assert.strictEqual(dom.window.document.getElementById('pages').style.zoom, '1.3');
});

test('saveZoom persists ZOOM to localStorage', () => {
  const dom = boot();
  dom.window.eval('ZOOM = 140; saveZoom()');
  assert.strictEqual(dom.window.localStorage.getItem('invoice_zoom_v1'), '140');
});

test('print CSS resets zoom on #pages', () => {
  const html = fs.readFileSync(INVOICE, 'utf8');
  const css = html.match(/<style>([\s\S]*?)<\/style>/)[1];
  const printIdx = css.indexOf('@media print');
  assert.ok(printIdx >= 0, '@media print block exists');
  const printBlock = css.slice(printIdx);
  assert.match(printBlock, /#pages\{\s*zoom:1\s*!important;?\s*\}/, 'print block force-resets #pages zoom to 1 over inline style');
});

test('zoom controls exist with exact ids and percent label format', () => {
  const dom = boot();
  const d = dom.window.document;
  assert.ok(d.getElementById('zoomOut'), '#zoomOut exists');
  assert.ok(d.getElementById('zoomIn'), '#zoomIn exists');
  const val = d.getElementById('zoomVal');
  assert.ok(val, '#zoomVal exists');
  assert.match(val.textContent, /^\d+%$/);
});

test('clicking + and - moves ZOOM by 10 and respects bounds 70/150', () => {
  const dom = boot();
  const w = dom.window, d = w.document;
  assert.strictEqual(w.eval('ZOOM'), 100);
  d.getElementById('zoomIn').click();
  assert.strictEqual(w.eval('ZOOM'), 110);
  assert.strictEqual(d.getElementById('pages').style.zoom, '1.1');
  assert.strictEqual(d.getElementById('zoomVal').textContent, '110%');
  d.getElementById('zoomOut').click();
  assert.strictEqual(w.eval('ZOOM'), 100);
  // bounds
  w.eval('ZOOM = 150; applyZoom(); renderZoom()');
  assert.strictEqual(d.getElementById('zoomIn').disabled, true, 'disabled at max');
  assert.strictEqual(d.getElementById('zoomOut').disabled, false);
  d.getElementById('zoomOut').click();
  assert.strictEqual(w.eval('ZOOM'), 140);
  w.eval('ZOOM = 70; applyZoom(); renderZoom()');
  assert.strictEqual(d.getElementById('zoomOut').disabled, true, 'disabled at min');
  assert.strictEqual(d.getElementById('zoomIn').disabled, false);
});

test('zoom persists to localStorage and re-applies on reload', () => {
  const dom = boot();
  dom.window.document.getElementById('zoomIn').click();
  dom.window.document.getElementById('zoomIn').click();
  assert.strictEqual(dom.window.localStorage.getItem('invoice_zoom_v1'), '120');
  const dom2 = boot('120');
  assert.strictEqual(dom2.window.document.getElementById('pages').style.zoom, '1.2');
  assert.strictEqual(dom2.window.document.getElementById('zoomVal').textContent, '120%');
});
