import { useState } from 'react'
import API from '../../api'
import { go } from '../../utils/route'
import { toast, useData } from '../../utils/useData'
import { num, pct, words } from '../../utils/format'
import { Badge, FormDrawer, Page, Panel, Table } from '../ui/Kit'

const TYPES = ['rapier', 'airjet', 'waterjet', 'projectile', 'shuttle', 'powerloom'].map((t) => [t, words(t)])

export default function LoomList({ arg, canManage }) {
    const [data, error, reload] = useData('/weaving/looms')
    const [edit, setEdit] = useState(null)
    return (
        <Page title="Looms" error={error} actions={canManage && <a className="button is-main" href="#/weaving/loom-list/new">Add a loom</a>}>
            <Panel>
                <Table rows={data?.rows} rowKey="loom_id" empty="No looms yet." onRow={canManage ? setEdit : undefined} columns={[
                    { key: 'loom_code', label: 'Loom' }, { key: 'loom_name', label: 'Name' }, { key: 'loom_type', label: 'Type', render: (l) => words(l.loom_type) },
                    { key: 'reed_space_inches', label: 'Reed space, in', num: true, render: (l) => num(l.reed_space_inches) }, { key: 'rpm', label: 'RPM', num: true, render: (l) => (l.rpm ? num(l.rpm) : 'Not set') },
                    { key: 'target_efficiency_pct', label: 'Target', num: true, render: (l) => pct(l.target_efficiency_pct) }, { key: 'location', label: 'Shed' },
                    { key: 'status', label: 'Status', render: (l) => <Badge value={l.status} label={{ active: 'In use', maintenance: 'Stopped', inactive: 'Not in use' }[l.status]} tone={l.status === 'inactive' ? 'plain' : undefined} /> },
                ]} />
            </Panel>
            {arg === 'new' && canManage && (
                <FormDrawer title="Add a loom" onClose={() => go('weaving/loom-list')} submit="Save loom"
                    fields={[
                        { name: 'loom_code', label: 'Loom number', required: true, max: 40 }, { name: 'loom_type', label: 'Type', type: 'select', required: true, initial: 'rapier', options: TYPES },
                        { name: 'rpm', label: 'Speed', type: 'number', required: true, unit: 'rpm', hint: 'Needed to work out efficiency' }, { name: 'target_efficiency_pct', label: 'Target efficiency', type: 'number', unit: '%', initial: '85', max: 100 },
                        { name: 'reed_space_inches', label: 'Reed space', type: 'number', unit: 'inches' }, { name: 'service_every_days', label: 'Service every', type: 'number', step: 1, unit: 'days' },
                        { name: 'location', label: 'Shed', max: 80 }, { name: 'loom_name', label: 'Make or name', max: 100 },
                    ]}
                    onSubmit={async (f) => { await API.post('/weaving/looms', { ...f, loom_name: f.loom_name || f.loom_code }); toast('Loom added'); reload() }} />
            )}
            {edit && (
                <FormDrawer title={edit.loom_code} onClose={() => setEdit(null)} fields={[
                    { name: 'status', label: 'Status', type: 'select', required: true, initial: edit.status, options: [['active', 'In use'], ['maintenance', 'Stopped'], ['inactive', 'Not in use']] }, { name: 'location', label: 'Shed', initial: edit.location || '' }, { name: 'notes', label: 'Notes', type: 'textarea', initial: edit.notes || '' },
                ]} onSubmit={async (f) => { await API.patch(`/weaving/looms/${edit.loom_id}`, f); toast('Saved'); reload() }} />
            )}
        </Page>
    )
}
