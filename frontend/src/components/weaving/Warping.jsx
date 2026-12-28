import { useState } from 'react'
import API from '../../api'
import { go } from '../../utils/route'
import { toast, useAction, useData } from '../../utils/useData'
import { day, money, num, qty, today } from '../../utils/format'
import { Badge, FormDrawer, Page, Panel, StageBar, Stats, Table, Tabs } from '../ui/Kit'
import YarnMove from '../mill/YarnMove'
import { byId, plainError } from '../mill/options'

const SIZING = [['own', 'Our own sizing'], ['outside', 'Outside sizing unit'], ['none', 'No sizing needed']]
const STATUS = { planned: 'To warp', warped: 'Warped', ready: 'Beams ready', cancelled: 'Cancelled' }

function NewSet({ onClose }) {
    const [orders] = useData('/mill/weaving-orders')
    const [look] = useData('/mill/lookups')
    if (!orders || !look) return null
    const open = orders.rows.filter((o) => o.made_by === 'own' && ['planned', 'released', 'in_progress', 'partially_produced'].includes(o.status))
    return (
        <FormDrawer title="Plan warping" onClose={onClose} submit="Create warp set"
            fields={[
                { name: 'production_order_id', label: 'Order', type: 'select', required: true, wide: true, none: 'No open order', options: byId(open, 'production_order_id', (o) => `${o.order_number} · ${o.construction_name} · ${qty(o.planned_qty, o.unit)}`) },
                { name: 'beams_planned', label: 'Beams', type: 'number', step: 1, min: 1, required: true, initial: '1' },
                { name: 'meters_per_beam', label: 'Warp on each beam', type: 'number', required: true, unit: 'metres' },
                { name: 'total_ends', label: 'Total ends', type: 'number', step: 1, min: 1, hint: 'Leave empty to use the fabric’s ends' },
                { name: 'sizing', label: 'Sizing', type: 'select', required: true, initial: 'own', options: SIZING },
                { name: 'supplier_id', label: 'Sizing unit', type: 'select', required: true, options: byId(look.suppliers, 'supplier_id', 'supplier_name'), none: 'Add them under Stock, Suppliers', when: (f) => f.sizing === 'outside' },
                { name: 'notes', label: 'Notes', type: 'textarea' },
            ]}
            onSubmit={async (f) => { const { data } = await API.post('/mill/warp-sets', f); toast(`${data.set_number} created`); setTimeout(() => go(`weaving/warping/${data.warp_set_id}`)) }} />
    )
}

