'use client';
import '@/app/store.css';
import '@/app/store-theme.css';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '@/components/Providers';
import { SignaturePad } from '@/components/SignaturePad';
import { StoreAddModal, type AddedStoreItem } from '@/components/StoreAddModal';
import { StoreDetail } from '@/components/StoreDetail';
import { StoreList } from '@/components/StoreList';
import { CheckoutModal, Fold, OutNow, ReturnHistory, ReturnModal } from '@/components/StoreCheckout';
import { DatePicker, ErrorBox, Field, Loading, Modal, PageHead, Select, SuggestInput, Tabs } from '@/components/ui';
import { fmtDate, today } from '@/lib/format';
import { useQuery } from '@/lib/hooks';
import { can } from '@/lib/roles';
import { available, outByItem, stillOut, type Checkout } from '@/lib/storeCheckout';
import { actualLife, CONDITIONS, firstProblem, inTab, isChanged, STATUSES, type Photo, type Row } from '@/lib/storeSheet';
import { MAX_PHOTOS, STORE_BUCKET as BUCKET, uploadStorePhoto } from '@/lib/storePhoto';
import { fetchAll, getCompanyId, supabase, unwrap } from '@/lib/supabase';

const LOCATIONS = ['Store Room', 'Site Container', 'Vehicle'];

interface DbRow { id: string; item: string; description: string; purchase_date: string | null; useful_life_years: number | null; decommission_date: string | null; warranty: string; location: string; qty: number; condition: string; status: string; attachment: string | null; attachment2: string | null }
interface Check { id: string; checker_name: string; check_date: string; signature: string; row_count: number; created_at: string }

const HEADS: [string, boolean][] = [
  ['Item', false], ['Description', false], ['Date of purchase', false], ['Warranty', false], ['Useful life (yrs)', true], ['Date out of commission', false], ['Total actual life', false],
  ['Location', false], ['Qty', true], ['Out', false], ['Condition', false], ['Status', false], ['', false], ['', false],
];
const DEFAULT_WIDTHS = [9, 11, 8, 6, 5, 7.5, 6, 8, 4, 7, 6.5, 7, 11, 4];   // % of the table, always totals 100
const MIN_W = 2.5;
const WIDTH_KEY = 'hbc-store-col-widths-v5';

