import { daysUntil } from './IqamaExpiry';
import { Badge } from './ui';
import { fmtDate } from '@/lib/format';

export interface ExpiryAlert {
  key: string; employeeId: string; employee: string; code: string; companyId: string; company: string;
  item: string; date: string; tone: 'red' | 'gold';
}

/** Employee expiry dates that are expired or less than 3 months away, soonest first. */
export function ExpiryAlerts({ alerts, onOpen }: { alerts: ExpiryAlert[]; onOpen: (a: ExpiryAlert) => void }) {
  const red = alerts.filter((a) => a.tone === 'red').length;
  const rows = [...alerts].sort((a, b) => a.date.localeCompare(b.date) || a.employee.localeCompare(b.employee));
  return (
    <div className={`panel flush alerts ${red > 0 ? 'red' : rows.length > 0 ? 'gold' : 'clear'}`} style={{ marginBottom: 18 }}>
      <div className="panel-head">
        <div className="panel-title"><span className="alerts-sign" aria-hidden="true">{rows.length > 0 ? '!' : '✓'}</span>Expiry alerts</div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {red > 0 && <Badge tone="red">{red} expired or under 30 days</Badge>}
          {alerts.length - red > 0 && <Badge tone="gold">{alerts.length - red} under 3 months</Badge>}
        </div>
      </div>
      <div className="table-wrap"><table className="table">
        <thead><tr><th>Employee</th><th>Company</th><th>Item</th><th>Expiry date</th><th>Status</th></tr></thead>
        <tbody>
          {rows.map((a) => {
            const n = daysUntil(a.date);
            return (
              <tr key={a.key} className={`click alert-${a.tone}`} title="Open employee" onClick={() => onOpen(a)}>
                <td data-label="Employee"><span><span className="strong">{a.employee}</span> <span className="muted mono">{a.code}</span></span></td>
                <td data-label="Company">{a.company}</td>
                <td data-label="Item" style={{ whiteSpace: 'nowrap' }}>{a.item}</td>
                <td data-label="Expiry date" style={{ whiteSpace: 'nowrap' }}><span className={`expiry-hl ${a.tone}`}>{fmtDate(a.date)}</span></td>
                <td data-label="Status"><Badge tone={a.tone}>{n < 0 ? 'Expired' : n === 0 ? 'Expires today' : `${n}d left`}</Badge></td>
              </tr>
            );
          })}
          {rows.length === 0 && <tr><td colSpan={5}><div className="empty">No work permit, iqama or Tamin expiry within the next 3 months.</div></td></tr>}
        </tbody>
      </table></div>
    </div>
  );
}
