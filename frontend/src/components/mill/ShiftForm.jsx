import API from '../../api'
import { toast, useData } from '../../utils/useData'
import { today } from '../../utils/format'
import { FormDrawer } from '../ui/Kit'
import { byId, SHIFTS, SHIFT_LENGTHS } from './options'
import StopRows from './StopRows'

/** One shift on one machine, for either department. */
export default function ShiftForm({ department, orderId, machineId, onClose, onSaved }) {
    const weaving = department === 'weaving'
    const [look] = useData('/mill/lookups')
    const [orders] = useData(weaving ? '/mill/weaving-orders' : '/knitting/orders')
    const [machines] = useData(weaving ? '/mill/looms' : '/knitting/machines')
    if (!look || !orders || !machines) return null
    const key = weaving ? 'production_order_id' : 'knitting_order_id'
    const open = orders.rows.filter((o) => o.made_by === 'own' && ['released', 'in_progress', 'partially_produced', 'planned', 'running'].includes(o.status) && !(weaving && o.status === 'planned'))
    const list = machines.rows.filter((m) => m.status === 'active')
    const fits = (f) => {
        const o = open.find((x) => String(x[key]) === String(f.order))
        return weaving || !o ? list : list.filter((m) => Number(m.dia_inches) === Number(o.dia_inches) && m.gauge === o.gauge)
    }
    const machineFor = (order) => {
        const o = open.find((x) => String(x[key]) === String(order))
        return String((weaving ? list.find((m) => m.run?.production_order_id === o?.production_order_id)?.loom_id : o?.machine_id) || '')
    }
    const unitOf = (f) => (weaving ? { yard: 'yards' }[open.find((o) => String(o[key]) === String(f.order))?.unit] || 'metres' : 'kg')
    const workers = look.workers.filter((w) => w.department === department || w.department === 'both')
    return (
        <FormDrawer title="Log a shift" onClose={onClose} submit="Save shift"
            initial={{ order: orderId ? String(orderId) : '', machine: machineId ? String(machineId) : orderId ? machineFor(orderId) : '' }}
            fields={[
                { name: 'order', label: 'Order', type: 'select', required: true, wide: true, none: 'No order is running', options: byId(open, key, (o) => `${o.order_number} · ${o.construction_name || o.fabric_name}`), onPick: (v) => ({ machine: machineFor(v) }) },
                { name: 'machine', label: weaving ? 'Loom' : 'Machine', type: 'select', required: true, options: (f) => byId(fits(f), weaving ? 'loom_id' : 'machine_id', weaving ? 'loom_code' : 'machine_code') },
                workers.length
                    ? { name: 'worker_id', label: weaving ? 'Weaver' : 'Knitter', type: 'select', required: true, options: byId(workers, 'worker_id', 'worker_name') }
                    : { name: 'operator_name', label: weaving ? 'Weaver' : 'Knitter', required: true },
                { name: 'report_date', label: 'Date', type: 'date', required: true, initial: today(), max: today() },
                { name: 'shift_name', label: 'Shift', type: 'select', required: true, initial: 'A', options: SHIFTS },
                { name: 'shift_minutes', label: 'Shift length', type: 'select', required: true, initial: '480', options: SHIFT_LENGTHS },
                { name: 'produced', label: 'Made', type: 'number', required: true, unit: unitOf },
                weaving && { name: 'picks', label: 'Picks on the counter', type: 'number', step: 1, hint: 'Leave empty to work it out from the length' },
                { name: 'waste', label: 'Waste', type: 'number', unit: 'kg' },
                { name: 'notes', label: 'Notes', type: 'textarea' },
            ].filter(Boolean)}
            extra={(form, set) => <StopRows reasons={look.stop_reasons[department]} stops={form.stops} onChange={(stops) => set({ stops })} />}
            onSubmit={async (f) => {
                const shared = { worker_id: f.worker_id, operator_name: f.operator_name, report_date: f.report_date, shift_name: f.shift_name, shift_minutes: f.shift_minutes, stops: f.stops, notes: f.notes }
                const { data } = weaving
                    ? await API.post('/weaving/shifts', { ...shared, production_order_id: f.order, loom_id: f.machine, produced_qty: f.produced, picks: f.picks, waste_qty: f.waste || 0 })
                    : await API.post(`/knitting/orders/${f.order}/shifts`, { ...shared, machine_id: f.machine, produced_kg: f.produced, waste_kg: f.waste })
                const eff = weaving ? data.entry.efficiency_pct : data.efficiency_pct
                toast(eff ? `Shift saved at ${Number(eff)}% efficiency` : 'Shift saved')
                onSaved?.()
            }} />
    )
}
