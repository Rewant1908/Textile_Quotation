import { useState } from 'react'
import API from '../../api'
import { go } from '../../utils/route'
import { toast, useAction, useData } from '../../utils/useData'
import { day, money, newKey, num, qty, today, words } from '../../utils/format'
import { Badge, FormDrawer, Page, Panel, Stats, Table } from '../ui/Kit'
import { byId } from '../mill/options'

function Trace({ lot, canManage, onClose, onSaved }) {
    const [data] = useData(`/weaving/yarn-lots/${lot.yarn_lot_id}/traceability`)
    const [moves] = useData(`/weaving/yarn-movements?yarn_lot_id=${lot.yarn_lot_id}`)
    const [form, setForm] = useState(false)
    const act = useAction(onSaved)
    return (
        <Page title={`Lot ${lot.lot_code}`} back={['yarn/stock', 'Yarn stock']} sub={`${lot.yarn_name}, ${lot.yarn_count || lot.spec_code}`} error={act.error}
            actions={<>
                <select className="control" style={{ width: 'auto' }} aria-label="Quality" value={lot.quality_status} disabled={act.busy} onChange={(e) => act.run(() => API.patch(`/weaving/yarn-lots/${lot.yarn_lot_id}/quality`, { quality_status: e.target.value }), 'Quality saved')}>
                    <option value="approved">Approved</option><option value="quarantine">On hold</option><option value="rejected">Rejected</option>
                </select>
                {canManage && <button type="button" className="button" onClick={() => setForm(true)}>Adjust stock</button>}
            </>}>
            <Stats items={[{ label: 'In stock', value: qty(lot.available_qty, lot.unit) }, { label: 'Received', value: qty(lot.received_qty, lot.unit), hint: day(lot.receipt_date) }, { label: 'Price', value: money(lot.unit_cost) }, { label: 'Rolls made from it', value: data?.rolls?.length ?? data?.grey_rolls?.length ?? '–' }]} />
            <Panel title="Where it went">
                <Table rows={moves?.rows} rowKey="movement_id" empty="No movements yet." columns={[
                    { key: 'created_at', label: 'Date', render: (m) => day(m.created_at) }, { key: 'movement_type', label: 'Movement', render: (m) => words(m.movement_type) },
                    { key: 'job', label: 'Job', text: (m) => m.set_number || m.order_number || '', render: (m) => [m.order_number, m.set_number].filter(Boolean).join(', ') || m.reason || '–' }, { key: 'quantity', label: 'Quantity', num: true, render: (m) => qty(m.quantity, m.unit) }, { key: 'actor_username', label: 'By' },
                ]} />
            </Panel>
            <p><button type="button" className="button" onClick={onClose}>Back to yarn stock</button></p>
            {form && (
                <FormDrawer title={`Adjust ${lot.lot_code}`} onClose={() => setForm(false)} intro={`The books say ${qty(lot.available_qty, lot.unit)}.`} fields={[
                    { name: 'counted', label: 'You counted', type: 'number', required: true, unit: lot.unit }, { name: 'reason', label: 'Reason', required: true, wide: true, max: 300 },
                ]} onSubmit={async (f) => { await API.post('/weaving/yarn/adjust', { yarn_lot_id: lot.yarn_lot_id, quantity_delta: Number((f.counted - lot.available_qty).toFixed(3)), reason: f.reason, idempotency_key: newKey() }); toast('Stock adjusted'); onSaved() }} />
            )}
        </Page>
    )
}

export default function YarnStock({ arg, canManage }) {
    const [data, error, reload] = useData('/weaving/yarn-lots')
    const [yarns] = useData('/weaving/yarn-specs')
    const [look] = useData('/mill/lookups')
    const lot = data?.rows.find((l) => String(l.yarn_lot_id) === arg)
    if (lot) return <Trace lot={lot} canManage={canManage} onClose={() => go('yarn/stock')} onSaved={reload} />
    const types = (yarns?.rows || []).filter((y) => y.is_active)
    return (
        <Page title="Yarn stock" sub="Every lot you hold. Weaving and knitting both draw from here." error={error} actions={<a className="button is-main" href="#/yarn/stock/new">Receive yarn</a>}>
            <Panel>
                <Table rows={data?.rows} rowKey="yarn_lot_id" onRow={(l) => go(`yarn/stock/${l.yarn_lot_id}`)} empty="No yarn received yet."
                    filter={{ key: 'quality_status', label: 'Quality', all: 'All lots', options: [['approved', 'Approved'], ['quarantine', 'On hold'], ['rejected', 'Rejected']] }} columns={[
                        { key: 'lot_code', label: 'Lot' }, { key: 'yarn_name', label: 'Yarn', text: (l) => `${l.yarn_name} ${l.spec_code}`, render: (l) => <span>{l.yarn_name}<small>{l.spec_code}</small></span> },
                        { key: 'supplier_name', label: 'Supplier' }, { key: 'receipt_date', label: 'Received', render: (l) => day(l.receipt_date) }, { key: 'warehouse_location', label: 'Place' },
                        { key: 'available_qty', label: 'In stock', num: true, render: (l) => qty(l.available_qty, l.unit) }, { key: 'unit_cost', label: 'Price', num: true, render: (l) => (l.unit_cost === null ? <span className="is-late">Missing</span> : money(l.unit_cost)) },
                        { key: 'value', label: 'Value', num: true, render: (l) => (l.unit_cost === null ? '–' : num(l.available_qty * l.unit_cost, 0)) }, { key: 'quality_status', label: 'Quality', render: (l) => <Badge value={l.quality_status} label={{ quarantine: 'On hold' }[l.quality_status]} /> },
                    ]} />
            </Panel>
            {arg === 'new' && yarns && look && (
                <FormDrawer title="Receive yarn" onClose={() => go('yarn/stock')} submit="Save lot" initial={{ key: newKey() }}
                    fields={[
                        { name: 'yarn_spec_id', label: 'Yarn', type: 'select', required: true, wide: true, none: 'Add yarn types first', options: byId(types, 'yarn_spec_id', (y) => `${y.spec_code} · ${y.yarn_name} · ${y.yarn_count}`) },
                        { name: 'lot_code', label: 'Lot number', required: true, max: 60 }, { name: 'received_qty', label: 'Quantity', type: 'number', required: true, unit: (f) => types.find((y) => String(y.yarn_spec_id) === f.yarn_spec_id)?.unit || 'kg' },
                        { name: 'unit_cost', label: 'Price per unit', type: 'number', required: true }, { name: 'supplier_id', label: 'Supplier', type: 'select', options: byId(look.suppliers, 'supplier_id', 'supplier_name') },
                        { name: 'receipt_date', label: 'Date', type: 'date', required: true, initial: today(), max: today() }, { name: 'warehouse_location', label: 'Place', max: 80 },
                        { name: 'quality_status', label: 'Quality', type: 'select', required: true, initial: 'approved', options: [['approved', 'Approved'], ['quarantine', 'Hold for checking']] },
                    ]}
                    onSubmit={async ({ key, ...f }) => { await API.post('/weaving/yarn-lots', { ...f, idempotency_key: key }); toast('Yarn received'); reload() }} />
            )}
        </Page>
    )
}
