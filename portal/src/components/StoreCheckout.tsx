'use client';
import { useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { useApp } from '@/components/Providers';
import { Field, Modal, Select } from '@/components/ui';
import { fmtDate, today } from '@/lib/format';
import { stillOut, USED_UP, type Checkout } from '@/lib/storeCheckout';
import { supabase } from '@/lib/supabase';

/** `onDone(true)` after a save; `onDone(false)` after a refusal, so stale counts are refreshed while the form stays open. */
type Done = (saved: boolean) => void;

/** One database call at a time: a double tap or a held Enter key cannot record the same thing twice. */
function useSubmit(onDone: Done) {
  const { toast } = useApp();
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  async function submit(call: () => PromiseLike<{ error: { message: string } | null }>, message: string) {
    if (running.current) return;
    running.current = true; setBusy(true);
    let failed: string | null;
    try { failed = (await call()).error?.message ?? null; } catch (e) { failed = e instanceof Error ? e.message : String(e); }
    running.current = false; setBusy(false);
    toast(failed ?? message, !!failed);
    onDone(!failed);
  }
  return { busy, submit };
}

function FormModal({ title, action, busy, onSubmit, onClose, children }: {
  title: string; action: string; busy: boolean; onSubmit: () => void; onClose: () => void; children: ReactNode;
}) {
  const enter = (e: KeyboardEvent) => { if (e.key === 'Enter' && e.target instanceof HTMLInputElement) { e.preventDefault(); onSubmit(); } };
  return (
    <Modal title={title} onClose={busy ? () => {} : onClose} footer={
      <><button className="btn" disabled={busy} onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy} onClick={onSubmit}>{busy ? 'Saving…' : action}</button></>
    }>
      <div className="store-co" onKeyDown={enter}>{children}</div>
    </Modal>
  );
}

const badQty = (v: string) => v.trim() === '' || !(Number(v) > 0);

export function CheckoutModal({ itemId, itemName, available, onDone, onClose }: {
  itemId: string; itemName: string; available: number; onDone: Done; onClose: () => void;
}) {
  const { toast } = useApp();
  const [who, setWho] = useState(''), [qty, setQty] = useState('1'), [site, setSite] = useState('');
  const { busy, submit } = useSubmit(onDone);
  function go() {
    if (!who.trim()) return toast('Enter the name of the person taking it', true);
    if (badQty(qty)) return toast('Quantity must be more than 0', true);
    submit(() => supabase().rpc('store_checkout', { p_item: itemId, p_taken_by: who.trim(), p_qty: Number(qty), p_site: site.trim(), p_date: today() }),
      `Checked out to ${who.trim()}`);
  }
  return (
    <FormModal title={`Check out · ${itemName}`} action="Check out" busy={busy} onSubmit={go} onClose={onClose}>
      <Field label="Taken by"><input className="input" value={who} onChange={(e) => setWho(e.target.value)} autoFocus /></Field>
      <Field label={`Quantity (${available} available)`}><input className="input" inputMode="decimal" value={qty} onChange={(e) => setQty(e.target.value)} /></Field>
      <Field label="Site (optional)"><input className="input" value={site} onChange={(e) => setSite(e.target.value)} /></Field>
    </FormModal>
  );
}

export function ReturnModal({ checkout, conditions, onDone, onClose }: { checkout: Checkout; conditions: string[]; onDone: Done; onClose: () => void }) {
  const { toast } = useApp();
  const out = stillOut(checkout);
  const [qty, setQty] = useState(String(out)), [note, setNote] = useState(''), [condition, setCondition] = useState('');
  const used = condition === USED_UP;
  const { busy, submit } = useSubmit(onDone);
  function go() {
    if (badQty(qty)) return toast('Quantity must be more than 0', true);
    if (!condition) return toast('Choose the condition', true);
    submit(() => supabase().rpc('store_return', { p_checkout: checkout.id, p_qty: Number(qty), p_note: note.trim(), p_date: today(), p_condition: condition }),
      used ? `Marked as used up by ${checkout.taken_by}` : `Returned by ${checkout.taken_by}`);
  }
  return (
    <FormModal title={`Return · ${checkout.item_name}`} action={used ? 'Mark used up' : 'Return'} busy={busy} onSubmit={go} onClose={onClose}>
      <p className="muted">{checkout.taken_by} has {out}, taken {fmtDate(checkout.date_out)}.</p>
      <Field label="Quantity"><input className="input" inputMode="decimal" value={qty} onChange={(e) => setQty(e.target.value)} /></Field>
      <Field label="Condition">
        <Select value={condition} onChange={(e) => setCondition(e.target.value)} aria-label="Condition">
          <option value="" disabled>Choose…</option>
          {conditions.map((c) => <option key={c}>{c}</option>)}
          <option value={USED_UP}>Used up, not coming back</option>
        </Select>
      </Field>
      {used && <p className="muted">The total quantity of this item goes down by the amount above.</p>}
      <Field label="Note (optional)"><input className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder={used ? 'e.g. fitted at Site A' : 'e.g. handle cracked'} /></Field>
    </FormModal>
  );
}

