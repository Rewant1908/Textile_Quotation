import API from '../../api'
import { go } from '../../utils/route'
import { toast, useAction, useData } from '../../utils/useData'
import { words } from '../../utils/format'
import { FormDrawer, Page, Panel, Table } from '../ui/Kit'

export default function Defects({ arg, canManage }) {
    const [data, error, reload] = useData('/weaving/defect-codes')
    const seed = useAction(reload)
    return (
        <Page title="Defects" sub="The faults your checkers pick from when they inspect a woven roll." error={error || seed.error} actions={canManage && <a className="button is-main" href="#/weaving/defects/new">Add a defect</a>}>
            <Panel>
                <Table rows={data?.rows} rowKey="defect_code_id" empty={<>No defects yet.{canManage && <><br /><button type="button" className="button is-main" disabled={seed.busy} onClick={() => seed.run(() => API.post('/weaving/defect-codes/seed-defaults'), 'Common defects added')}>Add the common ones</button></>}</>}
                    columns={[{ key: 'defect_code', label: 'Code' }, { key: 'defect_name', label: 'Defect' }, { key: 'severity', label: 'How serious', render: (d) => words(d.severity) }, { key: 'default_points', label: 'Usual points', num: true }]} />
            </Panel>
            {arg === 'new' && canManage && (
                <FormDrawer title="Add a defect" onClose={() => go('weaving/defects')} fields={[
                    { name: 'defect_code', label: 'Code', required: true, max: 40 }, { name: 'defect_name', label: 'Defect', required: true, max: 100 },
                    { name: 'severity', label: 'How serious', type: 'select', required: true, initial: 'minor', options: [['minor', 'Minor'], ['major', 'Major'], ['critical', 'Critical']] }, { name: 'default_points', label: 'Usual points', type: 'select', required: true, initial: '1', options: ['1', '2', '3', '4'].map((n) => [n, n]) },
                ]} onSubmit={async (f) => { await API.post('/weaving/defect-codes', f); toast('Defect added'); reload() }} />
            )}
        </Page>
    )
}
