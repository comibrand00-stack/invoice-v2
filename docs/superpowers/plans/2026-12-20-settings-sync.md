# Settings–Supabase Sync Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Sync display settings (font, size, rows, row height, zoom) to Supabase via a new isolated `app_settings` table, newest-timestamp-wins, with silent fallback to localStorage when offline or when the table is missing.

**Architecture:** One key `display_prefs_v1` holds a single JSONB object `{font, tableFont, rows, rowHeight, zoom, localAt}` plus a bigint `updated_at`. Push hooks inside the existing `saveSettings()`/`saveZoom()` route through the existing `rowUpsert` (offline queue included). Pull runs once after `sbLoad()` in `startApp`: remote newer → apply + persist locally; remote older/absent → push local. Nothing in this feature touches `invoices`/`items`/`customers`.

**Tech Stack:** Vanilla JS single-file app (`invoice.html`), Supabase JS v2, jsdom + `node:test`.

**Spec:** `docs/superpowers/specs/2026-12-20-settings-sync-design.md`

## Global Constraints

- NEVER call `rowDelete` or any delete/query-modifying statement on `invoices`, `items`, `customers` from this feature's code paths — the only table this feature writes is `app_settings`.
- SQL file `supabase_settings_setup.sql` content is verbatim from the spec's fenced block (`create table if not exists public.app_settings ... create policy "app_settings_auth" ...`), including `drop policy if exists` — no other statements, no `drop table`.
- Key constant: `display_prefs_v1`. Table constant: `app_settings`. Value shape exactly `{ font, tableFont, rows, rowHeight, zoom, localAt }` (all read from current `SETTINGS`/`ZOOM`; `localAt = Date.now()`).
- Comparison rule: `updated_at` **newest wins**; ties go to local (remote applied only when strictly newer).
- Remote values pass the same validation as `loadSettings()`: font ∈ `FONT_OPTIONS` else default `Arial`; `tableFont` clamp 12–20; `rows` clamp 15–50 rounded; `rowHeight` clamp 20–40 rounded; `zoom` via `clampZoom` (70–150, round to 10). Missing field ≡ invalid ≡ default (same semantics as `loadSettings`).
- Applying remote must: write both LS keys (`invoice_settings_v1`, `invoice_zoom_v1`), call `applySettings()`, `applyZoom()`, `renderZoom()`, `syncSettingsControls()`, and call `rebuildRows()` only when `SETTINGS.rows !== lastRebuiltRows`.
- Pull guards: return silently if `OFFLINE_MODE || !SB_READY`; any query error → silent localStorage fallback (optionally `sbError` toast, never a throw).
- Arabic UI copy: no new visible strings are added by this feature (only optional `sbError` messages reuse the existing `'… ← ' + msg` pattern).
- Tests run from repo root; boot helper copied from `tests/modal.test.js:9-13`; top-level `let` bindings and `function` declarations are reachable/reassignable via `w.eval` (e.g. stub `rowUpsert` to capture calls).
- `sbLoad()` never succeeds in jsdom (CDN script stripped) — tests must stub `sb`/`SB_READY` or call the pure functions directly; never assert against a real Supabase.
- Existing tests (42) must stay green; `tests/version.test.js` is the authority on version format.

## Review Focus

1. **Remote values that are garbage (wrong types, out of range, unknown font)** must be clamped to valid values, never crash or blank the UI — pinned in Task 2 (`garbage remote values are clamped, never crash`).
2. **Applying remote settings must not touch invoice/item/customer data** (only the two settings LS keys + CSS vars) — pinned in Task 2 (`apply writes only settings keys, no catalog/invoice mutation`).
3. **Missing table / query error / offline at boot** must fall back to localStorage silently with no unhandled rejection — pinned in Task 2 (`pull error falls back to local silently`).
4. **Push payload shape** `{ key, value, updated_at }` with `updated_at === value.localAt`, and `localAt` written to its LS tracking key — pinned in Task 1 (`push payload shape and localAt tracking`).
5. **Remote row-count change** must rebuild pages through `rebuildRows()` without losing the open invoice, and only when the count actually differs — pinned in Task 2 (`remote rows change triggers rebuildRows exactly when rows differ`).

---

### Task 1: SQL file + build/push with save hooks

**Files:**
- Create: `supabase_settings_setup.sql` (verbatim spec block)
- Modify: `invoice.html` — constants near `ZOOM_KEY` (~line 779), `saveSettings()` (line 778), `saveZoom()` (line 787)
- Test: `tests/sync.test.js` (create)

