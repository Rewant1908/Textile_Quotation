import { useData } from '../../utils/useData'
import { day, pct, qty, within } from '../../utils/format'
import { Badge, Page, Panel, Progress, Stats, Table } from '../ui/Kit'

const OPEN = ['planned', 'released', 'in_progress', 'partially_produced']

export default function Overview() {
    const [orders, e1] = useData('/mill/weaving-orders')
    const [looms] = useData('/mill/looms')
    const [rolls] = useData('/weaving/rolls')
    const [need] = useData('/mill/yarn-need')
    const open = orders?.rows.filter((o) => OPEN.includes(o.status)) || []
    const shed = looms?.rows.filter((l) => l.state !== 'off') || []
    const count = (state) => shed.filter((l) => l.state === state).length
    const rated = shed.filter((l) => l.efficiency_7d !== null)
    const unchecked = rolls?.rows.filter((r) => ['uninspected', 'hold', 'rework'].includes(r.inspection_status)).length
    const short = need?.rows.filter((r) => r.short > 0 && r.orders.some((o) => o.order_number.startsWith('WPO'))) || []
    const attention = [
        ...shed.filter((l) => l.state === 'stopped').map((l) => ({ id: `s${l.loom_id}`, what: `Loom ${l.loom_code} is stopped`, do: 'Finish the job', href: 'weaving/upkeep', tone: 'stopped' })),
        ...shed.filter((l) => l.state === 'needs_beam').map((l) => ({ id: `n${l.loom_id}`, what: `Loom ${l.loom_code} has an order but no beam`, do: 'Mount a beam', href: 'weaving/looms', tone: 'needs_beam' })),
        ...shed.filter((l) => l.state === 'running' && within(l.beam_out_on, 3)).map((l) => ({ id: `b${l.loom_id}`, what: `Beam on ${l.loom_code} runs out ${day(l.beam_out_on)}, ${qty(l.meters_left, 'm')} left`, do: 'Prepare the next beam', href: 'weaving/warping', tone: 'planned' })),
        ...short.map((r) => ({ id: `y${r.yarn_spec_id}`, what: `${r.yarn_name} is short by ${qty(r.short, r.unit)}`, do: 'See yarn needed', href: 'yarn/needed', tone: 'late' })),
    ]
    return (
        <Page title="Weaving" error={e1} actions={<><a className="button" href="#/weaving/shifts/new">Log a shift</a><a className="button is-main" href="#/weaving/orders/new">New order</a></>}>
            <Stats items={[
                { label: 'Open orders', value: open.length, href: 'weaving/orders' },
                { label: 'Late orders', value: open.filter((o) => o.is_late).length, tone: open.some((o) => o.is_late) ? 'bad' : '', href: 'weaving/orders' },
                { label: 'Looms running', value: `${count('running')} of ${shed.length}`, hint: count('free') ? `${count('free')} free` : undefined, href: 'weaving/looms' },
                { label: 'Efficiency, 7 days', value: rated.length ? pct(rated.reduce((s, l) => s + l.efficiency_7d, 0) / rated.length) : '–', href: 'weaving/report' },
                { label: 'Rolls to check', value: unchecked ?? '–', href: 'weaving/rolls' },
            ]} />
            <Panel title="Needs attention">
                <Table rows={looms && need ? attention : null} rowKey="id" search={false} empty="Nothing needs you right now." columns={[
                    { key: 'what', label: 'What' }, { key: 'tone', label: 'Kind', render: (r) => <Badge value={r.tone} label={{ stopped: 'Stopped', needs_beam: 'No beam', planned: 'Beam ending', late: 'Yarn short' }[r.tone]} /> },
                    { key: 'do', label: '', render: (r) => <a href={`#/${r.href}`}>{r.do}</a> },
                ]} />
            </Panel>
            <Panel title="Next due">
                <Table rows={orders ? open.slice(0, 8) : null} rowKey="production_order_id" search={false} empty={<>No open orders. <br /><a className="button is-main" href="#/weaving/orders/new">New order</a></>} columns={[
                    { key: 'order_number', label: 'Order', render: (o) => <a href={`#/weaving/orders/${o.production_order_id}`}>{o.order_number}</a> },
                    { key: 'construction_name', label: 'Fabric' },
                    { key: 'due_date', label: 'Due', render: (o) => <span className={o.is_late ? 'is-late' : ''}>{day(o.due_date)}</span> },
                    { key: 'produced_qty', label: 'Woven', render: (o) => <Progress value={o.produced_qty} of={o.planned_qty} text={`${qty(o.produced_qty, o.unit)} of ${qty(o.planned_qty, o.unit)}`} /> },
                ]} />
            </Panel>
        </Page>
    )
}
