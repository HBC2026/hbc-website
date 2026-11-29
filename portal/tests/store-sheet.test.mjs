import assert from 'node:assert/strict';
import { firstProblem, isChanged, matches } from '../src/lib/storeSheet.ts';

const row = (key, patch = {}) => ({ key, id: key, item: 'Conduit 3/4', description: '', purchase_date: '', useful_life: '', decommission_date: '', warranty: '', location: 'Store Room', qty: '1.00', condition: 'Good', status: 'In store', savedQty: 1, photos: [{ path: 'p1' }], ...patch });

assert.equal(isChanged(row('a'), row('a')), false);
assert.equal(isChanged(row('a'), undefined), true);
assert.equal(isChanged(row('a', { location: 'Vehicle' }), row('a')), true);
assert.equal(isChanged(row('a', { qty: '1' }), row('a')), false);                 // same number
assert.equal(isChanged(row('a', { qty: '3', savedQty: 3 }), row('a')), false);    // refreshed after "used up"
assert.equal(isChanged(row('a', { qty: '2' }), row('a')), true);
assert.equal(isChanged(row('a', { photos: [] }), row('a')), true);
assert.equal(isChanged(row('a', { photos: [{ path: null, file: {} }] }), row('a')), true);

assert.equal(matches(row('a'), '  conduit '), true);
assert.equal(matches(row('a'), 'vehicle'), false);

const none = new Map();
assert.equal(firstProblem([row('a'), row('b')], none), null);
// same names: the problem points at the one row that has it
assert.deepEqual(firstProblem([row('a'), row('b', { qty: '' })], none), { key: 'b', message: '“Conduit 3/4”: quantity must be a number, 0 or more' });
assert.deepEqual(firstProblem([row('a', { item: ' ' })], none), { key: 'a', message: 'Row 1 has no item name' });
assert.equal(firstProblem([row('a', { useful_life: 'x' })], none).message, '“Conduit 3/4”: useful life must be a number of years, 0 or more');
assert.equal(firstProblem([row('a', { purchase_date: '2026-02-01', decommission_date: '2026-01-01' })], none).message, '“Conduit 3/4”: out-of-commission date is before the purchase date');
assert.equal(firstProblem([row('a')], new Map([['a', 2]])).message, '“Conduit 3/4”: quantity cannot be less than the 2 still out');
console.log('All passed');

// condition tabs: a tab narrows the list, but a search looks everywhere
const { inTab } = await import('../src/lib/storeSheet.ts');
const mixed = [row('g'), row('n', { condition: 'New', item: 'Drill' }), row('s', { condition: 'Scrap' })];
const keys = (q, tab) => inTab(mixed, q, tab).map((r) => r.key).join('');
assert.equal(keys('', 'All'), 'gns');
assert.equal(keys('', 'New'), 'n');
assert.equal(keys('', 'Broken'), '');
assert.equal(keys('conduit', 'New'), 'gs');
assert.equal(keys('   ', 'Scrap'), 's');
console.log('Tabs passed');
