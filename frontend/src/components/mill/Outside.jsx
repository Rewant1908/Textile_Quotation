import { useData } from '../../utils/useData'
import { money, qty } from '../../utils/format'
import { Badge, Page, Panel, Table } from '../ui/Kit'

/** Yarn lying with outside weavers or knitters, and what is missing once a job is closed. */
export default function Outside({ department }) {
    const [data, error] = useData(`/mill/outside-work?department=${department}`)
    const who = department === 'weaving' ? 'weaver' : 'knitter'
    return (
        <Page title={`Outside ${who}s`} error={error} sub="Yarn sent, fabric back and what is still with them. When an order is completed, any yarn above the allowed loss shows as short."
            actions={<a className="button is-main" href={`#/${department}/orders/new`}>New order</a>}>
            <Panel>
                <Table rows={data?.rows} rowKey="order_id" empty={`No work is out with ${who}s. Choose “Outside ${who}” when you make an order.`} columns={[
                    { key: 'supplier_name', label: 'Sent to' },
                    { key: 'order_number', label: 'Order', text: (r) => `${r.order_number} ${r.fabric}`, render: (r) => <span><a href={`#/${department}/orders/${r.order_id}`}>{r.order_number}</a><small>{r.fabric}</small></span> },
                    { key: 'received', label: 'Fabric back', num: true, render: (r) => `${qty(r.received, r.unit)} of ${qty(r.planned, r.unit)}` },
                    { key: 'sent', label: 'Yarn sent', num: true, render: (r) => qty(r.sent, 'kg') },
                    { key: 'used', label: 'Used in fabric', num: true, render: (r) => qty(r.used, 'kg') },
                    { key: 'balance', label: 'Balance', num: true, render: (r) => qty(r.balance, 'kg') },
                    { key: 'shortage', label: 'Short', num: true, render: (r) => (r.shortage === null ? '–' : r.shortage > 0 ? <span className="is-late">{qty(r.shortage, 'kg')}</span> : 'None') },
                    { key: 'charge', label: 'Job charge', num: true, render: (r) => money(r.charge) },
                    { key: 'status', label: 'Status', render: (r) => <Badge value={r.status === 'completed' ? 'completed' : 'open'} tone={r.status === 'completed' ? 'good' : 'wait'} /> },
                ]} />
            </Panel>
        </Page>
    )
}
