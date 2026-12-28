import API from '../../api'
import { go } from '../../utils/route'
import { toast, useData } from '../../utils/useData'
import { money, qty } from '../../utils/format'
import { FormDrawer, Page, Panel, Table } from '../ui/Kit'

export default function YarnTypes({ arg, canManage }) {
    const [data, error, reload] = useData('/weaving/yarn-specs')
    return (
        <Page title="Yarn types" error={error} actions={canManage && <a className="button is-main" href="#/yarn/types/new">New yarn type</a>}>
            <Panel>
                <Table rows={data?.rows} rowKey="yarn_spec_id" empty="No yarn types yet." columns={[
                    { key: 'spec_code', label: 'Code' }, { key: 'yarn_name', label: 'Yarn' }, { key: 'yarn_count', label: 'Count', render: (y) => `${y.yarn_count}${y.ply > 1 ? `, ${y.ply} ply` : ''}` }, { key: 'composition', label: 'Made of' },
                    { key: 'approved_available_qty', label: 'In stock', num: true, render: (y) => qty(y.approved_available_qty, y.unit) }, { key: 'standard_cost_per_unit', label: 'Usual price', num: true, render: (y) => money(y.standard_cost_per_unit) },
                ]} />
            </Panel>
            {arg === 'new' && canManage && (
                <FormDrawer title="New yarn type" onClose={() => go('yarn/types')} fields={[
                    { name: 'spec_code', label: 'Code', required: true, max: 40 }, { name: 'yarn_name', label: 'Name', required: true, max: 140 },
                    { name: 'yarn_count', label: 'Count', required: true, max: 40, hint: 'For example 40s, 2/40s, 150D or 20 tex' }, { name: 'ply', label: 'Ply', type: 'number', step: 1, min: 1, required: true, initial: '1', hint: 'Leave at 1 if the count already says 2/40s' },
                    { name: 'composition', label: 'Made of', initial: '100% Cotton', max: 120 }, { name: 'unit', label: 'Counted in', type: 'select', required: true, initial: 'kg', options: [['kg', 'kg'], ['cone', 'Cones'], ['bag', 'Bags'], ['lb', 'Pounds']], hint: 'Knitting needs kg' },
                    { name: 'standard_cost_per_unit', label: 'Usual price', type: 'number' },
                ]} onSubmit={async (f) => { await API.post('/weaving/yarn-specs', f); toast('Yarn type added'); reload() }} />
            )}
        </Page>
    )
}
