# Units → Settings Migration Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Manage measurement units from the settings modal (manual entry, synced to Supabase), make invoice unit cells suggest from that list, and reduce the saved-items catalog to names only.

**Architecture:** All changes live in the single-file app `invoice.html`. `SETTINGS.units` (normalized string array) joins the existing `SETTINGS` object, so it rides the existing `display_prefs_v1` push/pull sync untouched. The items modal loses its unit/price rows and column; the history `+` adds names only. Stored unit data is never deleted from localStorage or Supabase.

**Tech Stack:** Vanilla JS single-file app (RTL Arabic), jsdom + `node:test`.

**Spec:** `docs/superpowers/specs/2026-12-21-units-to-settings-design.md`

## Global Constraints

- Never call `rowDelete` on `invoices`/`items`/`customers` from this feature, and never change their Supabase schema.
- Stored `items.units` data is preserved: editing an existing item keeps its stored units; nothing rewrites them to `[]`.
- `SETTINGS.units` normalization: `String(u||'').trim()`, drop empties, dedupe, cap 100.
- Units UI copy (verbatim): section label `الوحدات`, placeholder `اسم الوحدة`, add button `إضافة`, chip remove `×` with `title="حذف"`.
- Invoice unit suggestions come ONLY from `SETTINGS.units` (no catalog fallback).
- Arabic UI, existing modal/btn/chip patterns.
- Full suite command: `node --test tests/apply.test.js tests/modal.test.js tests/settings.test.js tests/store.test.js tests/version.test.js tests/zoom.test.js tests/history.test.js tests/sync.test.js tests/units.test.js`.
- Boot helper copied from `tests/modal.test.js:9-13`; top-level `let`/`function` declarations reachable via `w.eval`.

## Review Focus

1. **Old catalog units no longer suggested** in invoice unit cells but remain in storage untouched — pinned in Task 2 (`unit suggestions come from settings units only`).
2. **Editing an existing catalog item preserves its stored units** (no data loss through the name-only UI) — pinned in Task 3 (`editing an item keeps its stored units`).
3. **A line with an empty unit can still be added from history** (no more «بلا وحدة» dead button) — pinned in Task 3 (`line with empty unit still adds the name`).
2b. **Adding a duplicate/blank unit from settings does nothing** (trim + dedupe) — pinned in Task 1 (`adding a unit trims, dedupes and persists`).
4. **Remote units apply on pull** like the other settings — pinned in Task 1 (`remote units are applied by pullDisplayPrefs`).

---

### Task 1: `SETTINGS.units` storage, settings UI, and sync

**Files:**
- Modify: `invoice.html` — `SETTINGS_DEFAULTS` (~760), `normalizeSettings` (~768), settings modal markup (~747), `syncSettingsControls`/`openSettings` (~1390-1410), reset handler (~1425), `buildDisplayPrefs` (~805)
- Test: `tests/units.test.js` (create), `tests/sync.test.js` (update shape)

**Interfaces:**
- Consumes: `SETTINGS`, `saveSettings()` (→ pushes), `writeLS`, `esc`, `applyDisplayPrefs`, `normalizeSettings`.
- Produces:
  - `function normalizeUnits(list): string[]`
  - `function addSettingUnit(): boolean` (reads `#unitsInput`, trims/dedupes, saves, re-renders; returns whether it was added)
  - `function removeSettingUnit(name): void` (filters, saves, re-renders)
  - `function renderUnitChips(): void` (renders `#unitsChips` as `<span class="unit-chip">{esc(u)}<button type="button" data-unit="{esc(u)}" title="حذف">×</button></span>`)
  - DOM: `#unitsInput`, `#unitsAdd` (button `إضافة`), `#unitsChips`
  - `SETTINGS_DEFAULTS` gains `units: []`; `normalizeSettings` returns `units: normalizeUnits(s.units)`; `buildDisplayPrefs` includes `units: SETTINGS.units.slice()`.

- [ ] **Step 1: Write the failing tests**

`tests/units.test.js` (boot helper from modal.test.js):

