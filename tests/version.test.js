const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');

const INV = path.join(__dirname, '..', 'invoice.html');
const IDX = path.join(__dirname, '..', 'index.html');

test('index cache-busters agree with APP_VERSION', () => {
  const idx = fs.readFileSync(IDX, 'utf8');
  const urls = [...idx.matchAll(/invoice\.html\?v=(\d{8}[a-z]?)/g)].map(m => m[1]);
  assert.strictEqual(urls.length, 2, 'index has two ?v= references');
  assert.strictEqual(urls[0], urls[1], 'both index references agree');
  const m = fs.readFileSync(INV, 'utf8').match(/const APP_VERSION = 'x(\d{8}[a-z]?)'/);
  assert.ok(m, 'invoice.html defines APP_VERSION');
  assert.strictEqual(urls[0], m[1], 'index cache-buster matches APP_VERSION');
});

test('login screen shows APP_VERSION', () => {
  let html = fs.readFileSync(INV, 'utf8');
  html = html.replace(/<script src="https:[^"]*"><\/script>/, '');
  const dom = new JSDOM(html, { runScripts:'dangerously', url:'https://local.test/invoice.html' });
  const w = dom.window;
  assert.match(w.document.getElementById('ver').textContent, /^x\d{8}[a-z]$/);
  assert.strictEqual(w.document.getElementById('ver').textContent, w.eval('APP_VERSION'));
});