**Interfaces:**
- Consumes: `SETTINGS`, `ZOOM`, `rowUpsert(table, row)` (line 887), `writeLS(key, val)`, `Date.now()`.
- Produces (Task 2 relies on these exact names):
  - `const PREFS_TABLE = 'app_settings'`
  - `const PREFS_KEY = 'display_prefs_v1'`
  - `const PREFS_AT_LS = 'invoice_prefs_at_v1'`
  - `function buildDisplayPrefs(): {font:string, tableFont:number, rows:number, rowHeight:number, zoom:number, localAt:number}` — snapshots current `SETTINGS`/`ZOOM`, `localAt = Date.now()`.
  - `function pushDisplayPrefs(): void` — `const value = buildDisplayPrefs()`; persist `localAt` via `localStorage.setItem(PREFS_AT_LS, String(value.localAt))`; `rowUpsert(PREFS_TABLE, { key: PREFS_KEY, value: value, updated_at: value.localAt })`.
  - `saveSettings()` ends with `pushDisplayPrefs()`; `saveZoom()` ends with `pushDisplayPrefs()` (single hook each — all existing call sites inherit it).

- [ ] **Step 1: Write the failing tests**

Create `tests/sync.test.js` with the boot helper copied from `tests/modal.test.js:9-13`:

```js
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
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `node --test tests/sync.test.js`
Expected: FAIL — `supabase_settings_setup.sql` missing and `buildDisplayPrefs is not defined`.

- [ ] **Step 3: Implement**

1. Create `supabase_settings_setup.sql` with EXACTLY the spec's fenced SQL block (spec lines 23–31): `create table if not exists public.app_settings (...)`, `alter table ... enable row level security`, `drop policy if exists "app_settings_auth" ...`, `create policy "app_settings_auth" ... for all to authenticated using (true) with check (true);`.
2. In `invoice.html` next to `ZOOM_KEY` (line 779): the three constants `PREFS_TABLE`, `PREFS_KEY`, `PREFS_AT_LS`.
3. `buildDisplayPrefs()` — snapshot object `{ font: SETTINGS.font, tableFont: SETTINGS.tableFont, rows: SETTINGS.rows, rowHeight: SETTINGS.rowHeight, zoom: ZOOM, localAt: Date.now() }`.
4. `pushDisplayPrefs()` — as specified in Interfaces (localStorage.setItem + rowUpsert).
5. Append `pushDisplayPrefs();` as the last line of `saveSettings()` (line 778) and `saveZoom()` (line 787).

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test tests/sync.test.js`
Expected: PASS (4 tests).

- [ ] **Step 5: Run full suite and commit**

Run: `node --test tests/apply.test.js tests/modal.test.js tests/settings.test.js tests/store.test.js tests/version.test.js tests/zoom.test.js tests/history.test.js tests/sync.test.js`
Expected: 46/46.

```bash
git add supabase_settings_setup.sql invoice.html tests/sync.test.js
git commit -m "feat: push display prefs to new app_settings table"
```

---

### Task 2: Pull/apply logic with newest-wins

**Files:**
- Modify: `invoice.html` — `loadSettings()` (line 768), new functions beside `sbLoad()`/`syncPending()` (~line 1007), `startApp()` (line 2284)
- Test: `tests/sync.test.js`

**Interfaces:**
- Consumes (Task 1): `PREFS_TABLE`, `PREFS_KEY`, `PREFS_AT_LS`, `buildDisplayPrefs()`, `pushDisplayPrefs()`.
- Consumes (existing): `loadSettings()` validation expressions, `SETTINGS`, `SETTINGS_DEFAULTS`, `FONT_OPTIONS`, `clampNum`, `clampZoom`, `ZOOM`, `writeLS`, `applySettings()`, `applyZoom()`, `renderZoom()`, `syncSettingsControls()`, `rebuildRows()`, `lastRebuiltRows`, `SB_READY`, `OFFLINE_MODE`, `sb`, `sbLoad()`.
- Produces:
  - `function normalizeSettings(s): {font, tableFont, rows, rowHeight}` — the exact validation currently inline in `loadSettings()`; `loadSettings()` becomes `SETTINGS = normalizeSettings(readLS(SETTINGS_KEY, {})); ROWS = SETTINGS.rows;` (behavior unchanged — existing `settings.test.js` must stay green).
  - `function applyDisplayPrefs(value, updatedAt): void` — normalize `value` through `normalizeSettings`, `ZOOM = clampZoom(value.zoom)`; write both LS keys; set `PREFS_AT_LS = String(updatedAt)`; `applySettings(); applyZoom(); renderZoom(); syncSettingsControls();` then `if(SETTINGS.rows !== lastRebuiltRows) rebuildRows();`
  - `async function pullDisplayPrefs(): Promise<void>` — guards `if(OFFLINE_MODE || !SB_READY) return;`; `const { data, error } = await sb.from(PREFS_TABLE).select('value,updated_at').eq('key', PREFS_KEY).maybeSingle();` `if(error){ return; }` (silent LS fallback, optional `sbError`); no row → `pushDisplayPrefs()`; `data.updated_at > Number(readLS(PREFS_AT_LS, '0'))` → `applyDisplayPrefs(data.value, data.updated_at)`; else → `pushDisplayPrefs()` (local newer/tie → push local, newest-wins).
  - `startApp()` line 2284: `await sbLoad();` immediately followed by `await pullDisplayPrefs();`.

