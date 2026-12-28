import { useState } from 'react'
import API from '../../api'
import { toast, useData } from '../../utils/useData'
import { day, num, pct, qty, within } from '../../utils/format'
import { Badge, FormDrawer, Page, Progress, Stats, Tabs } from '../ui/Kit'
import { byId, JOBS } from '../mill/options'
import ShiftForm from '../mill/ShiftForm'

const STATES = { running: 'Running', needs_beam: 'Needs a beam', stopped: 'Stopped', free: 'Free', off: 'Not in use' }
const TONE = { running: 'good', needs_beam: 'wait', stopped: 'bad' }

function Mount({ loom, onClose, onSaved }) {
    const [beams] = useData('/weaving/beams')
    if (!beams) return null
    // A loom with an order only takes that order's beams; a free loom takes any ready beam.
    const ready = beams.rows.filter((b) => ['prepared', 'assigned'].includes(b.status) && (!b.loom_id || b.loom_id === loom.loom_id) && (!loom.run || b.production_order_id === loom.run.production_order_id))
    return (
        <FormDrawer title={`Mount a beam on ${loom.loom_code}`} onClose={onClose} submit="Mount beam" intro={loom.run?.beam_code ? `Beam ${loom.run.beam_code} will be marked finished.` : undefined}
            fields={[
                { name: 'beam_id', label: 'Beam', type: 'select', required: true, wide: true, none: 'No beam is ready', options: byId(ready, 'beam_id', (b) => `${b.beam_code} · ${b.construction_name} · ${num(b.planned_length)}`) },
                { name: 'kind', label: 'Changeover', type: 'select', required: true, initial: 'knotting', options: [['knotting', 'Knotting, same fabric'], ['gaiting', 'Gaiting, new fabric']] },
                { name: 'minutes', label: 'Time taken', type: 'number', step: 1, unit: 'minutes' }, { name: 'done_by', label: 'Done by' },
            ]}
            onSubmit={async (f) => { await API.post(`/mill/looms/${loom.loom_id}/mount`, f); toast('Beam mounted'); onSaved() }} />
    )
}

export default function LoomBoard() {
    const [data, error, reload] = useData('/mill/looms')
    const [show, setShow] = useState('')
    const [form, setForm] = useState(null)
    const all = data?.rows || []
    const count = (s) => all.filter((l) => l.state === s).length
    return (
        <Page title="Loom shed" sub="What every loom is doing now, and when its beam runs out." error={error} actions={<a className="button" href="#/weaving/loom-list">Loom list</a>}>
            <Stats items={Object.entries(STATES).filter(([s]) => s !== 'off' || count(s)).map(([s, label]) => ({ label, value: count(s), tone: s === 'stopped' && count(s) ? 'bad' : '' }))} />
            <Tabs value={show} onChange={setShow} tabs={[['', 'All looms'], ...Object.entries(STATES).filter(([s]) => count(s))]} />
            {data && !all.length && <div className="empty">No looms yet.<br /><a className="button is-main" href="#/weaving/loom-list/new">Add a loom</a></div>}
            <div className="machines">
                {all.filter((l) => !show || l.state === show).map((l) => (
                    <article className="machine" key={l.loom_id}>
                        <header><h3>{l.loom_code}</h3><Badge label={l.job ? JOBS[l.job.kind] : STATES[l.state]} tone={TONE[l.state] || 'plain'} /></header>
                        {l.run ? (
                            <>
                                <p><a href={`#/weaving/orders/${l.run.production_order_id}`}>{l.run.order_number}</a><br /><small>{l.run.construction_name}</small></p>
                                {l.run.beam_id && <Progress value={l.beam_cloth_meters - l.meters_left} of={l.beam_cloth_meters} text={`${qty(l.meters_left, 'm')} left on ${l.run.beam_code}`} />}
                                <dl>
                                    <div><dt>Beam ends</dt><dd className={within(l.beam_out_on, 3) ? 'is-late' : ''}>{day(l.beam_out_on)}</dd></div>
                                    <div><dt>Makes a day</dt><dd>{l.meters_per_day ? qty(l.meters_per_day, 'm') : '–'}</dd></div>
                                    <div><dt>Efficiency, 7 days</dt><dd>{pct(l.efficiency_7d)}</dd></div>
                                    <div><dt>Target</dt><dd>{pct(l.target_efficiency_pct)}</dd></div>
                                </dl>
                            </>
                        ) : <p><small>{[l.loom_type, l.reed_space_inches && `${num(l.reed_space_inches)} in reed`, l.rpm && `${num(l.rpm)} rpm`].filter(Boolean).join(' · ')}</small></p>}
                        <div className="page-actions">
                            {l.state === 'running' && <button type="button" className="button is-small is-main" onClick={() => setForm(['shift', l])}>Log shift</button>}
                            {['running', 'needs_beam', 'free'].includes(l.state) && <button type="button" className={`button is-small ${l.state === 'needs_beam' ? 'is-main' : ''}`} onClick={() => setForm(['mount', l])}>{l.state === 'running' ? 'Next beam' : 'Mount beam'}</button>}
                            {l.state === 'stopped' ? <a className="button is-small is-main" href="#/weaving/upkeep">Finish job</a> : l.state !== 'off' && <button type="button" className="button is-small is-quiet" onClick={() => setForm(['stop', l])}>Breakdown</button>}
                        </div>
                    </article>
                ))}
            </div>
            {form?.[0] === 'mount' && <Mount loom={form[1]} onClose={() => setForm(null)} onSaved={reload} />}
            {form?.[0] === 'shift' && <ShiftForm department="weaving" orderId={form[1].run.production_order_id} machineId={form[1].loom_id} onClose={() => setForm(null)} onSaved={reload} />}
            {form?.[0] === 'stop' && <FormDrawer title={`Breakdown on ${form[1].loom_code}`} onClose={() => setForm(null)} submit="Mark as stopped" fields={[{ name: 'notes', label: 'What happened', type: 'textarea', required: true }, { name: 'done_by', label: 'Mechanic' }]}
                onSubmit={async (f) => { await API.post('/mill/upkeep', { ...f, machine_type: 'loom', machine_id: form[1].loom_id, kind: 'breakdown' }); toast(`${form[1].loom_code} marked as stopped`); reload() }} />}
        </Page>
    )
}
