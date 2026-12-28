import { useData } from '../../utils/useData'
import { day, pct, qty } from '../../utils/format'
import { Badge, Page, Panel, Progress, Stats, Table } from '../ui/Kit'

export default function Overview() {
    const [orders, error] = useData('/knitting/orders')
    const [board] = useData('/knitting/board')
    const [rolls] = useData('/knitting/rolls')
    const [need] = useData('/mill/yarn-need')
    const open = orders?.rows.filter((o) => ['planned', 'running'].includes(o.status)) || []
    const machines = board?.machines.filter((m) => m.state !== 'off') || []
    const rated = machines.filter((m) => m.efficiency_7d !== null)
    const attention = [
        ...machines.filter((m) => m.state === 'stopped').map((m) => ({ id: `s${m.machine_id}`, what: `${m.machine_code} is stopped`, tone: 'stopped', label: 'Stopped', do: 'Finish the job', href: 'knitting/upkeep' })),
        ...(board?.unassigned || []).map((o) => ({ id: `u${o.knitting_order_id}`, what: `${o.order_number} has no machine`, tone: 'planned', label: 'No machine', do: 'Choose a machine', href: 'knitting/machines' })),
        ...(need?.rows || []).filter((r) => r.short > 0 && r.orders.some((o) => o.order_number.startsWith('KNO'))).map((r) => ({ id: `y${r.yarn_spec_id}`, what: `${r.yarn_name} is short by ${qty(r.short, r.unit)}`, tone: 'late', label: 'Yarn short', do: 'See yarn needed', href: 'yarn/needed' })),
    ]
    return (
        <Page title="Knitting" error={error} actions={<><a className="button" href="#/knitting/shifts/new">Log a shift</a><a className="button is-main" href="#/knitting/orders/new">New order</a></>}>
            <Stats items={[
                { label: 'Open orders', value: open.length, href: 'knitting/orders' },
                { label: 'Late orders', value: open.filter((o) => o.is_late).length, tone: open.some((o) => o.is_late) ? 'bad' : '', href: 'knitting/orders' },
                { label: 'Machines running', value: `${machines.filter((m) => m.state === 'running').length} of ${machines.length}`, href: 'knitting/machines' },
                { label: 'Efficiency, 7 days', value: rated.length ? pct(rated.reduce((s, m) => s + m.efficiency_7d, 0) / rated.length) : '–', href: 'knitting/report' },
                { label: 'Rolls to check', value: rolls?.rows.filter((r) => ['uninspected', 'hold'].includes(r.inspection_status)).length ?? '–', href: 'knitting/rolls' },
            ]} />
            <Panel title="Needs attention">
                <Table rows={board && need ? attention : null} rowKey="id" search={false} empty="Nothing needs you right now." columns={[
                    { key: 'what', label: 'What' }, { key: 'tone', label: 'Kind', render: (r) => <Badge value={r.tone} label={r.label} /> }, { key: 'do', label: '', render: (r) => <a href={`#/${r.href}`}>{r.do}</a> },
                ]} />
            </Panel>
            <Panel title="Next due">
                <Table rows={orders ? open.slice(0, 8) : null} rowKey="knitting_order_id" search={false} empty={<>No open orders.<br /><a className="button is-main" href="#/knitting/orders/new">New order</a></>} columns={[
                    { key: 'order_number', label: 'Order', render: (o) => <a href={`#/knitting/orders/${o.knitting_order_id}`}>{o.order_number}</a> }, { key: 'fabric_name', label: 'Fabric' },
                    { key: 'due_date', label: 'Due', render: (o) => <span className={o.is_late ? 'is-late' : ''}>{day(o.due_date)}</span> },
                    { key: 'produced_kg', label: 'Knitted', render: (o) => <Progress value={o.produced_kg} of={o.planned_kg} text={`${qty(o.produced_kg, 'kg')} of ${qty(o.planned_kg, 'kg')}`} /> },
                ]} />
            </Panel>
        </Page>
    )
}
