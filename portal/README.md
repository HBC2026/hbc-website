# HBC Administration Portal

Internal portal for **Hassan and Bilal Company** and **Micro Data General Contracting Corporation** — Payroll and Quotations, with a company switcher. Next.js (App Router, TypeScript) + Supabase (Auth, Postgres, Storage). Served at `hbcgcc.com/adminconsole` (the public website is served at `hbcgcc.com` from the same project).

## 1. Supabase setup

1. Create a Supabase project.
2. In **SQL Editor**, run these files in order:
   `supabase/migrations/0001_schema.sql` → `0002_helpers_audit_rls.sql` → `0003_payroll_functions.sql` → `0004_quotation_functions.sql` → `0005_storage.sql` → `0006_reporting.sql` → `0007_multi_company.sql` → `0008_petty_cash.sql` → `0010_petty_cash_given_by.sql` → `0009_clients.sql`
3. Optional demo data: run `supabase/seed.sql` (12 fictional employees, Aug–Sep 2026 attendance, 8 quotations). Delete later with
   `truncate employees, quotations, payroll_periods restart identity cascade;`
4. **Authentication → Users → Add user** (email + password). The **first** user becomes *Administrator* of every company; later users have **no access** until an administrator gives them a role for a company in **Settings → Users & roles** (roles are per company, so someone can be Payroll in one company and Viewer or No access in the other).
   (Turn off public sign-ups: Authentication → Providers → Email → disable “Allow new users to sign up”.)
5. Storage: `0005_storage.sql` creates the private bucket `signed-salary-slips` (PDF only, 10 MB). Nothing is public; documents open through 60-second signed URLs.

## 2. Run locally

```bash
cd portal
cp .env.example .env.local     # add NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY
npm install
npm run dev                    # http://localhost:3100/adminconsole
```

Only the public anon key is used. **The service-role key is never used or needed** — all access is enforced by Row Level Security and security-definer functions.

## 3. Deploy (one Vercel project for the website and the portal)

The Vercel project `hbc-website` builds this Next.js app. The static HBC website lives in `public/` (served at `/` via a rewrite in `next.config.mjs`) and the portal at `/adminconsole`.

1. Vercel → project `hbc-website` → Settings → General: **Root Directory = `portal`**, **Framework Preset = Next.js** (clear any custom build/output overrides).
2. Settings → Environment Variables (Production and Preview): `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`.
3. Push to the connected GitHub repo; Vercel auto-deploys. Test a preview deployment before merging to `master`.
4. Supabase → Authentication → URL Configuration: Site URL `https://hbcgcc.com/adminconsole`, and add it to Redirect URLs.

## Companies

Two companies live in one database and are completely separate (employees, attendance, payroll, slips, quotations, settings, audit log). The sidebar switcher appears for users who belong to more than one. The browser sends the chosen company in an `x-company-id` header; the database only honours it for companies the user is a member of (`current_company()`), and row-level security does the rest.

- Company 1: Hassan and Bilal Company (quotation prefix `HBC`). Everything that existed before migration 0007 belongs to it.
- Company 2: Micro Data General Contracting Corporation (prefix `MDGC`). Fill in its address, CR and VAT numbers in **Settings → Company details** while viewing it.
- Logo: copy the image into `portal/public/` (e.g. `md-logo.webp`) and set **Logo file** in Settings to `/md-logo.webp`. Until then the company name is shown instead.
- Upgrading an existing database: run `0007_multi_company.sql` once. Existing users keep their role in Company 1 and existing administrators become administrators of Company 2.
- Database tests (no Supabase needed): `npm i --no-save @electric-sql/pglite && node supabase/tests/run.mjs`

## Business rules (configurable in Settings)

| Rule | Default |
|---|---|
| Hourly rate | basic ÷ 30 ÷ 8 |
| OT amount | OT hours × hourly rate × 1.5 (or a per-employee multiplier, or fixed SAR/hour) |
| Unpaid days | Absent + Unpaid Leave, each deducts basic ÷ 30 |
| Paid days | Present, Annual Leave, Sick Leave, Holiday, Weekly Off |
| Net | basic + allowances + OT + other earnings − absence − other deductions |
| VAT | 15% |

Payroll is calculated in the database (`calculate_payroll`) from attendance — OT is entered once, in attendance.

## Accounting (Profit & Loss, Balance Sheet)

Run `supabase/migrations/0027_accounting.sql` once in the SQL Editor. It creates the chart of accounts, journal and report function, and gives every existing company a standard construction chart. Per company; administrators post, viewers read. Tests: `node supabase/tests/accounting.mjs`.

