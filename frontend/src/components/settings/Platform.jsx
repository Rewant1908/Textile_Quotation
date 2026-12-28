import API from '../../api'
import { useAction, useData } from '../../utils/useData'
import { day, num, words } from '../../utils/format'
import { Badge, Panel, Table } from '../ui/Kit'

/** For the people who run this software: every business on it, and bank transfers to confirm. */
export default function Platform() {
    const [orgs, error, reload] = useData('/saas/super/organizations')
    const [bills, , reloadBills] = useData('/saas/super/billing')
    const act = useAction(() => { reload(); reloadBills() })
    const patch = (o, body) => act.run(() => API.patch(`/saas/super/organizations/${o.organization_id}`, body), 'Saved')
    return (
        <>
            {(error || act.error) && <p className="note is-bad" role="alert">{error || act.error}</p>}
            <Panel title="Bank transfers to confirm"><Table rows={bills?.bills} rowKey="billing_id" empty="None waiting." columns={[
                { key: 'organization_name', label: 'Business' }, { key: 'billing_number', label: 'Bill' }, { key: 'created_at', label: 'Date', render: (b) => day(b.created_at) }, { key: 'plan', label: 'Plan', render: (b) => words(b.plan) }, { key: 'amount', label: 'Amount', num: true, render: (b) => `${b.currency} ${num(b.amount)}` },
                { key: 'act', label: '', render: (b) => <button type="button" className="button is-small" disabled={act.busy} onClick={() => window.confirm(`Has ${b.currency} ${num(b.amount)} from ${b.organization_name} reached the bank?`) && act.run(() => API.post(`/saas/super/billing/${b.billing_id}/approve`, {}), 'Plan activated')}>Money received</button> },
            ]} /></Panel>
            <Panel title="Businesses"><Table rows={orgs?.organizations} rowKey="organization_id" columns={[
                { key: 'name', label: 'Business' }, { key: 'plan', label: 'Plan', render: (o) => <select className="control" aria-label={`Plan of ${o.name}`} value={o.plan} disabled={act.busy} onChange={(e) => patch(o, { plan: e.target.value })}>{['starter', 'growth', 'enterprise'].map((p) => <option key={p} value={p}>{words(p)}</option>)}</select> },
                { key: 'active_members', label: 'People', num: true, render: (o) => `${o.active_members} of ${o.max_users}` }, { key: 'is_active', label: 'Status', render: (o) => <Badge label={o.is_active ? 'Active' : 'Suspended'} tone={o.is_active ? 'good' : 'bad'} /> },
                { key: 'act', label: '', render: (o) => <button type="button" className="button is-small" disabled={act.busy} onClick={() => (!o.is_active || window.confirm(`Suspend ${o.name}? Nobody there can log in until you restore it.`)) && patch(o, { is_active: !o.is_active })}>{o.is_active ? 'Suspend' : 'Restore'}</button> },
            ]} /></Panel>
        </>
    )
}
