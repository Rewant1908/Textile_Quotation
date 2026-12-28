import { useState } from 'react'
import { useData } from '../../utils/useData'
import { day, pct, qty } from '../../utils/format'
import { Badge, Page, Panel, Table } from '../ui/Kit'
import ShiftForm from '../mill/ShiftForm'
import MachineForm from './MachineForm'
import { machineSpec, typeName } from './options'

const STATES = { running: 'Running', planned: 'Queued', free: 'Free', stopped: 'Stopped', off: 'Not in use' }
const TONE = { running: 'good', planned: 'wait', stopped: 'bad' }

export default function MachineBoard() {
    const [data, error, reload] = useData('/knitting/board')
    const [form, setForm] = useState(null)
    return (
        <Page title="Machine plan" sub="Each machine with its queue, and the day it should be free. Orders only go on a machine with the same diameter and gauge." error={error} actions={<a className="button" href="#/knitting/machine-list">Machine list</a>}>
            {data?.unassigned.length > 0 && (
                <Panel title="Waiting for a machine"><Table rows={data.unassigned} rowKey="knitting_order_id" search={false} columns={[
                    { key: 'order_number', label: 'Order', render: (o) => <a href={`#/knitting/orders/${o.knitting_order_id}`}>{o.order_number}</a> }, { key: 'fabric_name', label: 'Fabric' }, { key: 'dia_inches', label: 'Needs', render: machineSpec },
                    { key: 'due_date', label: 'Due', render: (o) => <span className={o.is_late ? 'is-late' : ''}>{day(o.due_date)}</span> }, { key: 'planned_kg', label: 'Quantity', num: true, render: (o) => qty(o.planned_kg, 'kg') },
                    { key: 'act', label: '', render: (o) => <button type="button" className="button is-small is-main" onClick={() => setForm(['machine', o])}>Choose machine</button> },
                ]} /></Panel>
            )}
            {data && !data.machines.length && <div className="empty">No machines yet.<br /><a className="button is-main" href="#/knitting/machine-list/new">Add a machine</a></div>}
            <div className="machines">
                {data?.machines.map((m) => (
                    <article className="machine" key={m.machine_id}>
                        <header><h3>{m.machine_code}</h3><Badge label={STATES[m.state]} tone={TONE[m.state] || 'plain'} /></header>
                        <p><small>{typeName(m.machine_type)} · {machineSpec(m)} · {m.feeders} feeders</small></p>
                        {m.queue.map((o) => (
                            <p key={o.knitting_order_id}><button type="button" className="link" onClick={() => setForm(['machine', o])} title="Change machine">{o.order_number}</button><br />
                                <small>{o.fabric_name}, {qty(o.left_kg, 'kg')} left, ready {day(o.done_on)}</small>
                                {o.due_date && o.done_on > o.due_date && <small className="is-late"> after its due date, {day(o.due_date)}</small>}</p>
                        ))}
                        <dl><div><dt>Free on</dt><dd>{m.queue.length ? day(m.free_on) : 'Now'}</dd></div><div><dt>Efficiency, 7 days</dt><dd>{pct(m.efficiency_7d)}</dd></div></dl>
                        <div className="page-actions">
                            {m.queue.length > 0 && m.state !== 'stopped' && <button type="button" className="button is-small is-main" onClick={() => setForm(['shift', m])}>Log shift</button>}
                            {m.state === 'stopped' && <a className="button is-small is-main" href="#/knitting/upkeep">Finish job</a>}
                        </div>
                    </article>
                ))}
            </div>
            {form?.[0] === 'machine' && <MachineForm order={form[1]} onClose={() => setForm(null)} onSaved={reload} />}
            {form?.[0] === 'shift' && <ShiftForm department="knitting" orderId={form[1].queue[0].knitting_order_id} machineId={form[1].machine_id} onClose={() => setForm(null)} onSaved={reload} />}
        </Page>
    )
}