function SetDetail({ id }) {
    const [data, error, reload] = useData(`/mill/warp-sets/${id}`)
    const [form, setForm] = useState(null)
    const act = useAction(reload)
    const back = ['weaving/warping', 'Warping and sizing']
    if (!data) return <Page title="Warp set" back={back} error={error} />
    const { set: s, yarn, beams } = data
    const sized = s.sizing !== 'none'
    const used = Number(s.yarn_net)
    return (
        <Page title={s.set_number} back={back} error={act.error} sub={<><a href={`#/weaving/orders/${s.production_order_id}`}>{s.order_number}</a> · {s.construction_name} · {SIZING.find(([k]) => k === s.sizing)[1].toLowerCase()}{s.supplier_name ? `, ${s.supplier_name}` : ''}</>}
            actions={<>
                {['planned', 'warped'].includes(s.status) && <><button type="button" className="button" onClick={() => setForm('return')}>Return yarn</button><button type="button" className={`button ${used ? '' : 'is-main'}`} onClick={() => setForm('issue')}>Issue warp yarn</button></>}
                {s.status === 'planned' && used > 0 && <button type="button" className="button is-main" onClick={() => setForm('warped')}>Record warping</button>}
                {s.status === 'warped' && <button type="button" className="button is-main" onClick={() => setForm('beams')}>{sized ? 'Record sizing and beams' : 'Make beams'}</button>}
                {['planned', 'warped'].includes(s.status) && used === 0 && <button type="button" className="button is-quiet" onClick={() => act.run(() => API.post(`/mill/warp-sets/${id}/cancel`), 'Warp set cancelled')}>Cancel set</button>}
            </>}>
            {s.status !== 'cancelled' && <StageBar current={s.status} steps={[['planned', 'Yarn and warping'], ['warped', sized ? 'Sizing' : 'Beaming'], ['ready', 'Beams ready']]} />}
            <Stats items={[
                { label: 'Total ends', value: num(s.total_ends) }, { label: 'Warp length', value: qty(s.total_meters, 'm'), hint: `${s.beams_planned} × ${num(s.meters_per_beam)} m` },
                { label: 'Yarn it should take', value: s.expected_kg === null ? '–' : qty(s.expected_kg, 'kg'), hint: s.expected_kg === null ? 'Yarn count could not be read' : `${s.warp_yarn}, ${s.yarn_count}` },
                { label: 'Yarn issued', value: qty(used, s.yarn_unit), tone: s.yarn_unit === 'kg' && s.expected_kg && used > s.expected_kg * 1.05 ? 'bad' : '', hint: s.yarn_unit === 'kg' && s.expected_kg && used ? `${num(((used - s.expected_kg) / s.expected_kg) * 100, 1)}% against plan` : undefined },
                { label: 'Waste', value: qty(Number(s.warping_waste_kg) + Number(s.sizing_waste_kg), 'kg') },
                s.status === 'ready' && sized && { label: 'Sizing cost', value: money(Number(s.chemical_cost) + Number(s.sizing_charge)), hint: s.size_pickup_pct ? `${num(s.size_pickup_pct)}% pick-up` : undefined },
            ]} />
            <div className="split">
                <Panel title="Yarn on this set"><Table rows={yarn} rowKey="yarn_lot_id" empty="Issue warp yarn to start." columns={[{ key: 'lot_code', label: 'Lot' }, { key: 'yarn_name', label: 'Yarn' }, { key: 'issued', label: 'Issued', num: true, render: (y) => qty(y.issued, y.unit) }, { key: 'returned', label: 'Returned', num: true, render: (y) => qty(y.returned, y.unit) }]} /></Panel>
                <Panel title="Beams"><Table rows={beams} rowKey="beam_id" empty="Beams appear here after sizing." columns={[{ key: 'beam_code', label: 'Beam' }, { key: 'planned_length', label: 'Warp', num: true, render: (b) => qty(b.planned_length, s.order_unit) }, { key: 'warp_qty_consumed', label: 'Yarn, kg', num: true, render: (b) => num(b.warp_qty_consumed) }, { key: 'status', label: 'Status', render: (b) => <Badge value={b.status} label={{ prepared: 'Ready', in_use: 'On loom', completed: 'Finished' }[b.status]} /> }]} /></Panel>
            </div>
            {(form === 'issue' || form === 'return') && <YarnMove title={form === 'issue' ? 'Issue warp yarn' : 'Return warp yarn'} type={form} specs={[s.warp_yarn_spec_id]} held={yarn} onClose={() => setForm(null)} onSaved={reload} send={(body) => API.post(`/mill/warp-sets/${id}/yarn`, body)} />}
            {form === 'warped' && (
                <FormDrawer title="Record warping" onClose={() => setForm(null)} fields={[
                    { name: 'warped_on', label: 'Date', type: 'date', required: true, initial: today(), max: today() }, { name: 'warped_by', label: 'Warper' }, { name: 'warping_waste_kg', label: 'Waste', type: 'number', unit: 'kg' },
                ]} onSubmit={async (f) => { await API.post(`/mill/warp-sets/${id}/warped`, f); toast('Warping recorded'); reload() }} />
            )}
            {form === 'beams' && (
                <FormDrawer title={sized ? 'Record sizing and beams' : 'Make beams'} onClose={() => setForm(null)} submit="Create beams" initial={{ lengths: Array(s.beams_planned).fill(String(Number(s.meters_per_beam))) }}
                    fields={[
                        { name: 'sized_on', label: 'Date', type: 'date', required: true, initial: today(), max: today() }, { name: 'location', label: 'Beam stand', max: 80 },
                        ...(sized ? [
                            { name: 'size_pickup_pct', label: 'Size pick-up', type: 'number', unit: '%' }, { name: 'sizing_waste_kg', label: 'Waste', type: 'number', unit: 'kg' },
                            { name: 'chemical_cost', label: 'Size chemicals cost', type: 'number' }, { name: 'sizing_charge', label: s.sizing === 'outside' ? 'Sizing unit’s charge' : 'Other sizing cost', type: 'number' },
                        ] : []),
                    ]}
                    extra={(f, set) => (
                        <div className="fields">
                            <h3>Length on each beam</h3>
                            {f.lengths.map((v, i) => (
                                <div className="field" key={i}><label htmlFor={`beam-${i}`}>Beam {i + 1}</label>
                                    <span className="with-unit"><input id={`beam-${i}`} className="control" type="number" inputMode="decimal" min="0" step="any" value={v} onChange={(e) => set({ lengths: f.lengths.map((x, n) => (n === i ? e.target.value : x)) })} /><span>metres</span></span></div>
                            ))}
                            <div className="field is-wide"><button type="button" className="button is-small" onClick={() => set({ lengths: [...f.lengths, ''] })}>Add a beam</button></div>
                        </div>
                    )}
                    onSubmit={async (f) => {
                        const { lengths, ...rest } = f
                        const beam_meters = lengths.filter((v) => Number(v) > 0)
                        if (!beam_meters.length) throw plainError('Enter the length of at least one beam')
                        await API.post(`/mill/warp-sets/${id}/beams`, { ...rest, beam_meters })
                        toast('Beams ready')
                        reload()
                    }} />
            )}
        </Page>
    )
}

