/** Dashboard alert for an expiry date: red if expired or under 30 days away, gold under 3 months, else none. Dates are 'YYYY-MM-DD'. */
export function alertTone(date: string | null, asAt: string): 'red' | 'gold' | null {
  if (!date) return null;
  if ((Date.parse(date) - Date.parse(asAt)) / 86_400_000 < 30) return 'red';
  const [y, m, d] = asAt.split('-').map(Number);
  const lastDay = new Date(Date.UTC(y, m + 3, 0)).getUTCDate(); // 30 Nov + 3 months is the end of February, not March
  const limit = new Date(Date.UTC(y, m + 2, Math.min(d, lastDay))).toISOString().slice(0, 10);
  return date < limit ? 'gold' : null;
}
