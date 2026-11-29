// DB tests for store check out and return (0047), run on PGlite with Supabase stubs.
//   npm i --no-save @electric-sql/pglite && node supabase/tests/store_checkout.mjs
import { PGlite } from '@electric-sql/pglite';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const dir = join(here, '..', 'migrations');
const mig = (f) => readFileSync(join(dir, f), 'utf8');
const db = new PGlite();

let failed = 0;
const ok = (cond, name) => { console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}`); if (!cond) failed++; };
const q = async (sql) => (await db.query(sql)).rows;
const fails = async (sql) => { try { await db.exec(sql); return false; } catch { return true; } };

await db.exec(`
  create schema auth; create schema storage;
  create table auth.users (id uuid primary key default gen_random_uuid(), email text, raw_user_meta_data jsonb);
  create function auth.uid() returns uuid language sql stable as
    $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
  create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text);
  alter table storage.objects enable row level security;
  create function storage.foldername(name text) returns text[] language sql immutable as
    $$ select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1] $$;
  create role anon; create role authenticated;
`);


// schema migrations only; 0033, 0034, 0036 and 0037 are one-off data changes
const skip = /^00(33|34|36|37)_/;
const U1 = '11111111-1111-1111-1111-111111111111'; // administrator
const U3 = '33333333-3333-3333-3333-333333333333'; // viewer only
const U4 = '44444444-4444-4444-4444-444444444444'; // member of nothing
const files = readdirSync(dir).filter((f) => f.endsWith('.sql') && !skip.test(f)).sort();
const run = async (f) => {
  try { await db.exec(mig(f)); } catch (e) { console.log(`FAIL  migration ${f}: ${e.message}`); process.exit(1); }
};
for (const f of files) {
  if (f.startsWith('0007_')) await db.exec(`insert into auth.users (id, email) values ('${U1}', 'a@x.test')`);
  await run(f);
  if (f.startsWith('0047_') || f.startsWith('0048_')) await run(f); // re-runnable
}
const HBC = (await q(`select id from companies where code = 'HBC'`))[0].id;
for (const u of [U3, U4]) await db.exec(`insert into auth.users (id, email) values ('${u}', '${u}@x.test')`);
await db.exec(`delete from company_members where user_id <> '${U1}'`);
await db.exec(`insert into company_members (user_id, company_id, role) values ('${U3}', '${HBC}', 'viewer')`);
await db.exec(`grant usage on schema public, storage to anon, authenticated;
  grant all on all tables in schema public to authenticated;
  grant all on all tables in schema storage to authenticated;`);
const SIG = 'data:image/png;base64,AAAA';

async function as(user, company) {
  await db.exec('reset role');
  await db.exec(`select set_config('request.jwt.claim.sub', '${user}', false)`);
  await db.exec(`select set_config('request.headers', '${JSON.stringify({ 'x-company-id': company })}', false)`);
  await db.exec('set role authenticated');
}
const save = (rows, removed = []) => `select store_save_all('${JSON.stringify(rows)}'::jsonb, '{${removed.join(',')}}'::uuid[], 'chk', '2026-11-01', '${SIG}')`;
const add = (item) => `select store_add_item('${JSON.stringify(item)}'::jsonb) id`;

const msg = async (sql) => { try { await db.exec(sql); return ''; } catch (e) { return e.message; } };
const lit = (s) => `'${String(s).replace(/'/g, "''")}'`;
const out = (item, who, qty, site = '') => `select store_checkout('${item}', ${lit(who)}, ${qty}, ${lit(site)}, '2026-11-29') id`;
const back = (id, qty, note = '') => `select store_return('${id}', ${qty}, ${lit(note)}, '2026-11-30')`;
const sheet = () => q(`select id, item, qty from store_items order by sort_order`);

await as(U1, HBC);
const G = (await q(add({ item: 'Grinder', qty: 3 })))[0].id;
const C1 = (await q(out(G, "  Sean O'Neil  ", 2, ' Site A ')))[0].id;
const c = async (id) => (await q(`select * from store_checkouts where id = '${id}'`))[0];
ok((await c(C1)).taken_by === "Sean O'Neil" && (await c(C1)).site === 'Site A' && (await c(C1)).item_name === 'Grinder', 'a check out stores the trimmed name, site and item name');
ok((await msg(out(G, 'بلال', 2))).includes('Only 1 available.'), 'cannot take more than is available');
const C2 = (await q(out(G, 'بلال', 1)))[0].id;
ok((await c(C2)).taken_by === 'بلال', 'an Arabic name is stored intact');
ok((await msg(out(G, 'late', 1))).includes('Only 0 available.'), 'the last one cannot be taken twice');
ok((await msg(out(G, '   ', 1))).includes('Enter the name'), 'a name is required');
for (const bad of [0, -1, 0.001, 'null']) ok((await msg(out(G, 'x', bad))).includes('more than 0'), `quantity ${bad} is refused`);

