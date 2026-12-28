import { useState } from 'react'
import API from '../../api'
import { toast, useAction, useData } from '../../utils/useData'
import { day, minutes, num, pct, qty, today } from '../../utils/format'
import { Badge, FormDrawer, Page, Panel, Period, Table } from '../ui/Kit'
import { REASONS } from './options'
import ShiftForm from './ShiftForm'

export default function Shifts({ department, arg, canManage }) {
    const weaving = department === 'weaving'
    const [range, setRange] = useState({ from: today(13), to: today() })
    const [data, error, reload] = useData(`/mill/shifts?department=${department}&from=${range.from}&to=${range.to}`)
    const [form, setForm] = useState(arg === 'new' ? 'new' : null)
    const remove = useAction(reload)
    return (
        <Page title="Shift log" sub={weaving ? 'What each loom made, who ran it and why it stopped.' : 'What each machine knitted, who ran it and why it stopped.'} error={error || remove.error}
            actions={<><Period value={range} onChange={setRange} /><button type="button" className="button is-main" onClick={() => setForm('new')}>Log a shift</button></>}>
            <Panel>
                <Table rows={data?.rows} rowKey="id" empty="No shifts logged in these dates."
                    columns={[
                        { key: 'report_date', label: 'Date', render: (r) => <>{day(r.report_date)}, {r.shift_name}{r.entry_type === 'correction' && <> <Badge label="Correction" tone="wait" /></>}</> },
                        { key: 'machine_code', label: weaving ? 'Loom' : 'Machine' },
                        { key: 'operator_name', label: weaving ? 'Weaver' : 'Knitter' },
                        { key: 'order_number', label: 'Order', text: (r) => `${r.order_number} ${r.fabric}`, render: (r) => <span><a href={`#/${department}/orders/${r.order_id}`}>{r.order_number}</a><small>{r.fabric}</small></span> },
                        { key: 'produced_qty', label: 'Made', num: true, render: (r) => qty(r.produced_qty, r.unit) },
                        { key: 'efficiency_pct', label: 'Efficiency', num: true, render: (r) => pct(r.efficiency_pct) },
                        { key: 'downtime_minutes', label: 'Stopped', num: true, render: (r) => <span>{minutes(r.downtime_minutes)}{r.stops.length > 0 && <small>{r.stops.map((s) => `${REASONS[s.reason]} ${s.minutes ? `${s.minutes} min` : `×${s.stop_count}`}`).join(', ')}</small>}</span> },
                        { key: 'waste_qty', label: 'Waste', num: true, render: (r) => num(r.waste_qty) },
                        { key: 'act', label: '', render: (r) => (r.wage_run_id
                            ? <Badge label="Paid" tone="good" />
                            : weaving
                                ? r.entry_type === 'production' && <button type="button" className="button is-small" onClick={() => setForm(r)}>Correct</button>
                                : canManage && <button type="button" className="button is-small" disabled={remove.busy}
                                    onClick={() => window.confirm(`Delete ${r.machine_code}, shift ${r.shift_name} on ${day(r.report_date)}?`) && remove.run(() => API.delete(`/knitting/shifts/${r.id}`), 'Shift deleted')}>Delete</button>) },
                    ]} />
            </Panel>
            {form === 'new' && <ShiftForm department={department} onClose={() => setForm(null)} onSaved={reload} />}
            {form?.id && (
                <FormDrawer title={`Correct ${form.machine_code}, shift ${form.shift_name}`} onClose={() => setForm(null)} submit="Save correction"
                    intro={`Logged as ${qty(form.produced_qty, form.unit)}. The first entry stays on record; this adds a correction next to it.`}
                    fields={[{ name: 'right', label: 'It should have been', type: 'number', required: true, unit: form.unit === 'yard' ? 'yards' : 'metres', initial: Number(form.produced_qty) }, { name: 'notes', label: 'Reason', required: true, wide: true }]}
                    onSubmit={async (f) => {
                        await API.post('/weaving/shifts', {
                            entry_type: 'correction', corrects_entry_id: form.id, production_order_id: form.order_id, loom_id: form.machine_id, report_date: form.report_date,
                            shift_name: form.shift_name, shift_minutes: form.shift_minutes, operator_name: form.operator_name, produced_qty: Number((f.right - form.produced_qty).toFixed(2)), notes: f.notes,
                        })
                        toast('Correction saved')
                        reload()
                    }} />
            )}
        </Page>
    )
}
