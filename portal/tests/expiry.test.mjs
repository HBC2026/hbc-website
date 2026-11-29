import assert from 'node:assert/strict';
import { alertTone } from '../src/lib/expiry.ts';

const on = '2026-11-29';

assert.equal(alertTone(null, on), null);
assert.equal(alertTone('2026-10-01', on), 'red');   // already expired
assert.equal(alertTone('2026-11-29', on), 'red');   // expires today
assert.equal(alertTone('2026-12-28', on), 'red');   // 29 days away
assert.equal(alertTone('2026-12-29', on), 'gold');  // exactly 30 days: not "less than 30"
assert.equal(alertTone('2027-02-27', on), 'gold');
assert.equal(alertTone('2027-02-28', on), null);    // 3 months from 29 Nov is the end of February
assert.equal(alertTone('2027-03-15', on), null);

assert.equal(alertTone('2027-04-14', '2027-01-15'), 'gold');
assert.equal(alertTone('2027-04-15', '2027-01-15'), null); // exactly 3 months: not "less than"
console.log('All passed');