```js
test('settings modal has units section with add input and chips', () => {
  const dom = boot(); const d = dom.window.document;
  assert.ok(d.getElementById('unitsInput'));
  assert.strictEqual(d.getElementById('unitsAdd').textContent.trim(), 'إضافة');
  assert.ok(d.getElementById('unitsChips'));
});

test('adding a unit trims, dedupes and persists', () => {
  const dom = boot(); const w = dom.window, d = w.document;
  d.getElementById('unitsInput').value = '  كغ  ';
  d.getElementById('unitsAdd').click();
  assert.deepStrictEqual(JSON.parse(JSON.stringify(w.eval('SETTINGS.units'))), ['كغ']);
  d.getElementById('unitsInput').value = 'كغ';
  d.getElementById('unitsAdd').click();
  assert.deepStrictEqual(JSON.parse(JSON.stringify(w.eval('SETTINGS.units'))), ['كغ']);
  assert.deepStrictEqual(JSON.parse(w.localStorage.getItem('invoice_settings_v1')).units, ['كغ']);
  assert.strictEqual(d.querySelectorAll('#unitsChips .unit-chip').length, 1);
});

test('removing a chip deletes the unit', () => {
  const dom = boot(); const w = dom.window, d = w.document;
  w.eval("SETTINGS.units = ['كغ','قطعة']; renderUnitChips();");
  d.querySelector('#unitsChips .unit-chip button').click();
  assert.deepStrictEqual(JSON.parse(JSON.stringify(w.eval('SETTINGS.units'))), ['قطعة']);
});

test('normalizeUnits cleans junk', () => {
  const dom = boot(); const w = dom.window;
  assert.deepStrictEqual(JSON.parse(JSON.stringify(w.eval("normalizeUnits([' كغ ', '', null, 'كغ', 5])"))), ['كغ','5']);
});

test('remote units are applied by pullDisplayPrefs', async () => {
  const dom = boot(); const w = dom.window;
  w.eval('localStorage.setItem("invoice_prefs_at_v1", "0");');
  stubSB(w, { value:{ font:'Arial', tableFont:14.5, rows:34, rowHeight:25, zoom:100, units:['لتر','كغ','لتر'], localAt:1 }, updated_at: 1 });
  await w.eval('pullDisplayPrefs()');
  await new Promise(r => setTimeout(r, 0));
  assert.deepStrictEqual(JSON.parse(JSON.stringify(w.eval('SETTINGS.units'))), ['لتر','كغ']);
});
```

Reuse `stubSB` (copy the helper from `tests/sync.test.js`). In `tests/sync.test.js` update the exact-shape expectation to include `units:[]`.

- [ ] **Step 2: Run tests to verify they fail**

Run: `node --test tests/units.test.js tests/sync.test.js`
Expected: units tests FAIL (missing elements/functions); sync shape test FAILS.

- [ ] **Step 3: Implement**

Markup after the row-height group (line ~746):
```html
<div class="set-group">
  <label for="unitsInput">الوحدات</label>
  <div style="display:flex;gap:6px">
    <input type="text" id="unitsInput" placeholder="اسم الوحدة" style="flex:1">
    <button class="btn" type="button" id="unitsAdd">إضافة</button>
  </div>
  <div id="unitsChips" style="display:flex;flex-wrap:wrap;gap:6px;margin-top:8px"></div>
</div>
```
JS beside the settings functions: `normalizeUnits`, `renderUnitChips`, `addSettingUnit`, `removeSettingUnit`; wire `#unitsAdd` click and `#unitsChips` delegated click (`e.target.closest('button[data-unit]')`), Enter in `#unitsInput` → add. `openSettings()` calls `renderUnitChips()`. Reset handler → `SETTINGS = normalizeSettings(SETTINGS_DEFAULTS); renderUnitChips(); ...`.