**Vendors and payments:** run `supabase/migrations/0040_vendors_payments.sql` once in the SQL Editor **before** deploying. It adds the Vendors and Payments pages under Accounting; each vendor payment is a journal entry (cash/bank to the account paid for). Tests: `node supabase/tests/payments.mjs`.

**Invoices, bills and ageing:** run `supabase/migrations/0042_invoices_bills.sql` once in the SQL Editor (after 0041) **before** deploying. Saving an invoice (to a client) or a bill (from a vendor) posts it to the Journal, with optional VAT; money received or paid is recorded against it and **Ageing** shows what is still owed. These entries cannot be edited from the Journal, Register or Payments screens. **Invoices here are internal accounting records, not ZATCA e-invoices** (no QR code, no Fatoora integration), so do not send them to clients as tax invoices. Credit notes and retention are not handled. Tests: `node supabase/tests/invoices.mjs` and `node --experimental-strip-types tests/invoices.test.mjs`.

**Chart of accounts without codes:** run `supabase/migrations/0041_coa_without_codes.sql` once in the SQL Editor **before** deploying. Accounts are grouped by section and sorted by name unless reordered on the Chart of Accounts screen; cash, receivable and payable accounts are marked on the account itself. The old `code` column is kept but unused. Tests: `node supabase/tests/coa.mjs` and `node --experimental-strip-types tests/accounting.test.mjs`.

## Store Inventory

One sheet shared by all companies. A role in any company counts: administrator, payroll and attendance edit; quotations and viewer read.

**Add item** is a phone-friendly form (camera or gallery photo) that saves immediately, without a signature. Changes made in the table still need the signed **Save checked sheet**, which deletes only the rows removed on that screen.

Run `supabase/migrations/0044_store_no_company.sql` once in the SQL Editor when deploying; from then until the new version is live, the old Store page can read but not save. Reload any Store page that was left open. Then run `supabase/migrations/0045_store_description_new_condition.sql` (short description and the "New" condition) and `supabase/migrations/0046_store_second_photo.sql` (two photos per item) **before** deploying. Tests: `node supabase/tests/store_shared.mjs`.

**Check out and return:** run `supabase/migrations/0047_store_checkouts.sql` once in the SQL Editor **before** deploying. Check out on an item records who took how many (and the site, if wanted); Return in the "Out now" list records all or part coming back, and both save at once. An item that is out cannot be deleted or have its quantity set below what is out. Tests: `node supabase/tests/store_checkout.mjs` and `node --experimental-strip-types tests/store-checkout.test.mjs`.

Then run `supabase/migrations/0048_store_return_condition.sql` (after 0047, **before** using this version). A return asks for the condition it came back in. "Used up, not coming back" is for what is consumed on site: it leaves the Out now list and the item's total quantity goes down.

Items are grouped by condition in tabs (All, New, Good, Fair, Needs repair, Broken, Scrap); a search looks through every condition. On screens wider than 800px the Store shows a list; a details pane on the right shows the item chosen from the inventory, Out now or Recent returns, with who has it and Return, and **Edit as sheet** switches to the table for bulk entry. Edits in either are saved together by the signed **Save checked sheet**. Phones show photo cards. Tests: `node --experimental-strip-types tests/store-sheet.test.mjs`.

## Work permit, Iqama and Tamin

Run `supabase/migrations/0039_employee_renewals.sql` once in the SQL Editor **before** deploying. It adds the work permit and Tamin expiry dates and the renewal / fee history shown on each employee's profile. Administrators and payroll record entries, viewers read, attendance sees expiry dates only. Fees are not posted to accounting. Tests: `node supabase/tests/renewals.mjs`.

## Roles

| Role | Can |
|---|---|
| administrator | everything, incl. reopen payroll, settings, roles |
| payroll | employees, calculate/approve payroll, slips, signed uploads |
| attendance | mark attendance |
| quotations | create/revise quotations |
| viewer | read-only |

## Workflow

Attendance → Calculate → Review (validation) → Approve (locks period + attendance, generates slips) → Print slips → Upload signed PDFs → Complete (automatic when every signed slip is uploaded). Reopening requires a reason and is audit-logged; if amounts change on re-approval, affected slips are reset and must be re-signed.

Storage path: `salary-slips/{year}/{month}/{employee_id}/signed-slip.pdf` (stored in `salary_slips.signed_path`).

## Structure

