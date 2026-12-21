# Settings Menu Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a settings modal (font family, font size, rows-per-page + row height) to the invoice app, applied live to the whole app and to print, persisted in localStorage.

**Architecture:** All visual settings are CSS custom properties on `:root`, redefined at runtime by JS. Row count is a JS value read from the same settings store. The modal follows the existing `.modal` pattern already used by items/history/customers modals in the single-file app.

**Tech Stack:** Single static HTML file (`invoice.html`), vanilla JS, CSS variables. No build, no dependencies.

**Spec:** `docs/superpowers/specs/2026-12-20-settings-menu-design.md`

## Global Constraints

- Only file modified: `invoice.html` (except this plan and the spec).
- Settings storage key: `invoice_settings_v1` with shape `{ font:'Arial', tableFont:14.5, rows:34, rowHeight:25 }`, read/written via existing `readLS`/`writeLS` helpers.
- Defaults exactly: font `Arial`, tableFont `14.5`, rows `34`, rowHeight `25`.
- Slider ranges exactly: tableFont 12–20 (step 0.5), rows 15–50 (step 1), rowHeight 20–40 (step 1).
- Font options exactly: Arial, Tahoma, Calibri, Times New Roman, Segoe UI, Georgia.
- Existing derived values stay proportional to their base: item cell font = `tableFont + 2.5px`, items-body row height = `rowHeight + 2px`, tfoot height = `rowHeight + 3px`.
- Arabic UI copy; modal markup mirrors the existing `#customersModal` structure.
- No Supabase sync for settings (localStorage only).

## Review Focus

- Changing rows count with a filled multi-page invoice loses or duplicates items — the rebuild must redistribute items in order across `ceil(items/ROWS)` pages (test: fill 40 items, set rows=20, expect 2 pages, items 1–40 intact, totals unchanged).
- Settings not applied before first page build (flash of default styles / ROWS=34 used despite setting) — `loadSettings()` must run before `startApp()` builds pages (test: set rows=20, reload, expect first page has 20 rows).
- Print output ignoring settings — verify Ctrl+P preview reflects font/size/height (test: set tableFont=18, print preview shows larger table text).
- Corrupt/absent settings in localStorage crash the app — `readLS` fallback + a normalize step clamps out-of-range values (test: write `{rows:999}` manually, expect clamped to 50 on load).
- Rows slider dragged rapidly spams rebuilds — rebuild debounced ~250ms and only when value actually changed (test: drag slider, expect single rebuild, no data loss).

---

### Task 1: CSS variables for font, size, and row height

**Files:**
- Modify: `invoice.html` (style block, `:root` at line ~9 and rules at lines ~144–187)

**Interfaces:**
- Consumes: nothing (pure CSS).
- Produces: CSS custom properties `--app-font`, `--table-font`, `--row-height` on `:root` with defaults `Arial, Helvetica, sans-serif`, `14.5px`, `25px` — Task 2 and 3 re-define these at runtime.

- [ ] **Step 1: Extend `:root` with the three variables**

```css
:root{
  --line:#000;
  --pad:6px;
  --app-font:"Arial","Helvetica Neue",Helvetica,sans-serif;
  --table-font:14.5px;
  --row-height:25px;
}
```

- [ ] **Step 2: Point existing rules at the variables**

Replace in the style block (keep every other declaration identical):
- `html,body{ ... font-family:"Arial",... }` → `font-family:var(--app-font);`
- `table{ ... font-size:14.5px; ... }` → `font-size:var(--table-font);`
- `th,td{ ... height:25px; ... }` → `height:var(--row-height);`
- `tbody td.col-name, ...{ font-size:17px; }` → `font-size:calc(var(--table-font) + 2.5px);`
- `.items-body td{ height:27px; ... }` → `height:calc(var(--row-height) + 2px);`
- `tfoot td{ height:28px; ... }` → `height:calc(var(--row-height) + 3px);`
- `input.plain{ ... font-size:14.5px; ... }` → `font-size:var(--table-font);`
- `#customer{ font-weight:bold; font-size:17px; }` → `font-size:calc(var(--table-font) + 2.5px);`
- `#customer` and `.foot-label` also take `font-family:var(--app-font)` where they set a literal font family.

Leave `.foot-label`'s `font-size:18px` and `.foot-total`'s `font-size:15px` unchanged (spec does not scale the footer).

- [ ] **Step 3: Verify visually**

Open `invoice.html` in a browser. Expected: page looks byte-for-byte identical to before (default values equal old literals).

---

