import { useState } from 'react'
import API from '../../api'
import { toast, useAction, useData } from '../../utils/useData'
import { day, money, num, pct, qty, today, words } from '../../utils/format'
import { Badge, FormDrawer, Page, Panel, StageBar, Stats, Table, Tabs } from '../ui/Kit'
import MenuButton from '../ui/MenuButton'
import ShiftForm from '../mill/ShiftForm'
import YarnMove from '../mill/YarnMove'
import { RollForm, rollColumns } from './RollForm'

const COSTS = [['labor', 'Labour'], ['power', 'Power'], ['overhead', 'Overhead'], ['sizing', 'Sizing'], ['other', 'Other']]

function stageOf(o, beams) {
    if (o.status === 'completed') return 'done'
    if (Number(o.produced_qty) > 0) return 'weaving'
    if (o.made_by === 'outside') return 'planned'
    return beams.some((b) => b.status === 'in_use') ? 'loom' : beams.length ? 'beams' : 'planned'
}

export default function OrderDetail({ id, canManage }) {
    const [data, error, reload] = useData(`/weaving/orders/${id}`)
    const [costs, , reloadCosts] = useData(`/weaving/orders/${id}/costing`)
    const [fabrics] = useData('/weaving/constructions')
    const [tab, setTab] = useState('rolls')
    const [form, setForm] = useState(null)
    const refresh = () => { reload(); reloadCosts() }
    const act = useAction(refresh)
    const back = ['weaving/orders', 'Weaving orders']
    if (!data) return <Page title="Order" back={back} error={error}>{!error && <p className="loading2">Loading…</p>}</Page>

    const o = data.order
    const c = costs?.costing || costs
    const outside = o.made_by === 'outside'
    const open = !['completed', 'cancelled'].includes(o.status)
    const running = ['released', 'in_progress', 'partially_produced'].includes(o.status)
    const fabric = fabrics?.rows.find((f) => f.construction_id === o.construction_id)
    const held = Object.values((data.yarn_movements || []).reduce((all, m) => {
        const sign = { issue: 1, return: -1 }[m.movement_type] || 0
        // Yarn on a warp set is returned from the warp set, so it is not offered here.
        if (sign && !m.warp_set_id) (all[m.yarn_lot_id] ||= { ...m, net: 0 }).net += sign * Number(m.quantity)
        return all
    }, {}))
    const move = (target_status, message, extra) => act.run(() => API.post(`/weaving/orders/${id}/transition`, { target_status, ...extra }), message)
    const item = (key, label, onSelect, disabled) => ({ key, label, onSelect, disabled })
    return (
        <Page title={o.order_number} back={back} error={act.error} sub={`${o.construction_name} · ${o.customer_name || 'for stock'}${o.supplier_name ? ` · made by ${o.supplier_name}` : ''}${o.due_date ? ` · due ${day(o.due_date)}` : ''}`}
            actions={open && <>
                {!outside && running && <button type="button" className="button" onClick={() => setForm('shift')}>Log a shift</button>}
                {running && <button type="button" className="button is-main" onClick={() => setForm('roll')}>Receive a roll</button>}
                {!running && <a className="button is-main" href="#/weaving/warping/new">Plan warping</a>}
                <MenuButton label="More" className="button" groups={[
                    { title: 'Yarn', items: [item('issue', outside ? 'Send yarn' : 'Issue weft yarn', () => setForm('issue'), o.status === 'draft'), item('return', 'Take yarn back', () => setForm('return'))] },
                    { title: 'Order', items: [
                        canManage && item('cost', 'Add a cost', () => setForm('cost')),
                        !running && item('release', 'Release without a beam', () => move('released', 'Order released')),
                        running && item('done', 'Complete order', () => move('completed', 'Order completed')),
                        item('cancel', 'Cancel order', () => window.confirm(`Cancel ${o.order_number}?`) && move('cancelled', 'Order cancelled')),
                    ].filter(Boolean) },
                ]} />
            </>}>
            {o.status === 'cancelled'
                ? <p className="note is-bad">This order was cancelled.</p>
                : <StageBar current={stageOf(o, data.beams)} steps={outside ? [['planned', 'Yarn sent'], ['weaving', 'Fabric coming in'], ['done', 'Completed']] : [['planned', 'Planned'], ['beams', 'Beams ready'], ['loom', 'On loom'], ['weaving', 'Weaving'], ['done', 'Completed']]} />}
            <Stats items={[
                { label: 'Ordered', value: qty(o.planned_qty, o.unit) },
                { label: outside ? 'Received' : 'Woven', value: qty(o.produced_qty, o.unit), hint: pct((Number(o.produced_qty) / Number(o.planned_qty)) * 100) },
                { label: 'Passed inspection', value: qty(c?.accepted_roll_qty, o.unit) },
                { label: `Cost per ${o.unit === 'yard' ? 'yard' : 'metre'}`, value: money(c?.totals.stock_cost_per_unit), hint: open ? 'So far, yarn spread over the order' : 'Final' },
                { label: 'Selling price', value: money(o.target_selling_price) },
            ]} />
            <Tabs value={tab} onChange={setTab} tabs={[['rolls', `Rolls (${data.grey_rolls.length})`], !outside && ['beams', `Beams (${data.beams.length})`], !outside && ['shifts', `Shifts (${data.shift_entries.length})`], ['yarn', 'Yarn'], ['cost', 'Cost']].filter(Boolean)} />
            {tab === 'rolls' && <Panel><Table rows={data.grey_rolls} rowKey="roll_id" empty="No rolls received yet." columns={rollColumns({ order: false })} /></Panel>}
            {tab === 'beams' && (
                <Panel><Table rows={data.beams} rowKey="beam_id" empty={<>No beams yet.<br /><a className="button" href="#/weaving/warping/new">Plan warping</a></>} columns={[
                    { key: 'beam_code', label: 'Beam' }, { key: 'loom_code', label: 'Loom', render: (b) => b.loom_code || 'Not mounted' },
                    { key: 'planned_length', label: 'Warp length', num: true, render: (b) => qty(b.planned_length, o.unit) }, { key: 'actual_length', label: 'Cloth woven', num: true, render: (b) => qty(b.actual_length, o.unit) },
                    { key: 'warp_qty_consumed', label: 'Yarn, kg', num: true, render: (b) => num(b.warp_qty_consumed) }, { key: 'status', label: 'Status', render: (b) => <Badge value={b.status} label={{ prepared: 'Ready', in_use: 'On loom', completed: 'Finished' }[b.status]} /> },
                ]} /></Panel>
            )}
            {tab === 'shifts' && (
                <Panel><Table rows={data.shift_entries} rowKey="shift_entry_id" empty="No shifts logged yet." columns={[
                    { key: 'report_date', label: 'Date', render: (s) => `${day(s.report_date)}, ${s.shift_name}` }, { key: 'loom_code', label: 'Loom' }, { key: 'operator_name', label: 'Weaver' },
                    { key: 'produced_qty', label: 'Made', num: true, render: (s) => qty(s.produced_qty, o.unit) }, { key: 'efficiency_pct', label: 'Efficiency', num: true, render: (s) => pct(s.efficiency_pct) },
                    { key: 'downtime_minutes', label: 'Stopped, min', num: true }, { key: 'notes', label: 'Notes' },
                ]} /></Panel>
            )}
            {tab === 'yarn' && (
                <Panel title="Yarn issued and returned">
                    {c && <Stats items={[
                        { label: 'Warp planned', value: qty(c.yarn.planned_warp_estimate, c.yarn.warp_unit) }, { label: 'Warp used', value: qty(c.yarn.actual_warp_net, c.yarn.warp_unit) },
                        { label: 'Weft planned', value: qty(c.yarn.planned_weft_estimate, c.yarn.weft_unit) }, { label: 'Weft used', value: qty(c.yarn.actual_weft_net, c.yarn.weft_unit) },
                    ]} />}
                    <Table rows={data.yarn_movements} rowKey="movement_id" empty="No yarn issued yet." columns={[
                        { key: 'created_at', label: 'Date', render: (m) => day(m.created_at) }, { key: 'lot_code', label: 'Lot' }, { key: 'yarn_name', label: 'Yarn' },
                        { key: 'movement_type', label: 'Movement', render: (m) => words(m.movement_type) }, { key: 'quantity', label: 'Quantity', num: true, render: (m) => qty(m.quantity, m.unit) }, { key: 'actor_username', label: 'By' },
                    ]} />
                </Panel>
            )}
            {tab === 'cost' && c && (
                <Panel title="Cost" actions={canManage && open && <button type="button" className="button" onClick={() => setForm('cost')}>Add a cost</button>}>
                    {c.yarn.lots_missing_cost.length > 0 && <p className="note">No price on yarn lot {c.yarn.lots_missing_cost.join(', ')}, so this cost is too low.</p>}
                    <Stats items={[{ label: 'Yarn', value: money(c.yarn.total_yarn_cost) }, ...COSTS.filter(([k]) => c.conversion_costs.by_type[k]).map(([k, l]) => ({ label: l, value: money(c.conversion_costs.by_type[k]) })), { label: 'Total', value: money(c.totals.total_recorded_cost) }]} />
                    <Table rows={c.conversion_costs.entries} rowKey="cost_entry_id" search={false} empty="No other costs yet. Sizing, wages and outside charges are added for you." columns={[
                        { key: 'incurred_date', label: 'Date', render: (e) => day(e.incurred_date) }, { key: 'cost_type', label: 'Type', render: (e) => COSTS.find(([k]) => k === e.cost_type)[1] }, { key: 'description', label: 'Details' }, { key: 'amount', label: 'Amount', num: true, render: (e) => money(e.amount) },
                    ]} />
                </Panel>
            )}
            {form === 'shift' && <ShiftForm department="weaving" orderId={id} onClose={() => setForm(null)} onSaved={refresh} />}
            {form === 'roll' && <RollForm order={o} onClose={() => setForm(null)} onSaved={refresh} />}
            {(form === 'issue' || form === 'return') && fabric && (
                <YarnMove title={form === 'issue' ? (outside ? 'Send yarn' : 'Issue yarn') : 'Take yarn back'} type={form} held={held} onClose={() => setForm(null)} onSaved={refresh}
                    specs={outside ? [fabric.warp_yarn_spec_id, fabric.weft_yarn_spec_id] : [fabric.weft_yarn_spec_id]}
                    send={(body) => API.post(`/weaving/yarn/${form}`, { ...body, production_order_id: Number(id) })} />
            )}
            {form === 'cost' && (
                <FormDrawer title="Add a cost" onClose={() => setForm(null)} fields={[
                    { name: 'cost_type', label: 'Type', type: 'select', required: true, initial: 'power', options: COSTS }, { name: 'amount', label: 'Amount', type: 'number', required: true },
                    { name: 'incurred_date', label: 'Date', type: 'date', required: true, initial: today() }, { name: 'description', label: 'Details', wide: true },
                ]} onSubmit={async (f) => { await API.post(`/weaving/orders/${id}/cost-entries`, f); toast('Cost added'); refresh() }} />
            )}
        </Page>
    )
}
