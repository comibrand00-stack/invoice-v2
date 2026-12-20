const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const HTML = fs.readFileSync(path.join(__dirname, '..', 'invoice.html'), 'utf8');

function styleBlock(){
  const m = HTML.match(/<style>([\s\S]*?)<\/style>/);
  assert.ok(m, 'invoice.html has a <style> block');
  return m[1];
}

function scriptBlock(){
  const m = HTML.match(/<script>\n([\s\S]*?)<\/script>/);
  assert.ok(m, 'invoice.html has an inline <script> block');
  return m[1];
}

// Task 1: CSS variables exist with exact defaults
test('root defines --app-font, --table-font, --row-height with defaults', () => {
  const css = styleBlock();
  assert.match(css, /--app-font:\s*"Arial","Helvetica Neue",Helvetica,sans-serif/);
  assert.match(css, /--table-font:\s*14\.5px/);
  assert.match(css, /--row-height:\s*25px/);
});

test('table font-size comes from var, not literal 14.5px', () => {
  const css = styleBlock();
  const tableRule = css.match(/table\{[^}]*\}/);
  assert.ok(tableRule, 'table rule exists');
  assert.match(tableRule[0], /font-size:var\(--table-font\)/);
  assert.doesNotMatch(tableRule[0], /14\.5px/);
});

test('th,td height comes from var, not literal 25px', () => {
  const css = styleBlock();
  const thTd = css.match(/th,td\{[^}]*\}/);
  assert.ok(thTd, 'th,td rule exists');
  assert.match(thTd[0], /height:var\(--row-height\)/);
  assert.doesNotMatch(thTd[0], /height:25px/);
});

test('derived sizes are calc from base vars', () => {
  const css = styleBlock();
  assert.match(css, /tbody td\.col-name[^\{]*\{[^}]*font-size:calc\(var\(--table-font\) \+ 2\.5px\)/);
  assert.match(css, /\.items-body td\{[^}]*height:calc\(var\(--row-height\) \+ 2px\)/);
  assert.match(css, /tfoot td\{[^}]*height:calc\(var\(--row-height\) \+ 3px\)/);
});

test('html,body font-family uses var(--app-font)', () => {
  const css = styleBlock();
  const rule = css.match(/html,body\{[^}]*\}/);
  assert.ok(rule, 'html,body rule exists');
  assert.match(rule[0], /font-family:var\(--app-font\)/);
});

test('modal and printArea table fonts scale from var but keep 14px default', () => {
  const css = styleBlock();
  assert.match(css, /\.modal-body table\{[^}]*font-size:calc\(var\(--table-font\) - 0\.5px\)/);
  assert.match(css, /#printArea table\{[^}]*font-size:calc\(var\(--table-font\) - 0\.5px\)/);
});

test('grand total and footer label scale from table font with fixed offsets', () => {
  const css = styleBlock();
  assert.match(css, /\.foot-total\{[^}]*font-size:calc\(var\(--table-font\) \+ 0\.5px\)/);
  assert.match(css, /\.foot-label\{[^}]*font-size:calc\(var\(--table-font\) \+ 3\.5px\)/);
});