### Task 2: Settings store + ROWS from settings

**Files:**
- Modify: `invoice.html` (script block; `const ROWS = 34;` at line ~642; IIFE at line ~2061)

**Interfaces:**
- Consumes: `readLS(key, fallback)`, `writeLS(key, val)` (already exist).
- Produces:
  - `const SETTINGS_KEY = 'invoice_settings_v1'`
  - `let SETTINGS` — normalized settings object, the four keys from Global Constraints.
  - `function loadSettings(): void` — reads + clamps, assigns `SETTINGS`.
  - `function saveSettings(): void` — writes `SETTINGS` via `writeLS`.
  - `ROWS` becomes `let` initialized from `SETTINGS.rows` (Task 4 keeps it in sync).

- [ ] **Step 1: Add settings constants and normalize logic**

Place right after `const ROWS = 34;` replacement:

```js
const SETTINGS_KEY = 'invoice_settings_v1';
const SETTINGS_DEFAULTS = { font:'Arial', tableFont:14.5, rows:34, rowHeight:25 };
const FONT_OPTIONS = ['Arial','Tahoma','Calibri','Times New Roman','Segoe UI','Georgia'];
let SETTINGS = Object.assign({}, SETTINGS_DEFAULTS);
let ROWS = SETTINGS_DEFAULTS.rows;
function clampNum(v, min, max, dflt){
  const n = parseFloat(v);
  return isFinite(n) ? Math.min(max, Math.max(min, n)) : dflt;
}
function loadSettings(){
  const s = readLS(SETTINGS_KEY, {});
  SETTINGS = {
    font: FONT_OPTIONS.includes(s.font) ? s.font : SETTINGS_DEFAULTS.font,
    tableFont: clampNum(s.tableFont, 12, 20, SETTINGS_DEFAULTS.tableFont),
    rows: Math.round(clampNum(s.rows, 15, 50, SETTINGS_DEFAULTS.rows)),
    rowHeight: Math.round(clampNum(s.rowHeight, 20, 40, SETTINGS_DEFAULTS.rowHeight))
  };
  ROWS = SETTINGS.rows;
}
function saveSettings(){ writeLS(SETTINGS_KEY, SETTINGS); }
```

- [ ] **Step 2: Call `loadSettings()` before app start**

In the bottom IIFE, first line: `loadSettings();` (before `fillProjSel();`).

- [ ] **Step 3: Verify**

In the browser console: `localStorage.setItem('invoice_settings_v1', JSON.stringify({rows:999})); location.reload();` then `SETTINGS` → `rows: 50`, `ROWS` → `50`. Then delete the key and reload → defaults.

---

### Task 3: Settings modal HTML + gear button + open/close

**Files:**
- Modify: `invoice.html` (toolbar `tb-end` div at line ~459; modal area before `<div id="printArea">` at line ~638)

**Interfaces:**
- Consumes: existing `.modal` CSS classes and `esc()` helper.
- Produces:
  - Gear button in `.tb-end` with `onclick="openSettings()"`, `title="الإعدادات"`.
  - `#settingsModal` containing: `#setFont` (select), `#setSize` (range), `#setRows` (range), `#setHeight` (range), each with a `<span>` value label (`#setSizeVal`, `#setRowsVal`, `#setHeightVal`), plus `#resetSettings` button.
  - Functions `openSettings()`, `closeSettings()` (Task 4 wires the inputs).

- [ ] **Step 1: Add gear button after the logout button in `.tb-end`**

Same pattern as sibling buttons; gear SVG stroke icon, `title="الإعدادات"`.

- [ ] **Step 2: Add `#settingsModal` markup before `#printArea`**

Follow `#customersModal` structure exactly: `modal-head` with title "الإعدادات" + close ×, `modal-body` with three labeled fieldsets:

- **الخط**: `<select id="setFont">` — options generated in JS from `FONT_OPTIONS` (or literal options matching exactly).
- **الحجم**: label "حجم خط الجدول" + `<input type="range" id="setSize" min="12" max="20" step="0.5">` + `<span id="setSizeVal">`.
- **الصفوف**: label "عدد الصفوف في الصفحة" + range `#setRows` `min="15" max="50" step="1"` + `#setRowsVal`; label "ارتفاع الصف" + range `#setHeight` `min="20" max="40" step="1"` + `#setHeightVal`.

`modal-actions`: `<button class="btn gray" onclick="closeSettings()">إغلاق</button>` and `<button class="btn red" id="resetSettings">استعادة الافتراضية</button>`.

