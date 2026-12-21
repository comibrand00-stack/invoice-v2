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
    { font:'Tahoma', tableFont:16, rows:20, rowHeight:30, zoom:90, units:[], printTemplate:'a4', localAt:p.localAt });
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

function stubSB(w, row){ // row: {value, updated_at} | null | 'error'
  w.eval(`SB_READY = true; OFFLINE_MODE = false;
    window.__pushes = [];
    sb = { from: (t) => ({ select: (c) => ({ eq: (k, v) => ({
      maybeSingle: () => Promise.resolve(${row === 'error'
        ? '{ data:null, error:{ message:"relation app_settings does not exist" } }'
        : row === null
        ? '{ data:null, error:null }'
        : `{ data:${JSON.stringify(row)}, error:null }`})
    })}) }) };`);
}
const tick = () => new Promise(r => setTimeout(r, 0));

test('remote newer than local: applied, persisted, controls synced', async () => {
  const dom = boot();
  const w = dom.window, d = w.document;
  w.eval('window.__pushes = []; rowUpsert = (t, r) => window.__pushes.push([t, r]);');
  w.eval("localStorage.setItem('invoice_prefs_at_v1', '1000');");
  stubSB(w, { value:{ font:'Tahoma', tableFont:18, rows:25, rowHeight:30, zoom:120, localAt:9999 }, updated_at: 9999 });
  await w.eval('pullDisplayPrefs()');
  await tick();
  assert.strictEqual(w.eval('SETTINGS.font'), 'Tahoma');
  assert.strictEqual(w.eval('ZOOM'), 120);
  assert.strictEqual(w.localStorage.getItem('invoice_prefs_at_v1'), '9999');
  assert.strictEqual(d.getElementById('setFont').value, 'Tahoma');
  assert.strictEqual(d.getElementById('zoomVal').textContent, '120%');
  assert.ok(d.documentElement.style.getPropertyValue('--app-font').includes('Tahoma'));
  assert.strictEqual(w.eval('window.__pushes.length'), 0, 'no push when remote wins');
});

test('remote older than local: local kept and pushed', async () => {
  const dom = boot();
  const w = dom.window;
  w.eval('window.__pushes = []; rowUpsert = (t, r) => window.__pushes.push([t, r]);');
  w.eval("SETTINGS.font='Calibri'; localStorage.setItem('invoice_prefs_at_v1', '50000'); saveSettings(); window.__pushes = [];");
  stubSB(w, { value:{ font:'Arial', tableFont:14.5, rows:34, rowHeight:25, zoom:100, localAt:1000 }, updated_at: 1000 });
  await w.eval('pullDisplayPrefs()');
  await tick();
  assert.strictEqual(w.eval('SETTINGS.font'), 'Calibri', 'local wins');
  assert.strictEqual(w.eval('window.__pushes.length'), 1, 'local pushed');
  assert.strictEqual(w.eval('window.__pushes[0][0]'), 'app_settings');
});

test('no remote row: local pushed', async () => {
  const dom = boot();
  const w = dom.window;
  w.eval('window.__pushes = []; rowUpsert = (t, r) => window.__pushes.push([t, r]);');
  stubSB(w, null);
  await w.eval('pullDisplayPrefs()');
  await tick();
  assert.strictEqual(w.eval('window.__pushes.length'), 1);
  assert.strictEqual(w.eval('window.__pushes[0][1].key'), 'display_prefs_v1');
});

test('pull error falls back to local silently', async () => {
  const dom = boot();
  const w = dom.window;
  w.eval("SETTINGS.font='Georgia';");
  stubSB(w, 'error');
  await w.eval('pullDisplayPrefs()');
  await tick();
  assert.strictEqual(w.eval('SETTINGS.font'), 'Georgia', 'local untouched');
});

