const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');

const INVOICE = path.join(__dirname, '..', 'invoice.html');
const SQL = path.join(__dirname, '..', 'supabase_settings_setup.sql');

function boot(){
  let html = fs.readFileSync(INVOICE, 'utf8');
  html = html.replace(/<script src="https:[^"]*"><\/script>/, '');
  return new JSDOM(html, { runScripts:'dangerously', url:'https://local.test/invoice.html' });
}

test('setup SQL exists and contains only idempotent app_settings statements', () => {
  const sql = fs.readFileSync(SQL, 'utf8');
  assert.ok(sql.includes('create table if not exists public.app_settings'));
  assert.ok(sql.includes('key text primary key'));
  assert.ok(sql.includes('value jsonb not null'));
  assert.ok(sql.includes('updated_at bigint not null default 0'));
  assert.ok(sql.includes('app_settings_auth'));
  assert.ok(!/drop table|delete from|truncate/i.test(sql), 'no destructive statements');
  assert.ok(!/invoices|customers|\bitems\b/.test(sql), 'never names the three data tables');
});

test('buildDisplayPrefs returns the exact shape with localAt = now', () => {
  const dom = boot();
  const w = dom.window;
  w.eval("SETTINGS.font='Tahoma'; SETTINGS.tableFont=16; SETTINGS.rows=20; SETTINGS.rowHeight=30; ZOOM=90;");
  const before = Date.now();
  const p = w.eval('buildDisplayPrefs()');
  assert.deepStrictEqual(JSON.parse(JSON.stringify(p)),
    { font:'Tahoma', tableFont:16, rows:20, rowHeight:30, zoom:90, localAt:p.localAt });
  assert.ok(p.localAt >= before && p.localAt <= Date.now());
});

test('push payload shape and localAt tracking', () => {
  const dom = boot();
  const w = dom.window;
  const calls = [];
  w.eval('rowUpsert = (t, r) => { window.__calls.push([t, r]); }; window.__calls = [];');
  w.eval("SETTINGS.font='Calibri'; ZOOM=110; pushDisplayPrefs();");
  const [[table, row]] = w.eval('window.__calls');
  assert.strictEqual(table, 'app_settings');
  assert.strictEqual(row.key, 'display_prefs_v1');
  assert.strictEqual(row.updated_at, row.value.localAt);
  assert.strictEqual(row.value.font, 'Calibri');
  assert.strictEqual(row.value.zoom, 110);
  assert.strictEqual(w.localStorage.getItem('invoice_prefs_at_v1'), String(row.value.localAt));
});

test('saveSettings and saveZoom each trigger a push', () => {
  const dom = boot();
  const w = dom.window;
  w.eval('window.__calls = []; rowUpsert = (t, r) => { window.__calls.push([t, r]); };');
  w.eval('saveSettings();');
  assert.strictEqual(w.eval('window.__calls.length'), 1);
  w.eval('saveZoom();');
  assert.strictEqual(w.eval('window.__calls.length'), 2);
  assert.ok(w.eval('window.__calls.every(c => c[0] === "app_settings" && c[1].key === "display_prefs_v1")'));
});
