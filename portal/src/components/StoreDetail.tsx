'use client';
import { useRef } from 'react';
import { DatePicker, Field, Select, SuggestInput } from '@/components/ui';
import { fmtDate } from '@/lib/format';
import { stillOut, type Checkout } from '@/lib/storeCheckout';
import { actualLife, CONDITIONS, STATUSES, type Row } from '@/lib/storeSheet';
import { MAX_PHOTOS } from '@/lib/storePhoto';

/** Everything about one item. Changes stay unsaved until the signed Save, like the table's. */
export function StoreDetail({ row, canWrite, locations, out, holders, canCheckout, onReturn, onCheckout, onEdit, onPickImages, onRemoveImage, onViewImage, onDelete, onClose }: {
  row: Row; canWrite: boolean; locations: string[]; out: number;
  holders: Checkout[]; canCheckout: boolean; onReturn: (c: Checkout) => void; onCheckout: () => void;
  onEdit: (patch: Partial<Row>) => void; onPickImages: (files: FileList | null) => void; onRemoveImage: (n: number) => void; onViewImage: (n: number) => void;
  onDelete: () => void; onClose: () => void;
}) {
  const files = useRef<HTMLInputElement>(null);
  const text = (key: 'item' | 'description' | 'warranty', placeholder: string, max?: number) =>
    <input className="input" value={row[key]} maxLength={max} disabled={!canWrite} placeholder={placeholder} onChange={(e) => onEdit({ [key]: e.target.value })} />;
  const date = (key: 'purchase_date' | 'decommission_date') =>
    canWrite ? <DatePicker value={row[key]} onChange={(v) => onEdit({ [key]: v })} /> : <div className="store-detail-value">{fmtDate(row[key])}</div>;

  return (
    <aside className="store-detail" aria-label={`Details of ${row.item || 'item'}`}>
      <div className="store-detail-head">
        <h3>{row.item || 'Unnamed item'}</h3>
        <button type="button" className="modal-x" onClick={onClose} aria-label="Close details">×</button>
      </div>

      {holders.length > 0 && (
        <ul className="store-holders" aria-label="Who has it">
          {holders.map((c) => (
            <li key={c.id}>
              <div><b>{c.taken_by}</b><span>{stillOut(c)} out · since {fmtDate(c.date_out)}{c.site && ` · ${c.site}`}</span></div>
              {canWrite && <button type="button" className="btn sm" onClick={() => onReturn(c)}>Return</button>}
            </li>
          ))}
        </ul>
      )}
      {canCheckout && <button type="button" className="btn primary store-detail-checkout" onClick={onCheckout}>Check out</button>}

      <div className="store-detail-photos">
        {row.photos.length === 0 && <span className="store-list-nophoto">No photo</span>}
        {row.photos.map((p, n) => (
          <span key={p.path ?? p.preview}>
            {p.preview && <button type="button" className="store-view" onClick={() => onViewImage(n)} aria-label={`View photo ${n + 1}`}><img src={p.preview} alt={`Photo ${n + 1}`} /></button>}
            {canWrite && <button type="button" className="store-shot-x" onClick={() => onRemoveImage(n)} aria-label={`Remove photo ${n + 1}`} title="Remove photo">×</button>}
          </span>
        ))}
      </div>
      {canWrite && row.photos.length < MAX_PHOTOS && (
        <>
          <input ref={files} type="file" accept="image/*" multiple hidden onChange={(e) => { onPickImages(e.target.files); e.target.value = ''; }} />
          <button type="button" className="btn sm" onClick={() => files.current?.click()}>＋ Image</button>
        </>
      )}

      <div className="store-detail-grid">
        <Field label="Item name" className="full">{text('item', 'Item')}</Field>
        <Field label="Description" className="full">{text('description', 'Short description', 200)}</Field>
        <Field label={out ? `Quantity (${out} out)` : 'Quantity'}>
          <input className="input" inputMode="decimal" value={row.qty} disabled={!canWrite} onChange={(e) => onEdit({ qty: e.target.value })} />
        </Field>
        <Field label="Location">{canWrite
          ? <SuggestInput value={row.location} onChange={(v) => onEdit({ location: v })} options={locations} />
          : <div className="store-detail-value">{row.location || '—'}</div>}</Field>
        <Field label="Condition"><Select value={row.condition} disabled={!canWrite} onChange={(e) => onEdit({ condition: e.target.value })}>{CONDITIONS.map((c) => <option key={c}>{c}</option>)}</Select></Field>
        <Field label="Status"><Select value={row.status} disabled={!canWrite} onChange={(e) => onEdit({ status: e.target.value })}>{STATUSES.map((c) => <option key={c}>{c}</option>)}</Select></Field>
        <Field label="Date of purchase">{date('purchase_date')}</Field>
        <Field label="Warranty">{text('warranty', 'e.g. 2 years / none')}</Field>
        <Field label="Useful life (years)">
          <input className="input" inputMode="decimal" value={row.useful_life} disabled={!canWrite} placeholder="yrs" onChange={(e) => onEdit({ useful_life: e.target.value })} />
        </Field>
        <Field label="Date out of commission">{date('decommission_date')}</Field>
        <Field label="Total actual life" className="full"><div className="store-detail-value">{actualLife(row.purchase_date, row.decommission_date)}</div></Field>
      </div>

      {canWrite && <button type="button" className="btn sm store-detail-delete" onClick={onDelete}>Delete item</button>}
    </aside>
  );
}