- [ ] **Step 1: Write the failing tests**

Append to `tests/sync.test.js` (helper for a stubbed Supabase):

```js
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
  assert.strictEqual(d.getElementById('setFont').value, 'Tahoma');   // controls synced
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
  await w.eval('pullDisplayPrefs()');   // must not throw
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
  assert.strictEqual(w.eval('SETTINGS.rows'), 34);      // default rows (invalid → default)
  assert.strictEqual(w.eval('SETTINGS.rowHeight'), 20);
  assert.strictEqual(w.eval('ZOOM'), 150);
});

test('apply writes only settings keys, no catalog/invoice mutation', async () => {
  const dom = boot();
  const w = dom.window;
  const lsBefore = { items: w.localStorage.getItem('invoice_items_v1'),
                     hist: w.localStorage.getItem('invoice_history_v1'),
                     cust: w.localStorage.getItem('invoice_customers_v1') };
  const deletes = [];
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
  w.eval('localStorage.setItem("invoice_prefs_at_v1", "0"); rebuildRows();'); // sync lastRebuiltRows to current
  w.eval('window.__rebuilt = 0; const _rb = rebuildRows; rebuildRows = () => { window.__rebuilt++; _rb(); };');
  stubSB(w, { value:{ font:'Arial', tableFont:14.5, rows:34, rowHeight:25, zoom:100, localAt:1 }, updated_at: 1 }); // rows unchanged (34)
  await w.eval('pullDisplayPrefs()');
  await tick();
  assert.strictEqual(w.eval('window.__rebuilt'), 0, 'same rows → no rebuild');
  w.eval('localStorage.setItem("invoice_prefs_at_v1", "0");');
  stubSB(w, { value:{ font:'Arial', tableFont:14.5, rows:20, rowHeight:25, zoom:100, localAt:2 }, updated_at: 2 });
  await w.eval('pullDisplayPrefs()');
  await tick();
  assert.strictEqual(w.eval('window.__rebuilt'), 1, 'different rows → exactly one rebuild');
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `node --test tests/sync.test.js`
Expected: NEW tests FAIL (`pullDisplayPrefs is not defined`); Task 1's 4 still pass.

- [ ] **Step 3: Implement**

1. Extract the four validation expressions from `loadSettings()` (lines 770–775) into `normalizeSettings(s)` returning `{font, tableFont, rows, rowHeight}`; `loadSettings()` body becomes the two lines in Interfaces (behavior identical).
2. Add `applyDisplayPrefs(value, updatedAt)` exactly per Interfaces.
3. Add `async pullDisplayPrefs()` exactly per Interfaces (guards → query → error silent → no row push → newer apply → else push).
4. In `startApp()` after `await sbLoad();` (line 2284) insert `await pullDisplayPrefs();`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test tests/sync.test.js`
Expected: PASS (11 tests).

- [ ] **Step 5: Run full suite and commit**

Run: full suite command from Task 1 Step 5.
Expected: 53/53.

```bash
git add invoice.html tests/sync.test.js
git commit -m "feat: pull and apply remote display prefs with newest-wins"
```

---

### Task 3: Version bump and final verification

**Files:**
- Modify: `index.html` (both `?v=` values), `invoice.html` (`#ver` span), `tests/version.test.js` (hardcoded literals — the test is the authority; mirror precedent from commit `b936cb0`)

**Interfaces:** verification only.

- [ ] **Step 1: Run the full suite**

Run: the full-suite command from Task 1 Step 5.
Expected: 53/53.

- [ ] **Step 2: Bump version**

Read `tests/version.test.js` first; bump all literals from `20261221a`/`x20261221a` to the next value per its rule (expected `20261221b`/`x20261221b`).

- [ ] **Step 3: Re-run full suite**

Run: same command.
Expected: 53/53.

- [ ] **Step 4: Commit**

```bash
git add index.html invoice.html tests/version.test.js
git commit -m "chore: bump version for settings sync feature"
```