CSS near the settings styles: `.unit-chip{ display:inline-flex; align-items:center; gap:4px; background:#eef1f5; border-radius:14px; padding:3px 10px; font-size:13px } .unit-chip button{ border:0; background:none; color:#c00; cursor:pointer; font-size:15px; line-height:1 }`

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test tests/units.test.js tests/sync.test.js`
Expected: PASS.

- [ ] **Step 5: Full suite and commit**

```bash
git add invoice.html tests/units.test.js tests/sync.test.js
git commit -m "feat: manage units from settings and sync them"
```

---

### Task 2: Invoice unit suggestions from settings

**Files:**
- Modify: `invoice.html` — `distinctUnits()` (~1350), `unitSuggestPool()` (~2098)
- Test: `tests/units.test.js`

**Interfaces:**
- Consumes: `SETTINGS.units`.
- Produces: `distinctUnits()` returns `(SETTINGS.units || []).slice()`; `unitSuggestPool(el)` returns the same filtered to truthy, unique values (parameter kept for call-site compatibility).

- [ ] **Step 1: Write the failing test**

```js
test('unit suggestions come from settings units only', () => {
  const dom = boot(); const w = dom.window;
  w.eval("SETTINGS.units = ['كغ','لتر']; itemsCache = [{ name:'صنف قديم', units:[{unit:'علبة', price:'3'}] }];");
  assert.deepStrictEqual(JSON.parse(JSON.stringify(w.eval('distinctUnits()'))), ['كغ','لتر']);
  const pool = w.eval('unitSuggestPool(document.querySelector(".items-body td.col-unit"))');
  assert.deepStrictEqual(JSON.parse(JSON.stringify(pool)), ['كغ','لتر']);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test tests/units.test.js`
Expected: FAIL (`علبة` appears / `لتر` missing).

- [ ] **Step 3: Implement**

`distinctUnits` → `return (SETTINGS.units || []).slice();`
`unitSuggestPool` → drop the `loadItems()` lookup and return `[...new Set(distinctUnits())]`.

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test tests/units.test.js`
Expected: PASS.

- [ ] **Step 5: Full suite and commit**

```bash
git add invoice.html tests/units.test.js
git commit -m "feat: unit suggestions in invoices come from settings"
```

---

### Task 3: Name-only items catalog and history +

**Files:**
- Modify: `invoice.html` — items modal markup (~563-582), `itemFormNext` (~1484), `addUnitRow` (~1508), `submitItemForm` (~1514), `editItem` (~1540), `cancelEdit` (~1553), `insertItemIntoInvoice` (~1562), `renderItems` (~1458), `suggestionsFor` name meta (~2127), `historyAddItem` (~1815)
- Test: `tests/units.test.js`, `tests/history.test.js`

**Interfaces:**
- Consumes: `loadItems()`, `writeLS(ITEMS_KEY, …)`, `rowUpsert`, `histList`.
- Produces: `submitItemForm()` saves `{ name, units }` where `units` = the stored units of the item being edited (by `editingName` or same name) or `[]` for a new name; `historyAddItem(i,j,btn)` adds `{ name: line.name, units: [] }` when absent.

- [ ] **Step 1: Write the failing tests**

`tests/units.test.js`:
```js
test('items modal has no unit rows or units column', () => {
  const dom = boot(); const d = dom.window.document;
  assert.strictEqual(d.getElementById('unitRows'), null);
  assert.ok(![...d.querySelectorAll('#itemsModal th')].some(th => th.textContent.includes('الوحدات')));
});

test('editing an item keeps its stored units', () => {
  const dom = boot(); const w = dom.window, d = w.document;
  w.eval("itemsCache = [{ name:'صنف قديم', units:[{unit:'كغ', price:'5'}] }]; loadItems(); openItems(); editItem('صنف قديم');");
  d.getElementById('fName').value = 'صنف قديم';
  d.getElementById('saveBtn').click();
  const saved = JSON.parse(w.localStorage.getItem('invoice_items_v1'));
  assert.deepStrictEqual(saved.find(x => x.name === 'صنف قديم').units, [{ unit:'كغ', price:'5' }]);
});

test('new item saves with empty units', () => {
  const dom = boot(); const w = dom.window, d = w.document;
  d.getElementById('fName').value = 'صنف جديد';
  d.getElementById('saveBtn').click();
  const saved = JSON.parse(w.localStorage.getItem('invoice_items_v1'));
  assert.deepStrictEqual(saved.find(x => x.name === 'صنف جديد').units, []);
});
```

`tests/history.test.js` updates:
- Replace `'+ adds new item via catalog save path'` expectations: `saved[0].units` is `[]`; the button flips to `تمت الإضافة`.
- Replace the `'empty unit renders disabled "بلا وحدة" ...'` test with `'line with empty unit still adds the name'`: seed a line `{ name:'صنف بلا وحدة', unit:'', qty:'1', price:'3' }` with empty catalog, expand, click hadd → catalog has `{name:'صنف بلا وحدة', units:[]}`.

- [ ] **Step 2: Run tests to verify they fail**

Run: `node --test tests/units.test.js tests/history.test.js`
Expected: FAIL.

- [ ] **Step 3: Implement**

- Markup: delete `<div id="unitRows"></div>` and the `+ إضافة وحدة` button; delete the `<th>الوحدات والأسعار</th>` column.
- Delete `addUnitRow`; strip unit branches from `itemFormNext` (Enter in `#fName` → `submitItemForm()`).
- `submitItemForm`: as in Interfaces; always push + `writeLS` + `rowUpsert`; keep the rename `rowDelete` on the old name.
- `editItem`: drop unit-row code; keep `editingName = name`, fill `#fName`, set save/cancel labels.
- `cancelEdit`: drop unit-row code.
- `insertItemIntoInvoice`: fill only the name (no unit/price from the catalog).
- `renderItems`: one data cell (the name); search by `it.name` only.
- `suggestionsFor` name branch: `{ label: it.name }` (no meta).
- `historyAddItem`: exists-guard unchanged (flip to ✓); otherwise `const rec = { name: line.name, units: [] }`; drop the `!line.unit` guard and the `بلا وحدة` state from the detail-row builder.

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test tests/units.test.js tests/history.test.js`
Expected: PASS.

- [ ] **Step 5: Full suite and commit**

```bash
git add invoice.html tests/units.test.js tests/history.test.js
git commit -m "feat: name-only items catalog; history adds names only"
```

---

### Task 4: Version bump and final verification

**Files:** `index.html` (both `?v=`), `invoice.html` (`#ver`), `tests/version.test.js` (literals).

- [ ] **Step 1: Full suite** → expect all PASS.
- [ ] **Step 2: Bump** `20261221b`/`x20261221b` → `20261221c`/`x20261221c` in the three files (the version test is the authority).
- [ ] **Step 3: Re-run full suite** → expect all PASS.
- [ ] **Step 4: Commit** `git commit -m "chore: bump version for units migration"`
