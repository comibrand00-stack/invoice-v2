const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const INV = path.join(__dirname, '..', 'invoice.html');
const IDX = path.join(__dirname, '..', 'index.html');

test('cache-buster and version span both read x20261221b', () => {
  const idx = fs.readFileSync(IDX, 'utf8');
  assert.match(idx, /url=invoice\.html\?v=20261221b/);
  assert.match(idx, /href="invoice\.html\?v=20261221b"/);
  const inv = fs.readFileSync(INV, 'utf8');
  assert.match(inv, /<span id="ver">x20261221b<\/span>/);
});
