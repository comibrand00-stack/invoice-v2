# History Row Expand + Add Item to Catalog Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** In the invoice log modal, an expand toggle (▼/▲) per invoice row reveals a detail row listing that invoice's items, each with a `+` button that adds the item to the saved-items catalog (safe-skip behavior).

**Architecture:** All rendering stays inside the existing single-file app `invoice.html` using the established `renderHistory()` innerHTML + delegated `data-act` click pattern. The detail row is emitted alongside every invoice row (hidden by default) and toggled client-side from data already in `histList[i].items`. The `+` button reuses the exact save path of `submitItemForm`: `loadItems()` → filter/push → `writeLS(ITEMS_KEY, list)` → `rowUpsert('items', rec)`.

**Tech Stack:** Vanilla JS single-file app (RTL Arabic), jsdom + `node:test` for tests.

**Spec:** `docs/superpowers/specs/2026-12-21-history-expand-design.md`

## Global Constraints

- UI copy is Arabic; all visible strings added by this plan are fixed in the tasks below (copy them verbatim).
- Never modify/delete existing invoices or catalog items: the `+` button only ADDS a new catalog entry when the name does not exist; existing names are never edited or replaced (spec option أ).
- Catalog save path must be exactly: `loadItems()` → build list → `writeLS(ITEMS_KEY, list)` → `itemsCache = list` → `rowUpsert('items', rec)` (mirrors `submitItemForm` at `invoice.html:1461-1482`) so Supabase sync keeps working.
- All user data inserted into HTML must go through the existing `esc()` helper (`invoice.html:1220`).
- Tests run from repo root: `node --test tests/history.test.js`; full suite must pass at the end: `node --test tests/apply.test.js tests/modal.test.js tests/settings.test.js tests/store.test.js tests/version.test.js tests/zoom.test.js tests/history.test.js`.
- jsdom boot helper is the established one (copy from `tests/modal.test.js:9-13`): strips the external script tag, `runScripts:'dangerously'`, `url:'https://local.test/invoice.html'`.
- Top-level `let` bindings (`histList`, `itemsCache`, `historyCache`) are reachable from tests via `w.eval(...)`, same as existing tests do with `SETTINGS`.
- `sbLoad()` never succeeds in jsdom (external script stripped), so `rowUpsert` falls back to its local/pending path — tests assert against localStorage and `loadItems()`, never against Supabase.

## Review Focus

1. **Item name already in catalog** → button must render disabled with text `موجود`, and the catalog must be byte-identical after clicking (no edit/replace). Pinned in Task 2 (`existing catalog name renders disabled "موجود" and catalog unchanged after click`).
2. **Item with empty unit** → button disabled with text `بلا وحدة`; nothing written. Pinned in Task 2 (`empty unit renders disabled "بلا وحدة" and nothing saved`).
3. **Catalog write path correctness** → after a successful `+`, localStorage `invoice_items_v1` contains `{name, units:[{unit,price}]}` (qty dropped, price coerced to string by `loadItems` normalization on next read). Pinned in Task 2 (`+ adds new item via catalog save path`).
4. **Independent expand state** → toggling invoice A's detail must not close invoice B's open detail, and collapse flips the glyph back to ▲. Pinned in Task 1 (`expand toggles independently per row and collapses back`).
5. **HTML injection through item names** → an item name containing markup renders as literal text (escaped), not parsed. Pinned in Task 1 (`detail row escapes item names`).

---

### Task 1: Expandable detail row in the invoice log

**Files:**
- Modify: `invoice.html` — CSS block near `.history-summary` (~line 413), `renderHistory()` (~lines 1679-1708), delegated click handler (~lines 1709-1726)
- Test: `tests/history.test.js` (create)

**Interfaces:**
- Consumes: `histList` (array of `{id,no,date,customer,items:[{name,unit,qty,price}],savedAt}`), `esc()`, `fmt()`, `invoiceTotal()`, `ICON.add`, existing `data-act`/`data-i` delegation on `#historyBody`.
- Produces: for Task 2 — every detail item row carries `<button class="btn icon" data-act="hadd" data-i="{invoiceIndex}" data-j="{itemIndex}" ...>`; detail rows have `class="hist-detail"` and `data-d-i="{invoiceIndex}"`; expand toggle button has `data-act="expand"` and `data-i`. Both live inside `renderHistory()` output of Task 1.

- [ ] **Step 1: Write the failing tests**

Create `tests/history.test.js` with the boot helper copied from `tests/modal.test.js:9-13`, then:

