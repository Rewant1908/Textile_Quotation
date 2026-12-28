import { useState } from 'react'
import API from '../../api'
import { useAction, useData } from '../../utils/useData'
import { day, num, words } from '../../utils/format'
import { Badge, Panel, Stats, Table } from '../ui/Kit'

const GATEWAYS = { khalti: 'Khalti', esewa: 'eSewa', bank_transfer: 'Bank transfer' }

export default function Plan({ user, onSaved }) {
    const [data, error, reload] = useData('/saas/billing')
    const [org, , reloadOrg] = useData('/saas/organization')
    const [cycle, setCycle] = useState('monthly')
    const [gateway, setGateway] = useState('')
    const act = useAction(() => { reload(); reloadOrg() })
    if (!data || !org) return <Panel title="Plan"><p className={error ? 'note is-bad' : 'loading2'}>{error || 'Loading…'}</p></Panel>
    const use = org.usage
    const owner = user.role === 'owner'
    const choose = (plan) => act.run(async () => {
        const { data: d } = await API.post('/saas/billing/checkout', { plan, billing_cycle: cycle, payment_gateway: gateway || data.gateways[0] })
        if (d.gateway?.payment_url) window.open(d.gateway.payment_url, '_blank', 'noopener')
    }, 'Bill created')
    const check = (id) => act.run(async () => { const { data: d } = await API.post('/saas/billing/verify', { billing_id: id }); if (d.organization) onSaved({ plan: d.organization.plan }) }, 'Payment confirmed')
    return (
        <>
            {use.plan_expired && <p className="note is-bad">Your plan ended on {day(data.plan_expires_at)}, so the free limits apply until it is renewed. Your records are all still here.</p>}
            {act.error && <p className="note is-bad" role="alert">{act.error}</p>}
            <Stats items={[
                { label: 'Current plan', value: words(data.current_plan), hint: data.plan_expires_at ? `Until ${day(data.plan_expires_at)}` : 'No end date' }, { label: 'People', value: `${use.active_members} of ${use.max_users}` },
                { label: 'AI messages this month', value: `${num(use.ai_messages_used)} of ${num(use.max_ai_messages_mo)}` },
            ]} />
            <Panel title="Plans" actions={<>
                <select className="control" style={{ width: 'auto' }} aria-label="Pay" value={cycle} onChange={(e) => setCycle(e.target.value)}><option value="monthly">Pay monthly</option><option value="annual">Pay yearly</option></select>
                <select className="control" style={{ width: 'auto' }} aria-label="Pay with" value={gateway || data.gateways[0]} onChange={(e) => setGateway(e.target.value)}>{data.gateways.map((g) => <option key={g} value={g}>{GATEWAYS[g]}</option>)}</select>
            </>}>
                {!owner && <p className="hint" style={{ marginBottom: 12 }}>Only an owner can change the plan.</p>}
                <div className="plans">{data.plans.map((p) => {
                    const price = cycle === 'annual' ? p.annual_npr : p.monthly_npr
                    const current = p.id === data.current_plan && !use.plan_expired
                    return (
                        <div key={p.id} className={current ? 'is-current' : ''}><h3>{p.name}</h3><strong>{price ? `NPR ${num(price)}` : 'Free'}</strong><ul>{p.features.map((f) => <li key={f}>{f}</li>)}</ul>
                            <button type="button" className={`button ${current ? '' : 'is-main'}`} disabled={current || act.busy || !owner} onClick={() => choose(p.id)}>{current ? 'Your plan' : `Choose ${p.name}`}</button></div>
                    )
                })}</div>
            </Panel>
            <Panel title="Bills"><Table rows={data.history} rowKey="billing_id" empty="No bills yet." columns={[
                { key: 'billing_number', label: 'Bill' }, { key: 'created_at', label: 'Date', render: (b) => day(b.created_at) }, { key: 'plan', label: 'Plan', render: (b) => `${words(b.plan)}, ${b.billing_cycle === 'annual' ? 'yearly' : 'monthly'}` }, { key: 'amount', label: 'Amount', num: true, render: (b) => `${b.currency} ${num(b.amount)}` },
                { key: 'payment_gateway', label: 'Paid with', render: (b) => GATEWAYS[b.payment_gateway] || words(b.payment_gateway) }, { key: 'status', label: 'Status', render: (b) => <Badge value={b.status} label={b.status === 'pending' && b.payment_gateway === 'bank_transfer' ? 'Waiting for approval' : undefined} /> },
                { key: 'act', label: '', render: (b) => b.status === 'pending' && b.payment_gateway !== 'bank_transfer' && owner && <button type="button" className="button is-small" disabled={act.busy} onClick={() => check(b.billing_id)}>Check payment</button> },
            ]} /></Panel>
        </>
    )
}
