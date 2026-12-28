import { useState } from 'react'
import API from '../../api'
import { toast, useAction, useData } from '../../utils/useData'
import { day, money, num, pct, qty, today } from '../../utils/format'
import { FormDrawer, Page, Panel, StageBar, Stats, Table, Tabs } from '../ui/Kit'
import MenuButton from '../ui/MenuButton'
import ShiftForm from '../mill/ShiftForm'
import YarnMove from '../mill/YarnMove'
import MachineForm from './MachineForm'
import { InspectForm, RollForm, rollColumns } from './RollForm'
import { machineSpec } from './options'

const COSTS = { labor: 'Labour', power: 'Power', overhead: 'Overhead', other: 'Other', job_charge: 'Outside knitting' }

export default function OrderDetail({ id }) {
    const [data, error, reload] = useData(`/knitting/orders/${id}`)
    const [tab, setTab] = useState('yarn')
    const [form, setForm] = useState(null)
    const act = useAction(reload)
    const back = ['knitting/orders', 'Knitting orders']
    if (!data) return <Page title="Order" back={back} error={error}>{!error && <p className="loading2">Loading…</p>}</Page>
    const { order: o, yarns, lots, shifts, rolls, costs, cost } = data
    const outside = o.made_by === 'outside'
    const open = ['planned', 'running'].includes(o.status)
    const issued = Number(o.yarn_kg) > 0
    const stage = o.status === 'completed' ? 'done' : Number(o.produced_kg) > 0 ? 'rolls' : issued ? 'yarn' : 'planned'
    const close = (status, message) => act.run(() => API.post(`/knitting/orders/${id}/close`, { status }), message)
    const item = (key, label, onSelect) => ({ key, label, onSelect })
    return (
        <Page title={o.order_number} back={back} error={act.error}
            sub={`${o.fabric_name} · ${o.customer_name || 'for stock'} · ${outside ? o.supplier_name : o.machine_code || `needs a ${machineSpec(o)} machine`}${o.due_date ? ` · due ${day(o.due_date)}` : ''}`}
            actions={open && <>
                {!outside && issued && <button type="button" className="button" onClick={() => setForm('shift')}>Log a shift</button>}
                {issued ? <button type="button" className="button is-main" onClick={() => setForm('roll')}>Receive a roll</button> : <button type="button" className="button is-main" onClick={() => setForm('issue')}>{outside ? 'Send yarn' : 'Issue yarn'}</button>}
                <MenuButton label="More" className="button" groups={[
                    { title: 'Yarn', items: [item('issue', outside ? 'Send yarn' : 'Issue yarn', () => setForm('issue')), item('return', 'Take yarn back', () => setForm('return'))] },
                    { title: 'Order', items: [
                        !outside && item('machine', 'Change machine', () => setForm('machine')), item('cost', 'Add a cost', () => setForm('cost')),
                        item('done', 'Complete order', () => close('completed', 'Order completed')), item('cancel', 'Cancel order', () => window.confirm(`Cancel ${o.order_number}?`) && close('cancelled', 'Order cancelled')),
                    ].filter(Boolean) },
                ]} />
            </>}>
            {o.status === 'cancelled' ? <p className="note is-bad">This order was cancelled.</p>
                : <StageBar current={stage} steps={[['planned', 'Planned'], ['yarn', outside ? 'Yarn sent' : 'Yarn issued'], ['rolls', outside ? 'Fabric coming in' : 'Knitting'], ['done', 'Completed']]} />}
            <Stats items={[
                { label: 'Ordered', value: qty(o.planned_kg, 'kg') }, { label: 'Received', value: qty(o.produced_kg, 'kg'), hint: pct((Number(o.produced_kg) / Number(o.planned_kg)) * 100) },
                { label: 'Passed inspection', value: qty(o.passed_kg, 'kg') }, { label: 'Yield from yarn', value: pct(cost.yield_pct), hint: open ? 'Yarn still on the machine counts as used' : undefined },
                { label: 'Cost per kg', value: cost.cost_per_kg ? money(cost.cost_per_kg) : '–', hint: cost.cost_missing ? 'A yarn lot has no price' : cost.is_final ? 'Final' : 'So far' },
            ]} />
            <Tabs value={tab} onChange={setTab} tabs={[['yarn', 'Yarn'], ['rolls', `Rolls (${rolls.length})`], !outside && ['shifts', `Shifts (${shifts.length})`], ['cost', 'Cost']].filter(Boolean)} />
            {tab === 'yarn' && (
                <div className="split">
                    <Panel title="Yarn this order needs"><Table rows={yarns} rowKey="yarn_spec_id" search={false} columns={[
                        { key: 'yarn_name', label: 'Yarn', render: (y) => <span>{y.yarn_name}<small>{y.yarn_count}</small></span> }, { key: 'share_pct', label: 'Share', num: true, render: (y) => pct(y.share_pct) },
                        { key: 'needed_kg', label: 'Needed', num: true, render: (y) => qty(y.needed_kg, 'kg') }, { key: 'on_order_kg', label: 'Issued', num: true, render: (y) => qty(y.on_order_kg, 'kg') },
                    ]} /></Panel>
                    <Panel title="Lots on this order"><Table rows={lots} rowKey="yarn_lot_id" search={false} empty="No yarn issued yet." columns={[
                        { key: 'lot_code', label: 'Lot' }, { key: 'yarn_name', label: 'Yarn' }, { key: 'net', label: 'On order', num: true, render: (l) => qty(l.net, 'kg') }, { key: 'cost', label: 'Value', num: true, render: (l) => money(l.cost) },
                    ]} /></Panel>
                </div>
            )}
            {tab === 'rolls' && <Panel><Table rows={rolls} rowKey="knit_roll_id" empty="No rolls received yet." columns={rollColumns({ order: false, onInspect: (r) => setForm({ inspect: r }) })} /></Panel>}
            {tab === 'shifts' && <Panel><Table rows={shifts} rowKey="knit_shift_id" empty="No shifts logged yet." columns={[
                { key: 'report_date', label: 'Date', render: (s) => `${day(s.report_date)}, ${s.shift_name}` }, { key: 'machine_code', label: 'Machine' }, { key: 'operator_name', label: 'Knitter' }, { key: 'produced_kg', label: 'Made', num: true, render: (s) => qty(s.produced_kg, 'kg') },
                { key: 'efficiency_pct', label: 'Efficiency', num: true, render: (s) => pct(s.efficiency_pct) }, { key: 'downtime_minutes', label: 'Stopped, min', num: true }, { key: 'waste_kg', label: 'Waste, kg', num: true, render: (s) => num(s.waste_kg) },
            ]} /></Panel>}
            {tab === 'cost' && (
                <Panel title="Cost" actions={open && <button type="button" className="button" onClick={() => setForm('cost')}>Add a cost</button>}>
                    <Stats items={[{ label: 'Yarn', value: money(cost.yarn_cost) }, { label: 'Other costs', value: money(cost.other_cost) }, { label: 'Yarn per kg', value: money(cost.yarn_per_kg) }, { label: 'Other per kg', value: money(cost.other_per_kg) }]} />
                    <Table rows={costs} rowKey="cost_id" search={false} empty="No other costs yet. Wages and outside charges are added for you." columns={[
                        { key: 'incurred_date', label: 'Date', render: (c) => day(c.incurred_date) }, { key: 'cost_type', label: 'Type', render: (c) => COSTS[c.cost_type] }, { key: 'description', label: 'Details' }, { key: 'amount', label: 'Amount', num: true, render: (c) => money(c.amount) },
                    ]} />
                </Panel>
            )}
            {form === 'shift' && <ShiftForm department="knitting" orderId={id} onClose={() => setForm(null)} onSaved={reload} />}
            {form === 'roll' && <RollForm orderId={id} onClose={() => setForm(null)} onSaved={reload} />}
            {form === 'machine' && <MachineForm order={o} onClose={() => setForm(null)} onSaved={reload} />}
            {form?.inspect && <InspectForm roll={form.inspect} onClose={() => setForm(null)} onSaved={reload} />}
            {(form === 'issue' || form === 'return') && <YarnMove guardMixing title={form === 'return' ? 'Take yarn back' : outside ? 'Send yarn' : 'Issue yarn'} type={form} specs={yarns.map((y) => y.yarn_spec_id)} held={lots} onClose={() => setForm(null)} onSaved={reload} send={(body) => API.post(`/knitting/orders/${id}/yarn`, body)} />}
            {form === 'cost' && (
                <FormDrawer title="Add a cost" onClose={() => setForm(null)} fields={[
                    { name: 'cost_type', label: 'Type', type: 'select', required: true, initial: 'power', options: Object.entries(COSTS).filter(([k]) => k !== 'job_charge') }, { name: 'amount', label: 'Amount', type: 'number', required: true },
                    { name: 'incurred_date', label: 'Date', type: 'date', required: true, initial: today() }, { name: 'description', label: 'Details', wide: true },
                ]} onSubmit={async (f) => { await API.post(`/knitting/orders/${id}/costs`, f); toast('Cost added'); reload() }} />
            )}
        </Page>
    )
}