export default function StorePage() {
  const { roles, toast, confirmDialog } = useApp();
  // the store belongs to no company: a role in any company counts (see 0044)
  const canWrite = roles.some((r) => can(r, 'store:write'));
  const sb = supabase();

  const { data, error, loading, reload } = useQuery(async () => {
    const items = await fetchAll<DbRow>((a, b) => sb.from('store_items').select('*').order('sort_order').order('updated_at').range(a, b));
    const checks = unwrap(await sb.from('store_checks').select('id, checker_name, check_date, signature, row_count, created_at')
      .order('created_at', { ascending: false }).limit(10)) as Check[];
    const pathsOf = (i: DbRow) => [i.attachment, i.attachment2].filter((p): p is string => !!p);
    const paths = items.flatMap(pathsOf);
    const urls = new Map<string, string>();
    if (paths.length) {
      const { data: signed } = await sb.storage.from(BUCKET).createSignedUrls(paths, 3600);
      signed?.forEach((s) => { if (s.path && s.signedUrl) urls.set(s.path, s.signedUrl); });
    }
    const rows: Row[] = items.map((i) => ({
      key: i.id, id: i.id, item: i.item, description: i.description ?? '', purchase_date: i.purchase_date ?? '', useful_life: i.useful_life_years == null ? '' : String(i.useful_life_years), decommission_date: i.decommission_date ?? '', warranty: i.warranty ?? '', location: i.location, qty: String(i.qty), condition: i.condition, status: i.status, savedQty: Number(i.qty),
      photos: pathsOf(i).map((path) => ({ path, preview: urls.get(path) })),
    }));
    return { rows, checks };
  }, []);

  // loaded apart from the sheet, so a check out or return never reloads it and unsaved edits stay
  const loadCheckouts = () => fetchAll<Checkout>((a, b) => sb.from('store_checkouts').select('*, store_returns(*)')
    .order('created_at', { ascending: false }).order('id').range(a, b));
  const loans = useQuery(loadCheckouts, []);
  const checkouts = loans.data ?? [];
  const outs = outByItem(checkouts);
  const [takingKey, setTakingKey] = useState<string | null>(null);
  const [returning, setReturning] = useState<Checkout | null>(null);
  const removedRows = useRef(new Map<string, Row>());   // to put a row back if it turns out to be out

  // screens wider than 800px get the list and panel (or the table); phones keep the cards, which are the table restyled
  const [wide, setWide] = useState(false);
  useEffect(() => {
    const m = window.matchMedia('(min-width: 801px)');
    const sync = () => setWide(m.matches);
    sync(); m.addEventListener('change', sync);
    return () => m.removeEventListener('change', sync);
  }, []);
  const [view, setView] = useState<'list' | 'sheet'>('list');
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const asList = wide && view === 'list';
  const baseline = useRef(new Map<string, Row>());   // each row as last saved, to mark what is unsaved

  const [rows, setRows] = useState<Row[]>([]);
  const [dirty, setDirty] = useState(false);
  const [signing, setSigning] = useState(false);
  const [adding, setAdding] = useState(false);
  const [removed, setRemoved] = useState<string[]>([]);   // saved rows deleted on screen; only these are deleted on Save
  const [q, setQ] = useState('');
  const search = useRef<HTMLInputElement>(null);
  const [tab, setTab] = useState('All');
  const [found, setFound] = useState<{ key: string } | null>(null);   // a new object each tap, so tapping again flashes again
  const [expanded, setExpanded] = useState<string[]>([]);   // phone cards showing all their details
  const tableRef = useRef<HTMLTableElement>(null);
  const [widths, setWidths] = useState<number[]>(DEFAULT_WIDTHS);
  useEffect(() => {
    try {
      const w = JSON.parse(localStorage.getItem(WIDTH_KEY) ?? 'null');
      if (Array.isArray(w) && w.length === DEFAULT_WIDTHS.length && w.every((x) => typeof x === 'number' && x > 0)) setWidths(w);
    } catch { /* storage unavailable */ }
  }, []);
  const saveWidths = (w: number[]) => { try { localStorage.setItem(WIDTH_KEY, JSON.stringify(w)); } catch { /* ignore */ } };
  function resetWidths() { setWidths(DEFAULT_WIDTHS); try { localStorage.removeItem(WIDTH_KEY); } catch { /* ignore */ } }
  /** Dragging a column edge moves width between that column and its right neighbour, so the table never gets wider than the screen. */
  function startResize(e: React.PointerEvent, i: number) {
    e.preventDefault();
    const tw = tableRef.current?.offsetWidth ?? 1;
    const x0 = e.clientX, start = widths;
    let latest = start;
    const move = (ev: PointerEvent) => {
      const d = ((ev.clientX - x0) / tw) * 100;
      const pair = start[i] + start[i + 1];
      const a = Math.min(pair - MIN_W, Math.max(MIN_W, start[i] + d));
      latest = start.map((w, k) => (k === i ? a : k === i + 1 ? pair - a : w));
      setWidths(latest);
    };
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); saveWidths(latest); };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
  }
  const fileInputs = useRef<Record<string, HTMLInputElement | null>>({});
  useEffect(() => {
    if (!found) return;
    const el = tableRef.current?.querySelector(`tr[data-key="${CSS.escape(found.key)}"]`);
    if (!el) return;
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    el.scrollIntoView({ behavior: still ? 'auto' : 'smooth', block: 'center' });
    el.classList.add('store-flash');
    const done = setTimeout(() => el.classList.remove('store-flash'), 2600);
    return () => { clearTimeout(done); el.classList.remove('store-flash'); };
  }, [found]);

  // this page uses the whole width of the screen (the shared layout normally adds side margins)
  useEffect(() => { document.body.classList.add('store-wide'); return () => document.body.classList.remove('store-wide'); }, []);
  useEffect(() => { if (data) { baseline.current = new Map(data.rows.map((r) => [r.key, r])); setRows(data.rows); setRemoved([]); removedRows.current.clear(); setDirty(false); } }, [data]);
  useEffect(() => {
    if (!dirty) return;
    const h = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener('beforeunload', h);
    return () => window.removeEventListener('beforeunload', h);
  }, [dirty]);

  const locations = useMemo(() => Array.from(new Set([...LOCATIONS, ...rows.map((r) => r.location.trim()).filter(Boolean)])).sort(), [rows]);
  const edit = (key: string, patch: Partial<Row>) => { setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r))); setDirty(true); };

  function pickImages(r: Row, list: FileList | null) {
    const files = Array.from(list ?? []);
    if (!files.length) return;
    if (files.some((f) => !f.type.startsWith('image/'))) return toast('Choose an image file', true);
    const room = MAX_PHOTOS - r.photos.length;
    if (files.length > room) toast(`An item can have ${MAX_PHOTOS} photos`, true);
    edit(r.key, { photos: [...r.photos, ...files.slice(0, room).map((file) => ({ path: null, file, preview: URL.createObjectURL(file) }))] });
  }
  const [viewing, setViewing] = useState<{ src: string; title: string } | null>(null);   // the photo shown large
  function viewImage(r: Row, n: number) {
    const src = r.photos[n]?.preview;
    if (src) setViewing({ src, title: r.item || 'Unnamed item' });
  }
  async function removeImage(r: Row, n: number) {
    const old = r.photos[n];
    if (!(await confirmDialog({ title: 'Remove photo?', message: `The photo is removed from “${r.item || 'this item'}” when you Save.`, confirmLabel: 'Remove', danger: true }))) return;
    if (old.file && old.preview) URL.revokeObjectURL(old.preview);
    edit(r.key, { photos: r.photos.filter((_, k) => k !== n) });
  }

  async function removeRow(r: Row) {
    const out = r.id ? outs.get(r.id) : undefined;
    if (out) return toast(`“${r.item}” cannot be deleted: ${out} still out.`, true);
    if (r.item.trim() && !(await confirmDialog({ title: 'Delete row?', message: `“${r.item}” is removed from the sheet when you Save.`, confirmLabel: 'Delete', danger: true }))) return;
    setRows((rs) => rs.filter((x) => x.key !== r.key)); setDirty(true);
    setSelectedKey((k) => (k === r.key ? null : k));
    if (r.id) { removedRows.current.set(r.id, r); setRemoved((ids) => [...ids, r.id!]); }
  }

  /** Already saved by the form, so it joins the sheet without marking it unsaved. */
  const added = ({ id, ...v }: AddedStoreItem) => {
    const row: Row = { ...v, key: id, id, decommission_date: '', savedQty: Number(v.qty) };
    baseline.current.set(id, row);
    setRows((rs) => [...rs, row]);
  };

  function startSave() {
    if (rows.length === 0 && removed.length === 0) return toast('Add an item before saving', true);
    const problem = firstProblem(rows, outs);
    if (problem) { setSelectedKey(problem.key); return toast(problem.message, true); }
    setSigning(true);
  }

  async function save(checker: string, date: string, signature: string) {
    const co = getCompanyId();
    if (!co) throw new Error('No company selected');
    const payload = [];
    for (const r of rows) {
      const paths: (string | null)[] = [];
      for (const p of r.photos) paths.push(p.file ? await uploadStorePhoto(sb, co, p.file) : p.path);
      payload.push({ id: r.id ?? null, item: r.item.trim(), description: r.description.trim(), purchase_date: r.purchase_date || null, useful_life_years: r.useful_life.trim() === '' ? null : Number(r.useful_life), decommission_date: r.decommission_date || null, warranty: r.warranty.trim(), location: r.location.trim(), qty: Number(r.qty), condition: r.condition, status: r.status, attachment: paths[0] ?? null, attachment2: paths[1] ?? null, qty_seen: r.id ? r.savedQty : null });
    }
    const res = await sb.rpc('store_save_all', { p_rows: payload, p_removed: removed, p_checker: checker, p_date: date, p_signature: signature });
    if (res.error) {
      await restoreOut();
      throw new Error(res.error.message);
    }
    const unused = (res.data as string[]) ?? [];
    if (unused.length) await sb.storage.from(BUCKET).remove(unused);
    toast(`Saved · checked by ${checker}`);
    setSigning(false); setDirty(false); reload(); loans.reload();
  }

  /** "Used up" lowers an item's quantity: show it without reloading the sheet, so unsaved edits stay. */
  async function refreshQty(id: string | null) {
    if (!id) return;
    const { data: now } = await sb.from('store_items').select('qty').eq('id', id).maybeSingle();
    if (!now) return;
    setRows((rs) => rs.map((r) => (r.id !== id ? r
      : { ...r, qty: Number(r.qty) === r.savedQty ? String(now.qty) : r.qty, savedQty: Number(now.qty) })));
  }

  /** A refused save may be because someone has since taken an item this screen removed: bring that row back. */
  async function restoreOut() {
    loans.reload();
    const latest = await loadCheckouts().catch(() => null);
    if (!latest) return;
    const out = outByItem(latest);
    const back = removed.filter((id) => out.has(id) && removedRows.current.has(id));
    if (!back.length) return;
    setRows((rs) => [...rs, ...back.map((id) => removedRows.current.get(id)!)]);
    setRemoved((ids) => ids.filter((id) => !back.includes(id)));
  }

  const shown = inTab(rows, q, tab);
  const searching = !!q.trim();
  const selected = rows.find((r) => r.key === selectedKey);
  /** Phones (and the table) have no details pane: jump to the item in the list below instead. */
  const findItem = (id: string) => {
    if (!rows.some((r) => r.key === id)) return toast('That item is not on this screen yet. Refresh the page.', true);
    setQ(''); setTab('All'); setFound({ key: id });
  };
  /** From Out now or Recent returns, which know the item's id. */
  const showItem = (id: string) => {
    if (rows.some((r) => r.key === id)) setSelectedKey(id);
    else toast('That item is not on this screen yet. Refresh the page.', true);
  };
  const changed = new Set(rows.filter((r) => isChanged(r, baseline.current.get(r.key))).map((r) => r.key));
  const empty = rows.length ? (searching ? 'No rows match.' : `No items in “${tab}”.`) : canWrite ? 'The store is empty. Use “Add item” to start.' : 'The store is empty.';

  const names = new Map(rows.flatMap((r) => (r.id ? [[r.id, r.item] as const] : [])));
  const taking = rows.find((r) => r.key === takingKey);

  return (
    <>
      <PageHead eyebrow="Store" title="Store Inventory" sub="One store for all companies. Add item, check out and return save at once; table edits need a signed Save">
        {canWrite && <button className="btn primary store-add-btn" onClick={() => setAdding(true)}>＋ Add item</button>}
        {canWrite && <button className="btn" disabled={!dirty && rows.length === 0} onClick={startSave}>Save checked sheet</button>}
      </PageHead>
      {error && <ErrorBox error={error} />}
      {loans.error && <ErrorBox error={`Check out is unavailable: ${loans.error}`} />}
      {/* wide list view: everything on the left, one details pane on the right that every list feeds */}
      <div className={asList ? 'store-columns' : undefined}>
      <div className="store-main">
      <OutNow list={checkouts} names={names} canWrite={canWrite} onReturn={setReturning} selectedId={asList ? selectedKey : null} onSelect={asList ? showItem : findItem} />

      {/* above the inventory, closed: reachable without scrolling past every item */}
      <ReturnHistory list={checkouts} names={names} selectedId={asList ? selectedKey : null} onSelect={asList ? showItem : findItem} />

      {data && data.checks.length > 0 && (
        <Fold title="Recent checks">
            <table className="table">
              <thead><tr><th>Date</th><th>Checked by</th><th className="r">Items</th><th>Signature</th><th>Saved</th></tr></thead>
              <tbody>
                {data.checks.map((c) => (
                  <tr key={c.id}>
                    <td>{fmtDate(c.check_date)}</td><td>{c.checker_name}</td><td className="r">{c.row_count}</td>
                    <td><img className="store-sig-img" src={c.signature} alt={`Signature of ${c.checker_name}`} /></td>
                    <td className="muted">{fmtDate(c.created_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
        </Fold>
      )}

      <div className={`panel flush${asList ? ' store-listing' : ''}`}>
        <div className="panel-head">
          <div className="toolbar">
            <div className="store-search">
              <input ref={search} className="input" placeholder="Search…" aria-label="Search items" value={q} onChange={(e) => setQ(e.target.value)} />
              {q && <button type="button" aria-label="Clear search" title="Clear search" onClick={() => { setQ(''); search.current?.focus(); }}>×</button>}
            </div>
          </div>
          <div className="store-bar">
            {dirty && <span className="store-dirty">Unsaved changes</span>}
            {wide && canWrite && <button className="btn sm" onClick={() => setView(asList ? 'sheet' : 'list')}>{asList ? 'Edit as sheet' : 'Back to list'}</button>}
            {!asList && <button className="btn sm" onClick={resetWidths}>Reset columns</button>}
            <span className="muted">{rows.length} items</span>
          </div>
        </div>
        <div className={`store-tabs${searching ? ' searching' : ''}`}>
          <Tabs tabs={['All', ...CONDITIONS].map((c) => [c, `${c} (${c === 'All' ? rows.length : rows.filter((r) => r.condition === c).length})`])}
            value={tab} onChange={(c) => { setTab(c); setQ(''); }} />
          {searching && <span className="muted">Searching all conditions · {shown.length} found</span>}
        </div>
        {loading && !data ? <Loading /> : asList ? (
          shown.length === 0 ? <div className="empty">{empty}</div> : (
            <StoreList rows={shown} selectedKey={selectedKey} changed={changed} outs={outs} loansReady={!loans.error && !!loans.data} canWrite={canWrite} showCondition={searching || tab === 'All'}
              onSelect={setSelectedKey} onCheckout={setTakingKey} />
          )
        ) : (
          <div className="table-wrap">
            <table className="table store-sheet" ref={tableRef}>
              <colgroup>{widths.map((w, i) => <col key={i} style={{ width: `${w}%` }} />)}</colgroup>
              <thead><tr>
                {HEADS.map(([label, right], i) => (
                  <th key={i} className={right ? 'r' : ''}>
                    {label}
                    {i < HEADS.length - 1 && <span className="col-grip" onPointerDown={(e) => startResize(e, i)} onDoubleClick={resetWidths} title="Drag to resize · double-click to reset" />}
                  </th>
                ))}
              </tr></thead>
              <tbody>
                {shown.length === 0 && <tr><td colSpan={14} className="empty">{empty}</td></tr>}
                {shown.map((r) => (
                  <tr key={r.key} data-key={r.key} className={expanded.includes(r.key) ? 'm-open' : undefined}>
                    <td className="m-item m-extra" data-label="Item name"><input className="input" value={r.item} disabled={!canWrite} onChange={(e) => edit(r.key, { item: e.target.value })} placeholder="Item" /></td>
                    <td className="m-desc m-extra" data-label="Description"><input className="input" value={r.description} title={r.description} maxLength={200} disabled={!canWrite} onChange={(e) => edit(r.key, { description: e.target.value })} placeholder="Short description" /></td>
                    <td className="m-extra" data-label="Date of purchase">{canWrite ? <DatePicker value={r.purchase_date} onChange={(v) => edit(r.key, { purchase_date: v })} /> : fmtDate(r.purchase_date)}</td>
                    <td className="m-extra" data-label="Warranty"><input className="input" value={r.warranty} disabled={!canWrite} onChange={(e) => edit(r.key, { warranty: e.target.value })} placeholder="e.g. 2 years / none" /></td>
                    <td className="r m-extra" data-label="Useful life (yrs)"><input className="input qty-in" inputMode="decimal" value={r.useful_life} disabled={!canWrite} onChange={(e) => edit(r.key, { useful_life: e.target.value })} placeholder="yrs" /></td>
                    <td className="m-extra" data-label="Date out of commission">{canWrite ? <DatePicker value={r.decommission_date} onChange={(v) => edit(r.key, { decommission_date: v })} /> : fmtDate(r.decommission_date)}</td>
                    <td className="m-extra" data-label="Total actual life"><b>{actualLife(r.purchase_date, r.decommission_date)}</b></td>
                    <td className="m-extra" data-label="Location">{canWrite
                      ? <SuggestInput value={r.location} onChange={(v) => edit(r.key, { location: v })} options={locations} />
                      : r.location}</td>
                    <td className="r m-qty m-extra" data-label="Qty"><input className="input qty-in" inputMode="decimal" value={r.qty} disabled={!canWrite} onChange={(e) => edit(r.key, { qty: e.target.value })} /></td>
                    <td className="m-out" data-label="Out">{r.id && !loans.error && loans.data && (outs.has(r.id) || (canWrite && available(r.savedQty, 0) > 0)) && (
                      <div className="store-out">
                        {outs.has(r.id) && <span>{outs.get(r.id)} out</span>}
                        {canWrite && available(r.savedQty, outs.get(r.id) ?? 0) > 0 && <button className="btn sm" onClick={() => setTakingKey(r.key)}>Check out</button>}
                      </div>
                    )}</td>
                    <td className="m-extra" data-label="Condition"><Select value={r.condition} disabled={!canWrite} onChange={(e) => edit(r.key, { condition: e.target.value })}>{CONDITIONS.map((c) => <option key={c}>{c}</option>)}</Select></td>
                    <td className="m-status m-extra" data-label="Status"><Select value={r.status} disabled={!canWrite} onChange={(e) => edit(r.key, { status: e.target.value })}>{STATUSES.map((c) => <option key={c}>{c}</option>)}</Select></td>
                    <td className="m-photo">
                      <div className="store-att">
                        {r.photos.length === 0 && <span className="store-nophoto">No photo</span>}
                        {r.photos.map((p, n) => (
                          <span className="store-shot" key={p.path ?? p.preview}>
                            {p.preview && <button type="button" className="store-view" onClick={() => viewImage(r, n)} aria-label={`View photo ${n + 1}`}><img className="store-thumb" src={p.preview} alt={`Photo ${n + 1}`} /></button>}
                            {canWrite && <button className="store-shot-x" onClick={() => removeImage(r, n)} aria-label={`Remove photo ${n + 1}`} title="Remove photo">×</button>}
                          </span>
                        ))}
                        {canWrite && r.photos.length < MAX_PHOTOS && (
                          <>
                            <input type="file" accept="image/*" multiple ref={(el) => { fileInputs.current[r.key] = el; }} onChange={(e) => { pickImages(r, e.target.files); e.target.value = ''; }} />
                            <button className="btn sm" onClick={() => fileInputs.current[r.key]?.click()}>＋ Image</button>
                          </>
                        )}
                      </div>
                    </td>
                    <td className="m-title"><b>{r.item || 'Unnamed item'}</b>{r.description && <span>{r.description}</span>}</td>
                    <td className="m-more">
                      <button type="button" className="m-toggle" aria-expanded={expanded.includes(r.key)}
                        onClick={() => setExpanded((k) => (k.includes(r.key) ? k.filter((x) => x !== r.key) : [...k, r.key]))}>
                        {expanded.includes(r.key) ? 'Show less ▴' : 'Show more ▾'}
                      </button>
                    </td>
                    <td className="del-cell">{canWrite && (
                      <button className="icon-btn" onClick={() => removeRow(r)} aria-label="Delete row" title="Delete row">
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14M10 11v6M14 11v6" /></svg>
                      </button>)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      </div>
      {asList && (selected ? (
        <StoreDetail key={selected.key} row={selected} canWrite={canWrite} locations={locations} out={(selected.id && outs.get(selected.id)) || 0}
          holders={checkouts.filter((c) => c.item_id === selected.id && stillOut(c) > 0)} onReturn={setReturning} onCheckout={() => setTakingKey(selected.key)}
          canCheckout={canWrite && !!selected.id && !loans.error && !!loans.data && available(selected.savedQty, outs.get(selected.id) ?? 0) > 0}
          onEdit={(patch) => edit(selected.key, patch)} onPickImages={(files) => pickImages(selected, files)}
          onRemoveImage={(n) => removeImage(selected, n)} onViewImage={(n) => viewImage(selected, n)} onDelete={() => removeRow(selected)} onClose={() => setSelectedKey(null)} />
      ) : (
        <aside className="store-detail store-detail-empty"><p>Select an item to see its details.</p></aside>
      ))}
      </div>

      {viewing && <Modal title={viewing.title} wide onClose={() => setViewing(null)}><img className="store-view-full" src={viewing.src} alt={`Photo of ${viewing.title}`} /></Modal>}
      {taking?.id && <CheckoutModal itemId={taking.id} itemName={taking.item} available={available(taking.savedQty, outs.get(taking.id) ?? 0)}
        onClose={() => setTakingKey(null)} onDone={(saved) => { loans.reload(); if (saved) setTakingKey(null); }} />}
      {returning && <ReturnModal checkout={returning} conditions={CONDITIONS} onClose={() => setReturning(null)}
        onDone={(saved) => { loans.reload(); if (saved) { refreshQty(returning.item_id); setReturning(null); } }} />}
      {adding && <StoreAddModal locations={locations} conditions={CONDITIONS} statuses={STATUSES} onAdded={added} onClose={() => setAdding(false)} />}
      {signing && <SignModal count={rows.length} onClose={() => setSigning(false)} onSave={save} />}
    </>
  );
}

function SignModal({ count, onClose, onSave }: { count: number; onClose: () => void; onSave: (name: string, date: string, sig: string) => Promise<void> }) {
  const { toast } = useApp();
  const [name, setName] = useState(''), [date, setDate] = useState(today()), [sig, setSig] = useState('');
  const [busy, setBusy] = useState(false);
  async function go() {
    if (!name.trim()) return toast('Enter the name of the inventory checker', true);
    if (!date) return toast('Enter the date', true);
    if (!sig) return toast('Please sign in the box', true);
    setBusy(true);
    try { await onSave(name.trim(), date, sig); } catch (e) { toast(e instanceof Error ? e.message : String(e), true); setBusy(false); }
  }
  return (
    <Modal title="Sign off and save" onClose={busy ? () => {} : onClose} footer={
      <><button className="btn" disabled={busy} onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy} onClick={go}>{busy ? 'Saving…' : 'Save inventory'}</button></>
    }>
      <p className="muted" style={{ marginTop: 0 }}>Saving {count} item{count === 1 ? '' : 's'}. This is recorded with your name, date and signature.</p>
      <div className="form-grid" style={{ gridTemplateColumns: '1fr' }}>
        <Field label="Inventory checker (name)"><input className="input" value={name} onChange={(e) => setName(e.target.value)} autoFocus /></Field>
        <Field label="Date"><DatePicker value={date} onChange={setDate} /></Field>
        <Field label="Signature"><SignaturePad onChange={setSig} /></Field>
      </div>
    </Modal>
  );
}