export default function Warping({ arg }) {
    const [tab, setTab] = useState('sets')
    const [sets, error] = useData('/mill/warp-sets')
    const [beams] = useData('/weaving/beams')
    if (arg && arg !== 'new') return <SetDetail key={arg} id={arg} />
    return (
        <Page title="Warping and sizing" sub="Warp yarn becomes sized beams here, with the waste and sizing cost charged to the order." error={error} actions={<a className="button is-main" href="#/weaving/warping/new">Plan warping</a>}>
            <Tabs value={tab} onChange={setTab} tabs={[['sets', 'Warp sets'], ['beams', 'Beams']]} />
            {tab === 'sets' && (
                <Panel><Table rows={sets?.rows} rowKey="warp_set_id" onRow={(s) => go(`weaving/warping/${s.warp_set_id}`)} empty={<>No warp sets yet.<br /><a className="button is-main" href="#/weaving/warping/new">Plan warping</a></>}
                    filter={{ key: 'status', label: 'Status', all: 'All sets', options: Object.entries(STATUS) }} columns={[
                        { key: 'set_number', label: 'Set' }, { key: 'order_number', label: 'Order', text: (s) => `${s.order_number} ${s.construction_name}`, render: (s) => <span>{s.order_number}<small>{s.construction_name}</small></span> },
                        { key: 'total_ends', label: 'Ends', num: true, render: (s) => num(s.total_ends) }, { key: 'total_meters', label: 'Warp', num: true, render: (s) => qty(s.total_meters, 'm') },
                        { key: 'yarn_net', label: 'Yarn', num: true, render: (s) => qty(s.yarn_net, s.yarn_unit) }, { key: 'sizing', label: 'Sizing', render: (s) => s.supplier_name || { own: 'Own', none: 'None' }[s.sizing] },
                        { key: 'status', label: 'Status', render: (s) => <Badge value={s.status} label={STATUS[s.status]} /> },
                    ]} /></Panel>
            )}
            {tab === 'beams' && (
                <Panel><Table rows={beams?.rows} rowKey="beam_id" empty="No beams yet." filter={{ key: 'status', label: 'Status', all: 'All beams', options: [['prepared', 'Ready'], ['in_use', 'On loom'], ['completed', 'Finished']] }} columns={[
                    { key: 'beam_code', label: 'Beam' }, { key: 'order_number', label: 'Order', text: (b) => `${b.order_number} ${b.construction_name}`, render: (b) => <span>{b.order_number}<small>{b.construction_name}</small></span> },
                    { key: 'prep_date', label: 'Made', render: (b) => day(b.prep_date) }, { key: 'planned_length', label: 'Warp length', num: true, render: (b) => num(b.planned_length) }, { key: 'actual_length', label: 'Cloth woven', num: true, render: (b) => num(b.actual_length) },
                    { key: 'loom_code', label: 'Loom', render: (b) => b.loom_code || (b.status === 'prepared' ? <a href="#/weaving/looms">Mount it</a> : '–') },
                    { key: 'status', label: 'Status', render: (b) => <Badge value={b.status} label={{ prepared: 'Ready', in_use: 'On loom', completed: 'Finished' }[b.status]} /> },
                ]} /></Panel>
            )}
            {arg === 'new' && <NewSet onClose={() => go('weaving/warping')} />}
        </Page>
    )
}
