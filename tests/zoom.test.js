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
  assert.match(printBlock, /#pages\{\s*zoom:1;?\s*\}/, 'print block resets #pages zoom to 1');
});
