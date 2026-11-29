import assert from 'node:assert/strict';
import { available, outByItem, stillOut } from '../src/lib/storeCheckout.ts';

const c = (item_id, qty, returned_qty) => ({ item_id, qty, returned_qty });
assert.equal(stillOut(c('a', '2.50', '1.00')), 1.5);                       // numerics may arrive as strings
assert.deepEqual([...outByItem([c('a', 2, 0), c('a', 1, 1), c('a', 0.1, 0), c('a', 0.2, 0), c(null, 1, 1)])], [['a', 2.3]]);
assert.equal(available(3, 2), 1);
assert.equal(available(0.3, 0.1), 0.2);
assert.equal(available(1, 2), 0);
console.log('All passed');