test('garbage remote values are clamped, never crash', async () => {
  const dom = boot();
  const w = dom.window;
  w.eval('localStorage.setItem("invoice_prefs_at_v1", "0");');
  stubSB(w, { value:{ font:'Comic Sans', tableFont:999, rows:'abc', rowHeight:-5, zoom:5000, localAt:1 }, updated_at: 1 });
  await w.eval('pullDisplayPrefs()');
  await tick();
  assert.strictEqual(w.eval('SETTINGS.font'), 'Arial');
  assert.strictEqual(w.eval('SETTINGS.tableFont'), 20);
  assert.strictEqual(w.eval('SETTINGS.rows'), 34);
  assert.strictEqual(w.eval('SETTINGS.rowHeight'), 20);
  assert.strictEqual(w.eval('ZOOM'), 150);
});

test('apply writes only settings keys, no catalog/invoice mutation', async () => {
  const dom = boot();
  const w = dom.window;
  const lsBefore = { items: w.localStorage.getItem('invoice_items_v1'),
                     hist: w.localStorage.getItem('invoice_history_v1'),
                     cust: w.localStorage.getItem('invoice_customers_v1') };
  w.eval('window.__del = []; rowDelete = (...a) => window.__del.push(a);');
  w.eval('localStorage.setItem("invoice_prefs_at_v1", "0");');
  stubSB(w, { value:{ font:'Tahoma', tableFont:15, rows:16, rowHeight:21, zoom:80, localAt:1 }, updated_at: 1 });
  await w.eval('pullDisplayPrefs()');
  await tick();
  assert.deepStrictEqual([w.localStorage.getItem('invoice_items_v1'),
    w.localStorage.getItem('invoice_history_v1'),
    w.localStorage.getItem('invoice_customers_v1')], [lsBefore.items, lsBefore.hist, lsBefore.cust]);
  assert.strictEqual(w.eval('window.__del.length'), 0, 'rowDelete never called');
});

test('remote rows change triggers rebuildRows exactly when rows differ', async () => {
  const dom = boot();
  const w = dom.window;
  w.eval('localStorage.setItem("invoice_prefs_at_v1", "0"); rebuildRows();');
  w.eval('window.__rebuilt = 0; const _rb = rebuildRows; rebuildRows = () => { window.__rebuilt++; _rb(); };');
  stubSB(w, { value:{ font:'Arial', tableFont:14.5, rows:34, rowHeight:25, zoom:100, localAt:1 }, updated_at: 1 });
  await w.eval('pullDisplayPrefs()');
  await tick();
  assert.strictEqual(w.eval('window.__rebuilt'), 0, 'same rows → no rebuild');
  w.eval('localStorage.setItem("invoice_prefs_at_v1", "0");');
  stubSB(w, { value:{ font:'Arial', tableFont:14.5, rows:20, rowHeight:25, zoom:100, localAt:2 }, updated_at: 2 });
  await w.eval('pullDisplayPrefs()');
  await tick();
  assert.strictEqual(w.eval('window.__rebuilt'), 1, 'different rows → exactly one rebuild');
});

test('startApp applies remote rows without clobbering the saved draft', async () => {
  const dom = boot();
  const w = dom.window, d = w.document;
  // Unsaved draft exists locally (e.g. user closed the tab mid-invoice).
  w.eval(`localStorage.setItem('invoice_draft_v1', JSON.stringify({
    id:null, no:'9001', date:'21-12-2026', customer:'زبون المسودة',
    items:[{ name:'صنف مسودة', unit:'كغ', qty:'2', price:'7' }] }));`);
  stubSB(w, { value:{ font:'Arial', tableFont:14.5, rows:20, rowHeight:25, zoom:100, localAt:9 }, updated_at: 9 });
  w.eval('sbLoad = async () => {}; sbStartAutoRefresh = () => {};'); // isolate boot from real Supabase + keep node from staying alive
  await w.eval('startApp(true)');
  await tick();
  assert.strictEqual(d.getElementById('customer').value, 'زبون المسودة', 'draft restored, not overwritten');
  assert.strictEqual(w.eval('SETTINGS.rows'), 20, 'remote rows applied');
  assert.strictEqual(w.eval('ROWS'), 20);
});