ok((await msg(save((await sheet()).filter((r) => r.id !== G), [G]))).includes('"Grinder" cannot be deleted: 3 still out.'), 'an item that is out cannot be deleted');
ok((await msg(save((await sheet()).map((r) => (r.id === G ? { ...r, qty: 2 } : r))))).includes('quantity cannot be less than the 3 still out'), 'quantity cannot go below what is out');
ok(!(await fails(save(await sheet()))), 'saving the sheet unchanged still works while items are out');
ok(Number((await q(`select qty from store_items where id = '${G}'`))[0].qty) === 3, 'a refused save changes nothing');

await db.exec(back(C1, 1, ' handle cracked '));
ok(Number((await c(C1)).returned_qty) === 1, 'part of a checkout can be returned');
ok((await q(`select note from store_returns where checkout_id = '${C1}'`))[0].note === 'handle cracked', 'the return keeps its note');
ok((await msg(back(C1, 2))).includes('Only 1 still out.'), 'cannot return more than is out');
await db.exec(back(C1, 1));
ok((await msg(back(C1, 1))).includes('Only 0 still out.'), 'a returned checkout cannot be returned again');
await db.exec(back(C2, 1));

await as(U3, HBC);
ok((await q(`select count(*)::int n from store_checkouts`))[0].n === 2, 'a viewer reads checkouts');
ok(await fails(out(G, 'v', 1)), 'a viewer cannot check out');
ok(await fails(back(C2, 1)), 'a viewer cannot return');
await as(U4, HBC);
ok((await q(`select count(*)::int n from store_checkouts`))[0].n === 0, 'someone in no company reads no checkouts');
ok(await fails(out(G, 'n', 1)), 'someone in no company cannot check out');

await as(U1, HBC);
await db.exec(`delete from store_checkouts`);
ok((await q(`select count(*)::int n from store_checkouts`))[0].n === 2, 'no direct deletes from the table');
await db.exec(save((await sheet()).map((r) => (r.id === G ? { ...r, item: 'Big grinder' } : r))));
await db.exec(save((await sheet()).filter((r) => r.id !== G), [G]));
const kept = await q(`select item_id, item_name from store_checkouts`);
ok(kept.length === 2 && kept.every((r) => r.item_id === null && r.item_name === 'Big grinder'), 'deleting a returned item keeps its history under its latest name');

// 0048: the condition an item came back in, and items used up on site
await as(U1, HBC);
const H = (await q(add({ item: 'Hose', qty: 5 })))[0].id;
const C3 = (await q(out(H, 'Hassan', 4)))[0].id;
const withCond = (cond, n = 1) => `select store_return('${C3}', ${n}, '', '2026-11-30', ${cond})`;
const hose = async () => (await q(`select * from store_items where id = '${H}'`))[0];
ok(!(await fails(withCond("'Needs repair'"))), 'a return records the condition');
ok((await q(`select to_jsonb(r) ->> 'condition' c from store_returns r where checkout_id = '${C3}'`))[0]?.c === 'Needs repair', 'the condition is stored on the return');
ok((await hose()).condition === 'Good' && Number((await hose()).qty) === 5, "a return leaves the item's condition and quantity alone");
ok((await msg(withCond("'Wet'"))).includes('Choose the condition'), 'an unknown condition is refused');
ok(!(await fails(back(C3, 1))), 'a page that does not send a condition can still return');
ok(Number((await c(C3)).returned_qty) === 2, 'a refused condition returns nothing');

ok(!(await fails(withCond("'Used up'"))), 'a checkout can be marked used up');
ok(Number((await hose()).qty) === 4 && Number((await c(C3)).returned_qty) === 3, 'used up lowers the total and leaves Out now');
ok((await msg(withCond("'Used up'", 2))).includes('Only 1 still out.'), 'cannot use up more than is out');
ok(Number((await hose()).qty) === 4, 'a refused use-up changes nothing');

// a sheet opened before the use-up still says 5
const sheetRows = async (change) => (await q(`select id, item, qty from store_items order by sort_order`)).map((r) => (r.id === H ? { ...r, ...change } : { ...r, qty_seen: r.qty }));
await db.exec(save(await sheetRows({ qty: '5.00', qty_seen: 5 })));
ok(Number((await hose()).qty) === 4, 'saving an older sheet does not add the used quantity back');
await db.exec(save(await sheetRows({ qty: 7, qty_seen: 5 })));
ok(Number((await hose()).qty) === 7, 'a quantity typed on the sheet is still saved');
await db.exec(save(await sheetRows({ qty: 6 })));
ok(Number((await hose()).qty) === 6, 'a page that does not send what it saw saves as before');

await db.exec(withCond("'Used up'"));
ok(Number((await hose()).qty) === 5, 'the rest of the checkout can be used up too');

console.log(failed ? `\n${failed} FAILED` : '\nAll passed');
process.exit(failed ? 1 : 0);
