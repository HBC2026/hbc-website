// DB tests for the store-only role (0050), run on PGlite with Supabase stubs.
//   npm i --no-save @electric-sql/pglite && node supabase/tests/store_role.mjs
import { PGlite } from '@electric-sql/pglite';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const dir = join(dirname(fileURLToPath(import.meta.url)), '..', 'migrations');
const db = new PGlite();
let failed = 0;
const ok = (cond, name) => { console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}`); if (!cond) failed++; };
const one = async (sql) => (await db.query(sql)).rows[0];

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

const U1 = '11111111-1111-1111-1111-111111111111';
const U2 = '22222222-2222-2222-2222-222222222222';
const skip = /^00(33|34|36|37)_/; // one-off data changes
for (const f of readdirSync(dir).filter((f) => f.endsWith('.sql') && !skip.test(f)).sort()) {
  if (f.startsWith('0007_')) await db.exec(`insert into auth.users (id, email) values ('${U1}', 'a@x.test')`);
  try { await db.exec(readFileSync(join(dir, f), 'utf8')); } catch (e) { console.log(`FAIL  migration ${f}: ${e.message}`); process.exit(1); }
}
await db.exec(readFileSync(join(dir, '0050_store_only_role.sql'), 'utf8'));
ok(true, '0050 runs twice');

await db.exec(`insert into auth.users (id, email) values ('${U2}', 's@x.test');
  delete from company_members where user_id = '${U2}';
  insert into company_members (user_id, company_id, role) select '${U2}', id, 'store' from companies;`);
await db.exec(`select set_config('request.jwt.claim.sub', '${U2}', false)`);
await db.exec(`select set_config('request.headers', json_build_object('x-company-id', (select id from companies limit 1))::text, false)`);

ok((await one(`select store_is_staff(false) as v`)).v, 'store role can view the store');
ok((await one(`select store_is_staff(true) as v`)).v, 'store role can edit the store');
ok(!(await one(`select pc_is_staff(false) as v`)).v, 'store role cannot read petty cash');
ok(!(await one(`select has_role('administrator','payroll','attendance','quotations','viewer') as v`)).v, 'store role holds no other role');
ok((await one(`select store_add_item('{"item":"Drill"}'::jsonb) as v`)).v, 'store role can add an item');

await db.exec(readFileSync(join(dir, '0051_store_office_status.sql'), 'utf8'));
ok((await one(`select store_add_item('{"item":"Printer","status":"Office"}'::jsonb) as v`)).v, 'an item can be saved with status Office');

console.log(failed ? `${failed} failed` : 'all passed');
process.exit(failed ? 1 : 0);
