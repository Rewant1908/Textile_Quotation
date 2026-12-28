import { useData } from '../../utils/useData'
import { day, qty, words } from '../../utils/format'
import { Page, Panel, Table } from '../ui/Kit'

export default function YarnMoves() {
    const [data, error] = useData('/weaving/yarn-movements')
    return (
        <Page title="Yarn movements" sub="The latest 250 receipts, issues, returns and adjustments." error={error}>
            <Panel>
                <Table rows={data?.rows} rowKey="movement_id" empty="No yarn has moved yet." filter={{ key: 'movement_type', label: 'Movement', all: 'All movements', options: ['receipt', 'issue', 'return', 'adjustment', 'wastage'].map((m) => [m, words(m)]) }} columns={[
                    { key: 'created_at', label: 'Date', render: (m) => day(m.created_at) }, { key: 'movement_type', label: 'Movement', render: (m) => words(m.movement_type) },
                    { key: 'lot_code', label: 'Lot', text: (m) => `${m.lot_code} ${m.yarn_name}`, render: (m) => <span><a href={`#/yarn/stock/${m.yarn_lot_id}`}>{m.lot_code}</a><small>{m.yarn_name}</small></span> },
                    { key: 'job', label: 'Job', text: (m) => `${m.order_number || ''} ${m.set_number || ''}`, render: (m) => [m.order_number, m.set_number].filter(Boolean).join(', ') || '–' }, { key: 'quantity', label: 'Quantity', num: true, render: (m) => qty(m.quantity, m.unit) }, { key: 'actor_username', label: 'By' },
                ]} />
            </Panel>
        </Page>
    )
}
