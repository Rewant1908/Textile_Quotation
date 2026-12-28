import { useState } from 'react'
import API from '../../api'
import { toast, useData } from '../../utils/useData'
import { day, minutes, money } from '../../utils/format'
import { Badge, FormDrawer, Page, Panel, Table } from '../ui/Kit'
import { byId, JOBS } from './options'

/** Breakdowns, servicing and part changes. */
export default function Upkeep({ department }) {
    const weaving = department === 'weaving'
    const [data, error, reload] = useData(`/mill/upkeep?type=${weaving ? 'loom' : 'knitting'}`)
    const [form, setForm] = useState(null)
    const noun = weaving ? 'Loom' : 'Machine'
    return (
        <Page title={`${noun} upkeep`} error={error} sub={`A ${noun.toLowerCase()} with an open job is marked stopped until you finish the job.`}
            actions={<button type="button" className="button is-main" onClick={() => setForm({ start: true })}>Report a job</button>}>
            <Panel title="Service due">
                <Table rows={data?.machines} rowKey="machine_id" empty={`Add ${weaving ? 'looms' : 'machines'} first.`} columns={[
                    { key: 'machine_code', label: noun },
                    { key: 'last_service', label: 'Last service', render: (r) => day(r.last_service) },
                    { key: 'days_left', label: 'Next service', render: (r) => (r.days_left === null
                        ? 'No interval set'
                        : r.days_left < 0 ? <span className="is-late">{-r.days_left} days late</span> : `${day(r.next_service)}, in ${r.days_left} days`) },
                    { key: 'breakdowns', label: 'Breakdowns in 90 days', num: true },
                    { key: 'act', label: '', render: (r) => r.status === 'active' && <button type="button" className="button is-small" onClick={() => setForm({ start: true, machine: r.machine_id, kind: 'service' })}>Start service</button> },
                ]} />
            </Panel>
            <Panel title="Jobs">
                <Table rows={data?.jobs} rowKey="job_id" empty="No jobs in the last 90 days." columns={[
                    { key: 'machine_code', label: noun },
                    { key: 'kind', label: 'Work', render: (r) => JOBS[r.kind] },
                    { key: 'started_at', label: 'Started', render: (r) => day(r.started_at) },
                    { key: 'minutes', label: 'Took', num: true, render: (r) => minutes(r.minutes) },
                    { key: 'done_by', label: 'Done by' },
                    { key: 'cost', label: 'Cost', num: true, render: (r) => money(r.cost) },
                    { key: 'notes', label: 'Notes' },
                    { key: 'act', label: '', render: (r) => (r.finished_at ? <Badge label="Done" tone="good" /> : <button type="button" className="button is-small" onClick={() => setForm(r)}>Finish</button>) },
                ]} />
            </Panel>
            {form?.start && (
                <FormDrawer title="Report a job" onClose={() => setForm(null)} submit="Start" initial={{ machine_id: form.machine ? String(form.machine) : '', kind: form.kind || 'breakdown' }}
                    fields={[
                        { name: 'machine_id', label: noun, type: 'select', required: true, options: byId(data.machines.filter((m) => m.status === 'active'), 'machine_id', 'machine_code') },
                        { name: 'kind', label: 'Work', type: 'select', required: true, initial: 'breakdown', options: data.kinds.map((k) => [k, JOBS[k]]) },
                        { name: 'done_by', label: 'Mechanic' }, { name: 'notes', label: 'What happened', type: 'textarea' },
                    ]}
                    onSubmit={async (f) => { await API.post('/mill/upkeep', { ...f, machine_type: weaving ? 'loom' : 'knitting' }); toast('Job started'); reload() }} />
            )}
            {form?.job_id && (
                <FormDrawer title={`Finish ${form.machine_code}`} onClose={() => setForm(null)} submit="Finish job"
                    fields={[
                        { name: 'cost', label: 'Parts and repair cost', type: 'number' },
                        ...(form.kind.endsWith('_change') ? [{ name: 'parts_qty', label: 'How many changed', type: 'number', step: 1 }] : []),
                        { name: 'done_by', label: 'Mechanic', initial: form.done_by || '' }, { name: 'notes', label: 'Notes', type: 'textarea', initial: form.notes || '' },
                    ]}
                    onSubmit={async (f) => { await API.post(`/mill/upkeep/${form.job_id}/finish`, f); toast('Job finished'); reload() }} />
            )}
        </Page>
    )
}