- [ ] **Step 3: Add `openSettings`/`closeSettings` functions**

`openSettings()` fills control values from `SETTINGS` (select value, slider values + labels) then adds `.open` to `#settingsModal`. `closeSettings()` removes `.open`.

- [ ] **Step 4: Verify**

Open page → gear visible in toolbar → click → modal opens with defaults (Arial, 14.5, 34, 25), × and إغلاق close it. Changing values in this state does nothing yet (expected — Task 4).

---

### Task 4: Live apply + persistence + row rebuild

**Files:**
- Modify: `invoice.html` (script block, near `openSettings`)

**Interfaces:**
- Consumes: `SETTINGS`, `saveSettings()`, `ROWS`, `renumberAll()`, `recalcAll()`, `syncPageHeaders()`, `scheduleDraft()`, `scheduleAutoSave()`, `getBodies()`, `getPages()`, `buildBody(tbody, count)`, `createPage(isFirst)` — all existing.
- Produces:
  - `function applySettings(): void` — writes CSS vars to `document.documentElement.style`, sets `ROWS = SETTINGS.rows`.
  - `function rebuildRows(): void` — redistributes existing items across pages at new `ROWS`, preserving order and content.
  - Input handlers on the four controls + `#resetSettings`.

- [ ] **Step 1: Implement `applySettings()`**

```js
function applySettings(){
  const st = document.documentElement.style;
  st.setProperty('--app-font', '"' + SETTINGS.font + '","Helvetica Neue",Helvetica,sans-serif');
  st.setProperty('--table-font', SETTINGS.tableFont + 'px');
  st.setProperty('--row-height', SETTINGS.rowHeight + 'px');
  ROWS = SETTINGS.rows;
}
```

- [ ] **Step 2: Implement `rebuildRows()`**

Algorithm (reuse `fillForm`'s redistribution pattern):
1. Collect all items from `collectInvoice()` (existing — returns `{no,date,customer,items}`).
2. Rebuild pages: `container.innerHTML=''`, page count `Math.max(1, Math.ceil(items.length / ROWS))`, `createPage(p===0)` + `buildBody(..., ROWS)` for each.
3. Fill rows in order (same cell-mapping loop as `fillForm`), then `syncPageHeaders(); renumberAll(); recalcAll(); saveDraft();`.

It may reuse `fillForm(collectInvoice())` directly if that preserves current values — state that choice in the implementation.

- [ ] **Step 3: Wire controls**

On `input` for `#setFont`, `#setSize`, `#setHeight`: update `SETTINGS`, update the value label, `applySettings()`, `saveSettings()` (row height/font need no rebuild).

On `input` for `#setRows`: update `SETTINGS`, label, `saveSettings()`, and debounce 250ms `rebuildRows()` (only if the value actually changed since last rebuild).

On click `#resetSettings`: copy `SETTINGS_DEFAULTS` into `SETTINGS`, refresh all control values/labels, `applySettings()`, `saveSettings()`, `rebuildRows()`.

- [ ] **Step 4: Call `applySettings()` at startup**

In `loadSettings()` caller path or top of IIFE right after `loadSettings();` — so vars exist before first `buildFirstPage()`.

- [ ] **Step 5: Verify (covers Review Focus items 1, 2, 4, 5)**

1. Set rows=20, reload → first page has exactly 20 rows.
2. Fill 40 items across pages at rows=34, change to rows=20 → 2 pages, all 40 items in original order, totals identical, no duplicates.
3. Drag the rows slider across its range quickly → no lost items, app stays responsive.
4. Font=Tajawal absent from list → only the 6 listed fonts selectable; `localStorage` garbage `{rows:999}` clamps to 50.
5. Reload → all four settings persisted.

---

### Task 5: Print verification + version bump

**Files:**
- Modify: `invoice.html` (title `?v=` cache-buster in `index.html` line 6/9 and version span line ~425)

**Interfaces:**
- Consumes: Tasks 1–4.
- Produces: cache-busted URL so returning users get the update.

- [ ] **Step 1: Print check (Review Focus item 3)**

Set tableFont=18, rowHeight=35, font=Tahoma → Ctrl+P preview: table text visibly larger, rows taller, font changed; `#printArea` statements (كشف حساب) also use the settings.

- [ ] **Step 2: Bump version**

Update `index.html` `?v=` and the `#ver` span to `x20261220i` (both files).

- [ ] **Step 3: Full regression pass**

Login/offline entry, add item from catalog, autocomplete, save invoice, history open/print, customers statement — all still work; default appearance unchanged before touching settings.