```js
const SEED = [{
  id:'inv_1', no:'1025', date:'20-12-2026', customer:'أحمد', savedAt: 1766200000000,
  items:[
    { name:'قطعة برادة', unit:'كغ', qty:'50', price:'5' },
    { name:'لابتوب ايسر', unit:'قطعة', qty:'1', price:'1200' }
  ]
}];

function seed(dom, history, items){
  const w = dom.window;
  w.eval('historyCache = ' + JSON.stringify(history) + '; itemsCache = ' + JSON.stringify(items || []) + '; renderHistory();');
}

test('invoice row has an expand toggle and detail row is hidden initially', () => {
  const dom = boot();
  seed(dom, SEED);
  const d = dom.window.document;
  const rows = d.querySelectorAll('#historyBody tr');
  assert.strictEqual(rows.length, 2); // main row + detail row
  const toggle = rows[0].querySelector('button[data-act="expand"]');
  assert.ok(toggle, 'main row has expand toggle');
  assert.ok(rows[1].classList.contains('hist-detail'));
  assert.strictEqual(rows[1].style.display, 'none');
});

test('expand toggles independently per row and collapses back', () => {
  const dom = boot();
  const w = dom.window, d = w.document;
  seed(dom, SEED.concat([{ id:'inv_2', no:'1026', date:'21-12-2026', customer:'خالد', savedAt: 1766300000000, items:[] }]));
  const click = sel => d.querySelector(sel).click();
  click('button[data-act="expand"][data-i="0"]');
  assert.strictEqual(d.querySelector('tr.hist-detail[data-d-i="0"]').style.display, '');
  click('button[data-act="expand"][data-i="1"]');           // open second too
  assert.strictEqual(d.querySelector('tr.hist-detail[data-d-i="1"]').style.display, '');
  assert.strictEqual(d.querySelector('tr.hist-detail[data-d-i="0"]').style.display, ''); // still open
  click('button[data-act="expand"][data-i="0"]');           // collapse first
  assert.strictEqual(d.querySelector('tr.hist-detail[data-d-i="0"]').style.display, 'none');
  assert.strictEqual(d.querySelector('tr.hist-detail[data-d-i="1"]').style.display, ''); // unaffected
  assert.strictEqual(d.querySelector('button[data-act="expand"][data-i="0"]').textContent, '▼');
});

test('detail row lists items with name, unit, qty, price and an hadd button', () => {
  const dom = boot();
  seed(dom, SEED);
  const d = dom.window.document;
  d.querySelector('button[data-act="expand"][data-i="0"]').click();
  const detail = d.querySelector('tr.hist-detail[data-d-i="0"]');
  const itemRows = detail.querySelectorAll('tr[data-j]');
  assert.strictEqual(itemRows.length, 2);
  const first = itemRows[0];
  assert.ok(first.textContent.includes('قطعة برادة'));
  assert.ok(first.textContent.includes('كغ'));
  assert.ok(first.textContent.includes('50'));
  assert.ok(first.textContent.includes('5'));
  const btn = first.querySelector('button[data-act="hadd"][data-i="0"][data-j="0"]');
  assert.ok(btn, 'hadd button present with data-i/data-j');
  assert.strictEqual(btn.title, 'إضافة لقائمة الأصناف');
});

test('invoice with zero items shows empty message and no hadd buttons', () => {
  const dom = boot();
  seed(dom, [{ id:'inv_2', no:'1026', date:'21-12-2026', customer:'خالد', savedAt: 1766300000000, items:[] }]);
  const d = dom.window.document;
  d.querySelector('button[data-act="expand"][data-i="0"]').click();
  const detail = d.querySelector('tr.hist-detail[data-d-i="0"]');
  assert.ok(detail.textContent.includes('لا توجد أصناف في هذه الفاتورة'));
  assert.strictEqual(detail.querySelectorAll('button[data-act="hadd"]').length, 0);
});

test('detail row escapes item names', () => {
  const dom = boot();
  seed(dom, [{ id:'inv_3', no:'1027', date:'22-12-2026', customer:'<img src=x>', savedAt: 1766400000000,
    items:[{ name:'<b>صنف</b>', unit:'كغ', qty:'1', price:'2' }] }]);
  const d = dom.window.document;
  d.querySelector('button[data-act="expand"][data-i="0"]').click();
  const detail = d.querySelector('tr.hist-detail[data-d-i="0"]');
  assert.strictEqual(detail.querySelector('td img'), null, 'no element created from name');
  assert.ok(detail.textContent.includes('<b>صنف</b>'), 'markup shows as literal text');
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `node --test tests/history.test.js`
Expected: FAIL — no `data-act="expand"` / `hist-detail` elements (assertion failures).

- [ ] **Step 3: Implement expand rendering in `invoice.html`**

In `renderHistory()` (`invoice.html:1679`):
- Append `'<button class="btn icon gray" title="عرض الأصناف" data-act="expand" data-i="' + i + '">' + (openSet.has(i) ? '▲' : '▼') + '</button> '` as the FIRST button in the actions cell (keep edit/print/del after it).
- After each invoice `<tr>`, emit a detail row:
  `'<tr class="hist-detail" data-d-i="' + i + '" style="display:' + (openSet.has(i) ? '' : 'none') + '"><td colspan="6">…</td></tr>'`
- Detail cell content: if `inv.items` is empty → `'<div class="hist-empty">لا توجد أصناف في هذه الفاتورة</div>'`; otherwise a mini table `.hist-items` with header `الصنف | الوحدة | الكمية | السعر | ` and one `<tr data-j="{j}">` per item: `esc(it.name)`, `esc(it.unit)`, `esc(it.qty)`, `esc(it.price)`, then the `+` button placeholder from Task 2 (`data-act="hadd"` — for now render `'<button class="btn icon" title="إضافة لقائمة الأصناف" data-act="hadd" data-i="' + i + '" data-j="' + j + '">' + ICON.add + '</button>'`).
- Module-level state: `const openHist = new Set();` next to `let histList` — `renderHistory()` reads it; the toggle handler adds/removes the invoice index and calls `renderHistory()`.

In the delegated handler (`invoice.html:1709`), add a branch before the others:
```js
if(b.dataset.act === 'expand'){
  const idx = +b.dataset.i;
  if(openHist.has(idx)) openHist.delete(idx); else openHist.add(idx);
  renderHistory();
  return;
}
```

CSS near `.history-summary` (`invoice.html:413`):
```css
.hist-detail td{ background:#f7f9fc; padding:8px 10px; }
.hist-items{ width:100%; border-collapse:collapse; font-size:13px; }
.hist-items th,.hist-items td{ border-bottom:1px solid #e3e7ec; padding:5px 8px; text-align:center; }
.hist-items td:first-child{ text-align:right; font-weight:bold; }
.hist-empty{ text-align:center; color:#888; font-size:13px; padding:6px 0; }
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test tests/history.test.js`
Expected: PASS (5 tests).

- [ ] **Step 5: Commit**

```bash
git add invoice.html tests/history.test.js
git commit -m "feat: expandable invoice rows in history log"
```

---

### Task 2: `+` button adds item to the saved-items catalog

**Files:**
- Modify: `invoice.html` — `renderHistory()` detail-row builder (button state), delegated click handler (`~line 1709`)
- Test: `tests/history.test.js`

**Interfaces:**
- Consumes (from Task 1): detail buttons `<button data-act="hadd" data-i data-j>`, `histList`, `renderHistory()`.
- Produces: `function historyAddItem(i: number, j: number, btn: HTMLButtonElement): void` — adds `histList[i].items[j]` to the catalog via the Global Constraints save path; flips `btn` in place to `تمت الإضافة` (disabled) without re-rendering. Top-level script scope; called only from the `data-act="hadd"` handler branch.

- [ ] **Step 1: Write the failing tests**

Append to `tests/history.test.js`:

```js
test('+ adds new item via catalog save path', () => {
  const dom = boot();
  const w = dom.window, d = w.document;
  seed(dom, SEED, []);
  d.querySelector('button[data-act="expand"][data-i="0"]').click();
  d.querySelector('button[data-act="hadd"][data-i="0"][data-j="0"]').click();
  const saved = JSON.parse(w.localStorage.getItem('invoice_items_v1'));
  assert.strictEqual(saved.length, 1);
  assert.strictEqual(saved[0].name, 'قطعة برادة');
  assert.deepStrictEqual(saved[0].units, [{ unit:'كغ', price:'5' }]); // qty dropped
  const loaded = w.eval('loadItems()');
  assert.strictEqual(loaded.length, 1);
  const btn = d.querySelector('button[data-act="hadd"][data-i="0"][data-j="0"]');
  assert.strictEqual(btn.disabled, true);
  assert.strictEqual(btn.textContent.trim(), 'تمت الإضافة');
});

test('existing catalog name renders disabled "موجود" and catalog unchanged after click', () => {
  const dom = boot();
  const w = dom.window, d = w.document;
  const before = [{ name:'قطعة برادة', units:[{ unit:'كغ', price:'9' }] }];
  seed(dom, SEED, before);
  d.querySelector('button[data-act="expand"][data-i="0"]').click();
  const btn = d.querySelector('button[data-act="hadd"][data-i="0"][data-j="0"]');
  assert.strictEqual(btn.disabled, true);
  assert.strictEqual(btn.textContent.trim(), 'موجود');
  btn.click();
  assert.deepStrictEqual(w.eval('loadItems()'), before, 'catalog untouched');
});

test('empty unit renders disabled "بلا وحدة" and nothing saved', () => {
  const dom = boot();
  const w = dom.window, d = w.document;
  seed(dom, [{ id:'inv_4', no:'1028', date:'22-12-2026', customer:'x', savedAt: 1766500000000,
    items:[{ name:'صنف بلا وحدة', unit:'', qty:'1', price:'3' }] }], []);
  d.querySelector('button[data-act="expand"][data-i="0"]').click();
  const btn = d.querySelector('button[data-act="hadd"][data-i="0"][data-j="0"]');
  assert.strictEqual(btn.disabled, true);
  assert.strictEqual(btn.textContent.trim(), 'بلا وحدة');
  assert.strictEqual(w.localStorage.getItem('invoice_items_v1'), null);
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `node --test tests/history.test.js`
Expected: NEW tests FAIL (`+` button click does nothing / no saved catalog entry).

- [ ] **Step 3: Implement `historyAddItem(i, j)` and button states in `invoice.html`**

- In the detail-row builder, compute each button's state from `loadItems()` (names set, computed once per `renderHistory()` call before the `.map`):
  - name exists → `<button class="btn icon gray" disabled title="موجود">موجود</button>`
  - `!it.unit` → `<button class="btn icon gray" disabled title="بلا وحدة">بلا وحدة</button>`
  - otherwise → the `+` button with `data-act="hadd"` (Task 1 markup) and visible text `+` (keep `ICON.add` svg).
- Add the handler branch in the delegated click listener:
```js
} else if(b.dataset.act === 'hadd'){
  historyAddItem(+b.dataset.i, +b.dataset.j);
}
```
- Add the function (top-level script scope, near `renderHistory`):
```js
function historyAddItem(i, j){
  const line = (histList[i] || {}).items ? histList[i].items[j] : null;
  if(!line || !line.name || !line.unit) return;
  const list = loadItems();
  if(list.some(x => x.name === line.name)) return;      // option أ: never modify existing
  const rec = { name: line.name, units: [{ unit: line.unit, price: String(line.price == null ? '' : line.price) }] };
  itemsCache = list.concat([rec]);
  writeLS(ITEMS_KEY, itemsCache);
  rowUpsert('items', rec);
  b.disabled = true; b.textContent = 'تمت الإضافة';      // b passed by caller instead — see note
}
```
Implementation note: pass the button element into `historyAddItem(i, j, b)` from the handler so the state flip happens without a re-render (keeps other open detail rows untouched).

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test tests/history.test.js`
Expected: PASS (8 tests total).

- [ ] **Step 5: Commit**

```bash
git add invoice.html tests/history.test.js
git commit -m "feat: add invoice item to catalog from history with safe-skip"
```

---

### Task 3: Full suite, version bump, final verification

**Files:**
- Modify: `index.html` — both `?v=` cache-buster links and the `#ver` span (same values, matching `tests/version.test.js` rules)

**Interfaces:**
- Consumes: nothing; verification only.

- [ ] **Step 1: Run the full test suite**

Run: `node --test tests/apply.test.js tests/modal.test.js tests/settings.test.js tests/store.test.js tests/version.test.js tests/zoom.test.js tests/history.test.js`
Expected: all PASS (30 existing + 8 new = 38).

- [ ] **Step 2: Bump the cache version**

Read `tests/version.test.js` first and follow its exact rule; bump both `?v=` query values in `index.html` and the `#ver` span to the next value in the established sequence (`20261221a` / `x20261221a` if the format holds).

- [ ] **Step 3: Re-run full suite**

Run: same command as Step 1.
Expected: all PASS.

- [ ] **Step 4: Commit**

```bash
git add index.html
git commit -m "chore: bump version for history expand feature"
```
