'use client';
import { available } from '@/lib/storeCheckout';
import type { Row } from '@/lib/storeSheet';

/** Wide-screen view: one scannable line per item. Choosing a line opens its details. */
export function StoreList({ rows, selectedKey, changed, outs, loansReady, canWrite, showCondition, onSelect, onCheckout }: {
  rows: Row[]; selectedKey: string | null; changed: Set<string>; outs: Map<string, number>; loansReady: boolean; canWrite: boolean; showCondition: boolean;
  onSelect: (key: string) => void; onCheckout: (key: string) => void;
}) {
  return (
    <ul className="store-list">
      {rows.map((r) => {
        const out = (r.id && loansReady && outs.get(r.id)) || 0;
        const free = available(r.savedQty, out);
        const photo = r.photos[0]?.preview;
        return (
          <li key={r.key} className={r.key === selectedKey ? 'sel' : undefined} onClick={() => onSelect(r.key)}>
            {photo ? <img src={photo} alt="" loading="lazy" /> : <span className="store-list-nophoto">No photo</span>}
            <div className="store-list-name">
              <button type="button" aria-pressed={r.key === selectedKey}>{r.item || 'Unnamed item'}</button>
              {r.description && <span>{r.description}</span>}
              {showCondition && <small className={`badge cond-${r.condition.split(' ')[0].toLowerCase()}`}>{r.condition}</small>}
              {changed.has(r.key) && <em>Unsaved</em>}
            </div>
            <span className="store-list-place">{r.location}</span>
            <span className="store-list-pills">
              <span className="store-list-qty"><small>Qty</small><b>{r.id && loansReady ? free : r.qty || 0}</b></span>
              {out > 0 && <span className="badge gold">{out} out</span>}
            </span>
            <span className="store-list-act">
              {canWrite && r.id && loansReady && free > 0 && (
                <button type="button" className="btn sm" onClick={(e) => { e.stopPropagation(); onCheckout(r.key); }}>Check out</button>
              )}
            </span>
          </li>
        );
      })}
    </ul>
  );
}
