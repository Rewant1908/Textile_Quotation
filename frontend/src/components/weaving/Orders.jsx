import { useState } from 'react'
import API from '../../api'
import { go } from '../../utils/route'
import { toast, useData } from '../../utils/useData'
import { day, qty } from '../../utils/format'
import { Badge, FormDrawer, Page, Panel, Progress, Table } from '../ui/Kit'
import { byId, outsideFields, PRIORITIES } from '../mill/options'
import OrderDetail from './OrderDetail'

const STATUS = { draft: 'Draft', planned: 'Planned', released: 'Released', in_progress: 'Weaving', partially_produced: 'Weaving', completed: 'Completed', cancelled: 'Cancelled' }

function NewOrder({ onClose }) {
    const [look] = useData('/mill/lookups')
    const [fabrics] = useData('/weaving/constructions')
    if (!look || !fabrics) return null
    const list = fabrics.rows.filter((c) => c.is_active)
    const unit = (f) => (list.find((c) => String(c.construction_id) === f.construction_id)?.output_unit === 'yard' ? 'yards' : 'metres')
    return (
        <FormDrawer title="New weaving order" onClose={onClose} submit="Create order"
            fields={[
                { name: 'construction_id', label: 'Fabric', type: 'select', required: true, wide: true, none: 'Add a fabric first', options: byId(list, 'construction_id', (c) => `${c.construction_code} · ${c.construction_name}${list.filter((x) => x.construction_code === c.construction_code).length > 1 ? ` (version ${c.version})` : ''}`) },
                { name: 'planned_qty', label: 'Quantity', type: 'number', required: true, unit },
                { name: 'due_date', label: 'Due date', type: 'date' },
                ...outsideFields('weaver', (f) => `per ${unit(f).slice(0, -1)}`, look.suppliers),
                { name: 'priority', label: 'Priority', type: 'select', required: true, initial: 'normal', options: PRIORITIES },
                { name: 'customer_id', label: 'Customer', type: 'select', placeholder: 'For stock', none: 'For stock', options: byId(look.customers, 'customer_id', 'customer_name') },
                { name: 'sales_order_id', label: 'Sales order', type: 'select', placeholder: 'None', none: 'None open', options: byId(look.sales_orders, 'order_id', (o) => o.order_number || `#${o.order_id}`) },
                { name: 'target_selling_price', label: 'Selling price', type: 'number', unit: (f) => `per ${unit(f).slice(0, -1)}` },
                { name: 'notes', label: 'Notes', type: 'textarea' },
            ]}
            onSubmit={async (f) => {
                const { data } = await API.post('/weaving/orders', { ...f, status: 'planned' })
                const id = data.order.production_order_id
                // Nothing to prepare in-house for an outside weaver, so the order is ready for yarn at once.
                if (f.made_by === 'outside') await API.post(`/weaving/orders/${id}/transition`, { target_status: 'released' })
                toast(`${data.order.order_number} created`)
                setTimeout(() => go(`weaving/orders/${id}`))
            }} />
    )
}

export default function Orders({ arg, canManage }) {
    const [data, error] = useData('/mill/weaving-orders')
    const [closed, setClosed] = useState(false)
    if (arg && arg !== 'new') return <OrderDetail key={arg} id={arg} canManage={canManage} />
    const amount = (key) => (o) => (Number(o[key]) ? qty(o[key], o.unit) : '–')
    return (
        <Page title="Weaving orders" sub="Each column shows how far the order has got." error={error}
            actions={<><label className="check"><input type="checkbox" checked={closed} onChange={(e) => setClosed(e.target.checked)} /> Show finished</label><a className="button is-main" href="#/weaving/orders/new">New order</a></>}>
            <Panel>
                <Table rows={data?.rows.filter((o) => closed || !['completed', 'cancelled'].includes(o.status))} rowKey="production_order_id" onRow={(o) => go(`weaving/orders/${o.production_order_id}`)}
                    empty={<>No open orders.<br /><a className="button is-main" href="#/weaving/orders/new">New order</a></>}
                    columns={[
                        { key: 'order_number', label: 'Order' },
                        { key: 'construction_name', label: 'Fabric', text: (o) => `${o.construction_name} ${o.construction_code} ${o.customer_name || ''}`, render: (o) => <span>{o.construction_name}<small>{o.customer_name || 'For stock'}</small></span> },
                        { key: 'looms', label: 'Where', text: (o) => o.supplier_name || o.looms || '', render: (o) => (o.made_by === 'outside' ? o.supplier_name : o.looms || 'No loom yet') },
                        { key: 'due_date', label: 'Due', text: (o) => o.due_date || '9999', render: (o) => <span className={o.is_late ? 'is-late' : ''}>{day(o.due_date)}{o.is_late ? ', late' : ''}</span> },
                        { key: 'warped', label: 'Warped', num: true, render: amount('warped') },
                        { key: 'beamed', label: 'On beams', num: true, render: amount('beamed') },
                        { key: 'produced_qty', label: 'Woven', num: true, render: (o) => <Progress value={o.produced_qty} of={o.planned_qty} text={`${qty(o.produced_qty, o.unit)} of ${qty(o.planned_qty, o.unit)}`} /> },
                        { key: 'passed', label: 'Passed', num: true, render: amount('passed') },
                        { key: 'sold', label: 'Sold', num: true, render: amount('sold') },
                        { key: 'status', label: 'Status', render: (o) => <Badge value={o.status} label={STATUS[o.status]} /> },
                    ]} />
            </Panel>
            {arg === 'new' && <NewOrder onClose={() => go('weaving/orders')} />}
        </Page>
    )
}
