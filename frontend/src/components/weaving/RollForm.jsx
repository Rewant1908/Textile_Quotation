/* eslint-disable react-refresh/only-export-components -- the columns belong with the form that fills them */
import API from '../../api'
import { toast, useData } from '../../utils/useData'
import { day, newKey, num, qty } from '../../utils/format'
import { Badge, FormDrawer } from '../ui/Kit'
import DefectRows from '../mill/DefectRows'
import { byId, fourPoint, GRADES, RESULTS } from '../mill/options'

const QUALITY = { uninspected: 'To check', accepted: 'Passed', hold: 'On hold', rework: 'Rework', rejected: 'Rejected' }

export const rollColumns = ({ order = true, onInspect } = {}) => [
    { key: 'roll_code', label: 'Roll' },
    order && { key: 'order_number', label: 'Order', text: (r) => `${r.order_number} ${r.construction_name}`, render: (r) => <span><a href={`#/weaving/orders/${r.production_order_id}`}>{r.order_number}</a><small>{r.construction_name}</small></span> },
    { key: 'loom_code', label: 'Loom' },
    { key: 'received_at', label: 'Received', render: (r) => day(r.received_at) },
    { key: 'measured_length', label: 'Length', num: true, render: (r) => qty(r.measured_length, r.unit) },
    { key: 'weight_kg', label: 'Weight, kg', num: true, render: (r) => num(r.weight_kg) },
    { key: 'warehouse_location', label: 'Rack' },
    { key: 'grade', label: 'Grade', render: (r) => (r.grade === 'pending' ? '–' : r.grade) },
    { key: 'inspection_status', label: 'Quality', render: (r) => <Badge value={r.inspection_status} label={QUALITY[r.inspection_status]} /> },
    onInspect && { key: 'act', label: '', render: (r) => <button type="button" className={`button is-small ${r.inspection_status === 'uninspected' ? 'is-main' : ''}`} onClick={() => onInspect(r)}>{r.inspection_status === 'uninspected' ? 'Inspect' : 'Check again'}</button> },
].filter(Boolean)

export function RollForm({ order, onClose, onSaved }) {
    const [orders] = useData(order ? null : '/mill/weaving-orders')
    const [looms] = useData('/mill/looms')
    if (!looms || (!order && !orders)) return null
    const open = order ? [order] : orders.rows.filter((o) => ['released', 'in_progress', 'partially_produced'].includes(o.status))
    const pick = (f) => open.find((o) => String(o.production_order_id) === f.order)
    const on = (id) => looms.rows.filter((l) => String(l.run?.production_order_id) === String(id))
    return (
        <FormDrawer title="Receive a roll" onClose={onClose} submit="Save roll" initial={{ key: newKey(), order: order ? String(order.production_order_id) : '', loom: order && on(order.production_order_id).length === 1 ? String(on(order.production_order_id)[0].loom_id) : '' }}
            fields={[
                { name: 'order', label: 'Order', type: 'select', required: true, wide: true, none: 'No order is running', options: byId(open, 'production_order_id', (o) => `${o.order_number} · ${o.construction_name}`), onPick: (v) => ({ loom: on(v).length === 1 ? String(on(v)[0].loom_id) : '' }) },
                { name: 'loom', label: 'Loom', type: 'select', placeholder: 'Not sure', options: byId(looms.rows, 'loom_id', 'loom_code'), when: (f) => pick(f)?.made_by !== 'outside' },
                { name: 'length', label: 'Length', type: 'number', required: true, unit: (f) => (pick(f)?.unit === 'yard' ? 'yards' : 'metres') },
                { name: 'weight_kg', label: 'Weight', type: 'number', unit: 'kg' },
                { name: 'rack', label: 'Rack', max: 80 },
            ]}
            onSubmit={async (f) => {
                const beam = looms.rows.find((l) => String(l.loom_id) === f.loom)?.run
                const { data } = await API.post('/weaving/rolls', {
                    production_order_id: Number(f.order), loom_id: f.loom || null, beam_id: String(beam?.production_order_id) === f.order ? beam.beam_id : null,
                    measured_length: f.length, weight_kg: f.weight_kg, warehouse_location: f.rack || undefined, idempotency_key: f.key,
                })
                toast(`${data.roll.roll_code} saved. Inspect it to put it in stock`)
                onSaved()
            }} />
    )
}

export function InspectForm({ roll, onClose, onSaved }) {
    const [codes] = useData('/weaving/defect-codes')
    if (!codes) return null
    const kinds = codes.rows.map((d) => ({ name: d.defect_name, points: Math.min(4, Math.max(1, d.default_points)), code: d.defect_code }))
    const metres = (f) => Number(f.length) * (roll.unit === 'yard' ? 0.9144 : 1)
    const usual = (f) => fourPoint((f.defects || []).reduce((s, d) => s + Number(d.count || 1) * d.points, 0), metres(f), roll.target_width_inches)
    return (
        <FormDrawer title={`Inspect ${roll.roll_code}`} intro={`${roll.construction_name}, ${qty(roll.measured_length, roll.unit)}`} onClose={onClose} submit="Save result"
            fields={[
                { name: 'disposition', label: 'Result', type: 'select', required: true, options: RESULTS },
                { name: 'grade', label: 'Grade', type: 'select', placeholder: 'By points', options: GRADES },
                { name: 'length', label: 'Checked length', type: 'number', required: true, initial: Number(roll.measured_length), unit: roll.unit === 'yard' ? 'yards' : 'metres' },
                { name: 'notes', label: 'Notes', type: 'textarea' },
            ]}
            extra={(form, set) => <DefectRows kinds={kinds} defects={form.defects} onChange={(defects) => set({ defects })} meters={metres(form)} width={roll.target_width_inches} />}
            onSubmit={async (f) => {
                const grade = f.grade || (f.disposition === 'rejected' ? 'Reject' : usual(f)?.grade || 'A')
                await API.post(`/weaving/rolls/${roll.roll_id}/inspect`, {
                    disposition: f.disposition, grade, measured_qty: f.length, method: 'Four-point', notes: f.notes,
                    defects: (f.defects || []).map((d) => ({ code: kinds.find((k) => k.name === d.name)?.code, name: d.name, count: Number(d.count) || 1, points: d.points })),
                })
                toast(f.disposition === 'accepted' ? `${roll.roll_code} is in stock, grade ${grade}` : `${roll.roll_code} saved`)
                onSaved()
            }} />
    )
}