```
supabase/migrations   schema, RLS, payroll & quotation functions, storage, reporting
supabase/seed.sql     demo data
src/lib               supabase client, formatters, roles, types, slip upload helpers
src/components        AppShell (sidebar), ui, Docs (A4 slip / quotation), forms
src/app/adminconsole  login + (app)/ dashboard, employees, attendance, payroll, slips, archive, quotations, audit, settings
public/               static HBC website (index.html, css/, assets/) plus portal logo files
```

Printing: "Print" and "Download PDF" use the browser print dialog with A4 print CSS (choose *Save as PDF* to download).

## Petty cash

**Petty Cash** in the sidebar (administrator / payroll write, viewer read). Give cash to an employee, and they upload receipts against it from a phone; the employee's balance is *cash given − receipts that are not rejected*.

- Employees do not sign in. Open an employee in Petty Cash → **Copy link** and send them `https://hbcgcc.com/pettycash/<token>` (WhatsApp etc.). **New link** revokes the old one.
- The employee page works only through token-checked database functions (`pc_statement`, `pc_add_receipt`, with `0028_petty_receipt_revisions.sql`) and an insert-only upload folder in the private bucket `petty-cash-receipts`; it can never see another employee.
- **Reject** a receipt (a reason is required) and it stops counting; the employee sees the reason and uploads it again. Approved receipts can't be removed by the employee.
- **Duplicates** (`0043_petty_silent_duplicates.sql`): the employee is never told. A receipt with the same file, or the same amount and date, as another live receipt is accepted and shown to the office as *Possible duplicate*; it counts as spent until rejected. The rejection reason is visible to the employee.
- Run `0008_petty_cash.sql` then `0010_petty_cash_given_by.sql` once. Each cash entry records who gave the money. Existing databases need nothing else.

## JSA Management (AI-assisted Job Safety Analysis)

Administrator-only module (sidebar → **JSA Management**): dashboard, JSA workspace (details, activities & hazards, AI generator, editor, export, finalize & history), Safety Knowledge Base, JSA Templates, JSA Settings. Everything is scoped to the current company like the rest of the portal.

**Setup**
1. Run `supabase/migrations/0017_jsa.sql` once (tables `jsas`, `jsa_activities`, `jsa_hazards`, `jsa_controls`, `jsa_revisions`, `jsa_templates`, `safety_knowledge_base`, `safety_kb_revisions`, `safety_rules`, `jsa_settings`, plus the `jsa_*` functions). Existing data is untouched.
2. AI generation needs a **server-side** key. In Vercel → Settings → Environment Variables (and `.env.local` locally) set `JSA_AI_API_KEY`; optional `JSA_AI_PROVIDER` (`anthropic` default, or `openai` for any OpenAI-compatible endpoint), `JSA_AI_MODEL`, `JSA_AI_BASE_URL`. The key is only read by the `/api/jsa/*` route handlers; the browser never sees it, and the routes act with the caller's own Supabase session (no service-role key). Without a key everything except AI generation still works.
3. Logo on exports: Settings → Company details → **Logo file** (e.g. `/md-logo.webp` after copying the image into `portal/public/`).
4. Optional: JSA Templates → **Load starter templates** (10 activity/hazard skeletons; they contain no pre-approved controls).

**How it behaves**
- Two statuses only: **Draft** (editable, autosaved, exports watermarked DRAFT) and **Finalized** (read-only, snapshot stored in `jsa_revisions`, immutable by trigger). *New revision* returns the JSA to Draft; earlier finalized versions are kept.
- AI output is requested as structured JSON, validated, cleaned and de-duplicated before it touches a JSA. Controls you write or edit are never replaced without confirmation. Only knowledge-base entries you confirm are used as approved references.
- Uploaded Word/PDF files are read on the server (`.docx`, text PDFs, ≤ 4 MB) and treated as untrusted text that you review before saving.
- Word (`.docx`) and PDF are built in the browser; **Print preview** uses the browser print dialog (A4, landscape/portrait per template).

**Tests** (no Supabase needed): `npm run test:jsa` (parser, merge rules, validation, AI provider layer, Word/PDF import) and `npm i --no-save @electric-sql/pglite && node supabase/tests/jsa.mjs` (migration, RLS, finalization/immutability).

Run `supabase/migrations/0049_delete_quotation.sql` once in the SQL Editor **before** deploying. A quotation page then has **Delete quotation** (administrator and quotations roles): it permanently removes the quotation with all its revisions and keeps an entry in the audit log. The Quotations table on All Companies shows only while some company has an open quotation (draft, submitted or revised).
