/* eslint-disable react-refresh/only-export-components -- the columns belong with the form that fills them */
import API from '../../api'
import { toast, useData } from '../../utils/useData'
import { day, newKey, num, qty } from '../../utils/format'
import { Badge, FormDrawer } from '../ui/Kit'
import DefectRows from '../mill/DefectRows'
import { byId, GRADES, RESULTS } from '../mill/options'
import { DEFECTS } from './options'

const QUALITY = { uninspected: 'To check', accepted: 'Passed', hold: 'On hold', rejected: 'Rejected' }

export const rollColumns = ({ order = true, onInspect } = {}) => [
    { key: 'roll_code', label: 'Roll' },
    order && { key: 'order_number', label: 'Order', text: (r) => `${r.order_number} ${r.fabric_name}`, render: (r) => <span><a href={`#/knitting/orders/${r.knitting_order_id}`}>{r.order_number}</a><small>{r.fabric_name}</small></span> },
    { key: 'machine_code', label: 'Machine' }, { key: 'received_at', label: 'Received', render: (r) => day(r.received_at || r.created_at) },
    { key: 'weight_kg', label: 'Weight', num: true, render: (r) => qty(r.weight_kg, 'kg') },
    { key: 'length_m', label: 'Length', num: true, render: (r) => <span>{qty(r.length_m, 'm')}{r.length_source === 'from_weight' && <small>worked out from weight</small>}</span> },
    { key: 'actual_gsm', label: 'GSM', num: true, render: (r) => num(r.actual_gsm) }, { key: 'warehouse_location', label: 'Rack' }, { key: 'grade', label: 'Grade' },
    { key: 'inspection_status', label: 'Quality', render: (r) => <Badge value={r.inspection_status} label={QUALITY[r.inspection_status]} /> },
    onInspect && { key: 'act', label: '', render: (r) => <button type="button" className={`button is-small ${r.inspection_status === 'uninspected' ? 'is-main' : ''}`} onClick={() => onInspect(r)}>{r.inspection_status === 'uninspected' ? 'Inspect' : 'Check again'}</button> },
].filter(Boolean)

export function RollForm({ orderId, onClose, onSaved }) {
    const [orders] = useData('/knitting/orders')
    if (!orders) return null
    const open = orders.rows.filter((o) => ['planned', 'running'].includes(o.status))
    return (
        <FormDrawer title="Receive a roll" onClose={onClose} submit="Save roll" initial={{ key: newKey(), order: orderId ? String(orderId) : '' }}
            fields={[
                { name: 'order', label: 'Order', type: 'select', required: true, wide: true, none: 'No open order', options: byId(open, 'knitting_order_id', (o) => `${o.order_number} · ${o.fabric_name}`) },
                { name: 'weight_kg', label: 'Weight', type: 'number', required: true, unit: 'kg' }, { name: 'length_m', label: 'Length', type: 'number', unit: 'metres', hint: 'Leave empty to work it out from weight, GSM and width' },
                { name: 'actual_gsm', label: 'GSM measured', type: 'number' }, { name: 'warehouse_location', label: 'Rack', max: 80 },
            ]}
            onSubmit={async ({ order, key, ...f }) => { const { data } = await API.post(`/knitting/orders/${order}/rolls`, { ...f, idempotency_key: key }); toast(`${data.roll_code} saved. Inspect it to put it in stock`); onSaved() }} />
    )
}

export function InspectForm({ roll, onClose, onSaved }) {
    return (
        <FormDrawer title={`Inspect ${roll.roll_code}`} intro={`${roll.fabric_name}, ${qty(roll.weight_kg, 'kg')}`} onClose={onClose} submit="Save result"
            fields={[
                { name: 'disposition', label: 'Result', type: 'select', required: true, options: RESULTS }, { name: 'grade', label: 'Grade', type: 'select', placeholder: 'By points', options: GRADES },
                { name: 'length_m', label: 'Checked length', type: 'number', required: true, unit: 'metres', initial: Number(roll.length_m) }, { name: 'notes', label: 'Notes', type: 'textarea' },
            ]}
            extra={(f, set) => <DefectRows kinds={DEFECTS} defects={f.defects} onChange={(defects) => set({ defects })} meters={f.length_m} width={roll.open_width_inches} />}
            onSubmit={async (f) => {
                const { data } = await API.post(`/knitting/rolls/${roll.knit_roll_id}/inspect`, { ...f, defects: (f.defects || []).map((d) => ({ ...d, count: Number(d.count) || 1 })) })
                toast(f.disposition === 'accepted' ? `${data.roll_code} is in stock, grade ${data.grade}` : `${data.roll_code} saved`)
                onSaved()
            }} />
    )
}
