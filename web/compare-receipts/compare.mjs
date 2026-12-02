import {SCHEMA, comparisonRows, comparisonSummary, validateReceipt} from '../model.mjs';

const $ = id => document.getElementById(id);
const pairs = {before: null, after: null};
const revision = {before: 0, after: 0};
const labels = {changed: 'Changed', onlyBefore: 'Only before', onlyAfter: 'Only after', same: 'Same'};
let rows = [], summary = null;

function node(tag, text) {
 const el = document.createElement(tag);
 el.textContent = text;
 return el;
}

function makeTable() {
 const table = document.createElement('table');
 table.createCaption().textContent = 'Field counts by category';
 const header = table.createTHead().insertRow();
 for (const value of ['Category', ...Object.values(labels)]) {
  const th = node('th', value); th.scope = 'col'; header.append(th);
 }
 const body = table.createTBody();
 function addCounts(target, label, counts) {
  const row = target.insertRow();
  const th = node('th', label); th.scope = 'row'; row.append(th);
  for (const kind of Object.keys(labels)) row.insertCell().textContent = counts[kind];
 }
 for (const counts of summary.categories) addCounts(body, counts.category, counts);
 addCounts(table.createTFoot(), 'Total', summary.counts);
 return table;
}

function renderFields() {
 const filter = $('view').value;
 const found = rows.filter(row => filter === 'all' || (filter === 'differences' ? row.kind !== 'same' : row.kind === filter));
 const list = $('field-list');
 list.replaceChildren();
 for (const row of found) {
  const item = document.createElement('li');
  item.append(node('strong', row.key), node('span', labels[row.kind]));
  const values = document.createElement('dl');
  for (const [label, value] of [['Before', row.before], ['After', row.after]]) {
   values.append(node('dt', label), node('dd', value));
  }
  item.append(values); list.append(item);
 }
 $('empty-fields').hidden = found.length > 0;
}

function render(message) {
 $('values').open = false;
 $('view').value = 'differences';
 $('field-list').replaceChildren();
 $('group-summary').replaceChildren();
 summary = null; rows = [];
 const ready = Boolean(pairs.before && pairs.after);
 $('result').hidden = !ready;
 $('clear').disabled = !pairs.before && !pairs.after && !$('before-file').value && !$('after-file').value;
 if (ready) {
  rows = comparisonRows(pairs.before, pairs.after);
  summary = comparisonSummary(rows);
  $('group-summary').append(makeTable());
  const {changed, onlyBefore, onlyAfter, same} = summary.counts;
  $('pair-status').textContent = `Compared ${rows.length} fields. Changed: ${changed}. Only before: ${onlyBefore}. Only after: ${onlyAfter}. Same: ${same}.`;
 } else {
  $('pair-status').textContent = message || 'Choose both files to compare them.';
 }
}

function clearPair() {
 for (const side of ['before', 'after']) {
  revision[side]++; pairs[side] = null; $(side + '-file').value = '';
  $(side + '-note').textContent = side === 'before' ? 'Choose the earlier export.' : 'Choose the later export.';
 }
 render();
}

for (const side of ['before', 'after']) {
 const input = $(side + '-file'), note = $(side + '-note');
 input.addEventListener('change', async () => {
  const file = input.files[0], token = ++revision[side];
  pairs[side] = null;
  if (!file) { note.textContent = 'Choose a receipt.'; render(); return; }
  note.textContent = 'Reading…'; render('Reading the selected file…');
  try {
   if (file.size > 100000) throw new Error('Choose a Browser Receipt export no larger than 100,000 bytes.');
   let parsed;
   try { parsed = JSON.parse(await file.text()); }
   catch { throw new Error('This file could not be read as JSON.'); }
   const valid = validateReceipt(parsed);
   if (revision[side] !== token) return;
   pairs[side] = valid; note.textContent = 'Captured ' + new Date(valid.capturedAt).toISOString();
   render('Receipt loaded. Choose the other export to compare.');
  } catch (error) {
   if (revision[side] !== token) return;
   input.value = ''; note.textContent = error.message;
   render(`${side === 'before' ? 'Before' : 'After'} receipt: ${error.message}`);
  }
 });
}
$('example').addEventListener('click', () => {
 clearPair();
 const common = {'Privacy · Colour preference': 'Light / no dark preference'};
 pairs.before = {schema: SCHEMA, capturedAt: '2026-01-01T10:00:00Z', values: {
  ...common, 'Privacy · Reduced motion': false, 'Display · Viewport': '1280 × 800 CSS pixels', 'Hardware · Memory estimate (GB)': null}};
 pairs.after = {schema: SCHEMA, capturedAt: '2026-01-01T11:00:00Z', values: {
  ...common, 'Privacy · Reduced motion': true, 'Display · Viewport': '900 × 800 CSS pixels', 'Permissions · geolocation': 'prompt'}};
 $('before-note').textContent = 'Illustrative before receipt'; $('after-note').textContent = 'Illustrative after receipt';
 render();
});
$('clear').addEventListener('click', clearPair);
$('values').addEventListener('toggle', () => {
 if ($('values').open) renderFields(); else $('field-list').replaceChildren();
});
$('view').addEventListener('change', renderFields);
$('download-summary').addEventListener('click', () => {
 if (!summary) return;
 const link = document.createElement('a');
 link.href = URL.createObjectURL(new Blob([JSON.stringify(summary, null, 2) + '\n'], {type: 'application/json'}));
 link.download = 'browser-receipt-counts.json'; link.click();
 setTimeout(() => URL.revokeObjectURL(link.href), 1000);
});
