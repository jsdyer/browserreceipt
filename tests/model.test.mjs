import test from 'node:test';
import assert from 'node:assert/strict';
import {SCHEMA,compareReceipts,comparisonRows,comparisonSummary,validateReceipt,receiptJSON,normalizeConnection,observerURL} from '../web/model.mjs';
const receipt=values=>({schema:SCHEMA,capturedAt:'2026-11-26T00:00:00Z',values});
test('comparison distinguishes absent, false and changed fields without timestamp noise',()=>{assert.deepEqual(compareReceipts(receipt({a:false,b:1}),receipt({a:false,b:2,c:null})).map(x=>x.key),['b','c']);});
test('exports strip network fields by default without mutating captured receipt',()=>{const r=receipt({'Connection · Public IP':'192.0.2.2','DNS · Observed resolver addresses':'192.0.2.3',local:'test'});assert.deepEqual(JSON.parse(receiptJSON(r)).values,{local:'test'});assert.equal(Object.keys(r.values).length,3);assert.equal(Object.keys(JSON.parse(receiptJSON(r,true)).values).length,3);});
test('reject unsupported import structure, objects and oversized strings',()=>{for(const r of [{},receipt([]),receipt({value:{secret:true}}),receipt({a:'a'.repeat(4001)})])assert.throws(()=>validateReceipt(r));});
test('connection schema is bounded and accepts IPv6',()=>{const r=normalizeConnection({data:{ip:'2001:db8::1',asn:64500,organization:'Example',extra:'ignore'}});assert.equal(r['Connection · Public IP'],'2001:db8::1');assert.equal(r['Connection · ASN'],'64500');assert.throws(()=>normalizeConnection({data:{ip:'<script>'}}));});
test('optional observer accepts HTTPS origins only',()=>{assert.equal(observerURL('https://observer.example/'),'https://observer.example');for(const url of ['http://example.com','https://user:secret@example.com','https://example.com/path','https://example.com/?token=x','javascript:alert(1)'])assert.throws(()=>observerURL(url));});

test('file comparison separates missing, unexposed, false and equal printed values', () => {
 const before = receipt({absentAfter: null, value: false, matches: null, type: 1, equalText: true});
 const after = receipt({absentBefore: false, value: null, matches: null, type: '1', equalText: 'Yes'});
 const rows = comparisonRows(before, after);
 const keyed = Object.fromEntries(rows.map(row => [row.key, row]));
 assert.equal(keyed.absentAfter.before, 'Not exposed');
 assert.equal(keyed.absentAfter.after, 'Absent from export');
 assert.equal(keyed.absentBefore.kind, 'onlyAfter');
 assert.equal(keyed.matches.kind, 'same');
 assert.notEqual(keyed.type.before, keyed.type.after);
 assert.notEqual(keyed.equalText.before, keyed.equalText.after);
 assert.deepEqual(comparisonSummary(rows).counts, {changed: 3, onlyBefore: 1, onlyAfter: 1, same: 1});
});
test('counts summary strips values, custom labels, network data, timestamps and filenames', () => {
 const a = receipt({'DNS · Observed resolver addresses': '192.0.2.3', 'private.example · a': 'secret'});
 const b = receipt({'DNS · Observed resolver addresses': '192.0.2.7', 'private.example · a': 'secret',
  'after-only field': 'a secret browser version'});
 const sum = comparisonSummary(comparisonRows(a, b));
 assert.deepEqual(sum.categories.map(x => x.category), ['DNS', 'Other']);
 for (const value of ['private.example', 'Observed resolver', '192.0.2', 'secret', 'after-only field', '2026-']) {
  assert.ok(!JSON.stringify(sum).includes(value));
 }
 assert.throws(() => validateReceipt(sum));
 assert.throws(() => validateReceipt(receipt({tooLarge: Infinity})));
 const weird = validateReceipt(JSON.parse('{"schema":"coolcode.browserreceipt.v1","capturedAt":"2026-01-01","values":{"__proto__":"x","constructor":null}}'));
 assert.equal(comparisonRows(weird, receipt({})).filter(x => x.kind === 'onlyBefore').length, 2);
 assert.deepEqual(comparisonSummary(comparisonRows(receipt({}), receipt({}))).categories, []);
});

test('field filters match labels across groups without changing the full receipt', async () => {
  const {matchingFields} = await import('../web/model.mjs');
  const keys = ['Browser · Languages', 'Locale · Time zone', 'Network · Browser online'];
  assert.deepEqual(matchingFields(keys, ' zONE time ', ''), [keys[1]]);
  assert.deepEqual(matchingFields(keys, 'browser', 'Network'), [keys[2]]);
  assert.deepEqual(matchingFields(keys, '', 'Browser'), [keys[0]]);
  assert.deepEqual(matchingFields(keys, 'unknown', ''), []);
  assert.deepEqual(matchingFields(keys, '', ''), [...keys]);
  assert.equal(keys.length,3);
});
