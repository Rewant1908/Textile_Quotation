import { useState } from 'react'
import API from '../../api'
import { toast, useData } from '../../utils/useData'
import { Badge, FormDrawer, Page, Panel, Table } from '../ui/Kit'

export default function Workers({ department, canManage }) {
    const [data, error, reload] = useData(`/mill/workers?department=${department}`)
    const [form, setForm] = useState(null)
    const people = department === 'weaving' ? 'Weavers' : 'Knitters'
    return (
        <Page title={people} sub="Choosing people from this list keeps wages and reports under one name each." error={error}
            actions={canManage && <button type="button" className="button is-main" onClick={() => setForm({})}>Add a person</button>}>
            <Panel>
                <Table rows={data?.rows} rowKey="worker_id" empty="Nobody added yet." onRow={canManage ? setForm : undefined} columns={[
                    { key: 'worker_name', label: 'Name' }, { key: 'phone', label: 'Phone' },
                    { key: 'department', label: 'Works in', render: (r) => ({ weaving: 'Weaving', knitting: 'Knitting', both: 'Both' }[r.department]) },
                    { key: 'is_active', label: 'Status', render: (r) => <Badge label={r.is_active ? 'Working' : 'Left'} tone={r.is_active ? 'good' : 'plain'} /> },
                ]} />
            </Panel>
            {form && (
                <FormDrawer title={form.worker_id ? form.worker_name : 'Add a person'} onClose={() => setForm(null)}
                    initial={form.worker_id ? { ...form, phone: form.phone || '', is_active: form.is_active ? 'yes' : 'no' } : {}}
                    fields={[
                        { name: 'worker_name', label: 'Name', required: true, max: 100 }, { name: 'phone', label: 'Phone', max: 30 },
                        { name: 'department', label: 'Works in', type: 'select', required: true, initial: department, options: [['weaving', 'Weaving'], ['knitting', 'Knitting'], ['both', 'Both']] },
                        { name: 'is_active', label: 'Status', type: 'select', required: true, initial: 'yes', options: [['yes', 'Working'], ['no', 'Left']] },
                    ]}
                    onSubmit={async (f) => {
                        const body = { ...f, is_active: f.is_active === 'yes' }
                        await (form.worker_id ? API.put(`/mill/workers/${form.worker_id}`, body) : API.post('/mill/workers', body))
                        toast('Saved'); reload()
                    }} />
            )}
        </Page>
    )
}
