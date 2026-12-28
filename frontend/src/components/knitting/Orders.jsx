import { useState } from 'react'
import API from '../../api'
import { go } from '../../utils/route'
import { toast, useData } from '../../utils/useData'
import { day, qty } from '../../utils/format'
import { Badge, FormDrawer, Page, Panel, Progress, Table } from '../ui/Kit'
import { byId, outsideFields, PRIORITIES } from '../mill/options'
import { fits, machineSpec, STATUS } from './options'
import OrderDetail from './OrderDetail'

function NewOrder({ onClose }) {
    const [look] = useData('/mill/lookups')
    const [fabrics] = useData('/knitting/fabrics')
    const [machines] = useData('/knitting/machines')
    if (!look || !fabrics || !machines) return null
    const fabric = (f) => fabrics.rows.find((x) => String(x.fabric_id) === f.fabric_id)
    return (
        <FormDrawer title="New knitting order" onClose={onClose} submit="Create order"
            fields={[
                { name: 'fabric_id', label: 'Fabric', type: 'select', required: true, wide: true, none: 'Add a fabric first', options: byId(fabrics.rows.filter((x) => x.is_active), 'fabric_id', (x) => `${x.fabric_code} · ${x.fabric_name} · ${machineSpec(x)}`), onPick: () => ({ machine_id: '' }) },
                { name: 'planned_kg', label: 'Quantity', type: 'number', required: true, unit: 'kg' }, { name: 'due_date', label: 'Due date', type: 'date' },
                ...outsideFields('knitter', 'per kg', look.suppliers),
                { name: 'machine_id', label: 'Machine', type: 'select', placeholder: 'Decide later', none: 'No machine fits this fabric', options: (f) => byId(fits(machines.rows, fabric(f)), 'machine_id', (m) => `${m.machine_code} · ${machineSpec(m)}`), when: (f) => f.made_by !== 'outside' && f.fabric_id },
                { name: 'priority', label: 'Priority', type: 'select', required: true, initial: 'normal', options: PRIORITIES },
                { name: 'customer_id', label: 'Customer', type: 'select', placeholder: 'For stock', none: 'For stock', options: byId(look.customers, 'customer_id', 'customer_name') },
                { name: 'sales_order_id', label: 'Sales order', type: 'select', placeholder: 'None', none: 'None open', options: byId(look.sales_orders, 'order_id', (o) => o.order_number || `#${o.order_id}`) },
                { name: 'selling_price_per_meter', label: 'Selling price', type: 'number', unit: 'per metre' }, { name: 'notes', label: 'Notes', type: 'textarea' },
            ]}
            onSubmit={async (f) => { const { data } = await API.post('/knitting/orders', f); toast(`${data.order_number} created`); setTimeout(() => go(`knitting/orders/${data.knitting_order_id}`)) }} />
    )
}

export default function Orders({ arg }) {
    const [data, error] = useData('/knitting/orders')
    const [closed, setClosed] = useState(false)
    if (arg && arg !== 'new') return <OrderDetail key={arg} id={arg} />
    return (
        <Page title="Knitting orders" error={error} actions={<><label className="check"><input type="checkbox" checked={closed} onChange={(e) => setClosed(e.target.checked)} /> Show finished</label><a className="button is-main" href="#/knitting/orders/new">New order</a></>}>
            <Panel>
                <Table rows={data?.rows.filter((o) => closed || ['planned', 'running'].includes(o.status))} rowKey="knitting_order_id" onRow={(o) => go(`knitting/orders/${o.knitting_order_id}`)}
                    empty={<>No open orders.<br /><a className="button is-main" href="#/knitting/orders/new">New order</a></>} columns={[
                        { key: 'order_number', label: 'Order' },
                        { key: 'fabric_name', label: 'Fabric', text: (o) => `${o.fabric_name} ${o.fabric_code} ${o.customer_name || ''}`, render: (o) => <span>{o.fabric_name}<small>{o.customer_name || 'For stock'}</small></span> },
                        { key: 'machine_code', label: 'Where', text: (o) => o.supplier_name || o.machine_code || '', render: (o) => o.supplier_name || o.machine_code || 'No machine yet' },
                        { key: 'due_date', label: 'Due', text: (o) => o.due_date || '9999', render: (o) => <span className={o.is_late ? 'is-late' : ''}>{day(o.due_date)}{o.is_late ? ', late' : ''}</span> },
                        { key: 'yarn_kg', label: 'Yarn issued', num: true, render: (o) => qty(o.yarn_kg, 'kg') },
                        { key: 'produced_kg', label: 'Knitted', num: true, render: (o) => <Progress value={o.produced_kg} of={o.planned_kg} text={`${qty(o.produced_kg, 'kg')} of ${qty(o.planned_kg, 'kg')}`} /> },
                        { key: 'passed_kg', label: 'Passed', num: true, render: (o) => qty(o.passed_kg, 'kg') }, { key: 'status', label: 'Status', render: (o) => <Badge value={o.status} label={STATUS[o.status]} /> },
                    ]} />
            </Panel>
            {arg === 'new' && <NewOrder onClose={() => go('knitting/orders')} />}
        </Page>
    )
}
