import { Badge } from './ui';
import { alertTone } from '@/lib/expiry';
import { fmtDate, today } from '@/lib/format';

/** Days until a date (negative = already past). */
export const daysUntil = (d: string) =>
  Math.round((new Date(`${d}T00:00:00`).getTime() - new Date(`${today()}T00:00:00`).getTime()) / 86400000);

/** Row highlight tone for an expiry date: same rule as the All Companies alerts. */
export const iqamaTone = (date: string | null) => alertTone(date, today());

/** Expiry date: highlighted gold under 3 months, red under 30 days or once expired. */
export function IqamaExpiry({ date }: { date: string | null }) {
  if (!date) return <span className="muted">—</span>;
  const n = daysUntil(date);
  const tone = iqamaTone(date);
  return (
    <>
      <span className={tone ? `expiry-hl ${tone}` : undefined}>{fmtDate(date)}</span>{' '}
      {tone && <Badge tone={tone}>{n < 0 ? 'Expired' : `${n}d left`}</Badge>}
    </>
  );
}