/** Rows of a history table open the item in the details pane, when the page has one. */
interface Picking { selectedId?: string | null; onSelect?: (itemId: string) => void }
function pickRow(c: Checkout, { selectedId, onSelect }: Picking) {
  if (!onSelect || !c.item_id) return {};
  const id = c.item_id;
  return { className: `click${id === selectedId ? ' sel' : ''}`, onClick: () => onSelect(id) };
}
const itemCell = (c: Checkout, names: Map<string, string>, { onSelect }: Picking) =>
  onSelect && c.item_id ? <button type="button" className="store-link">{nameOf(c, names)}</button> : nameOf(c, names);

/** A history panel that starts closed; the browser's own <details> handles the keyboard and screen readers. */
export function Fold({ title, children }: { title: string; children: ReactNode }) {
  return (
    <details className="panel flush store-log store-fold">
      <summary className="panel-head"><h3 style={{ margin: 0 }}>{title}</h3></summary>
      <div className="table-wrap">{children}</div>
    </details>
  );
}

/** `names` is item id -> name on the sheet; a deleted item falls back to the name kept on the checkout. */
const nameOf = (c: Checkout, names: Map<string, string>) => (c.item_id && names.get(c.item_id)) || c.item_name;

function Panel({ title, heads, children, className = '' }: { title: string; heads: ReactNode; children: ReactNode; className?: string }) {
  return (
    <div className={`panel flush store-log ${className}`}>
      <div className="panel-head"><h3 style={{ margin: 0 }}>{title}</h3></div>
      <div className="table-wrap">
        <table className="table"><thead><tr>{heads}</tr></thead><tbody>{children}</tbody></table>
      </div>
    </div>
  );
}

export function OutNow({ list, names, canWrite, onReturn, ...pick }: {
  list: Checkout[]; names: Map<string, string>; canWrite: boolean; onReturn: (c: Checkout) => void;
} & Picking) {
  const open = list.filter((c) => stillOut(c) > 0);
  if (!open.length) return null;
  return (
    <Panel title={`Out now (${open.length})`} className="store-open" heads={<><th>Item</th><th>Taken by</th><th className="r">Qty</th><th>Site</th><th>Since</th><th /></>}>
      {open.map((c) => (
        <tr key={c.id} {...pickRow(c, pick)}>
          <td data-label="Item">{itemCell(c, names, pick)}</td>
          <td data-label="Taken by">{c.taken_by}</td>
          <td data-label="Qty" className="r">{stillOut(c)}</td>
          <td data-label="Site">{c.site || '—'}</td>
          <td data-label="Since">{fmtDate(c.date_out)}</td>
          <td data-label="" className="r">{canWrite && <button className="btn sm" onClick={(e) => { e.stopPropagation(); onReturn(c); }}>Return</button>}</td>
        </tr>
      ))}
    </Panel>
  );
}

export function ReturnHistory({ list, names, ...pick }: { list: Checkout[]; names: Map<string, string> } & Picking) {
  const recent = list.flatMap((c) => c.store_returns.map((r) => ({ c, r })))
    .sort((a, b) => b.r.created_at.localeCompare(a.r.created_at)).slice(0, 20);
  if (!recent.length) return null;
  return (
    <Fold title="Recent returns">
      <table className="table"><thead><tr><th>Item</th><th>Taken by</th><th className="r">Qty</th><th>Taken</th><th>Returned</th><th>Returned condition</th><th>Note</th></tr></thead><tbody>
      {recent.map(({ c, r }) => (
        <tr key={r.id} {...pickRow(c, pick)}>
          <td data-label="Item">{itemCell(c, names, pick)}</td>
          <td data-label="Taken by">{c.taken_by}</td>
          <td data-label="Qty" className="r">{Number(r.qty)}</td>
          <td data-label="Taken">{fmtDate(c.date_out)}</td>
          <td data-label="Returned">{fmtDate(r.returned_on)}</td>
          <td data-label="Returned condition">{r.condition || '—'}</td>
          <td data-label="Note">{r.note || '—'}</td>
        </tr>
      ))}
      </tbody></table>
    </Fold>
  );
}
