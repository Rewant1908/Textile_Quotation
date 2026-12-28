import { useState } from 'react'
import API from '../../api'
import { go } from '../../utils/route'
import { toast, useData } from '../../utils/useData'
import { num, pct } from '../../utils/format'
import { FormDrawer, Page, Panel, Table } from '../ui/Kit'
import { byId } from '../mill/options'
import { machineSpec, TYPES, typeName } from './options'

function YarnMix({ yarns, options, onChange }) {
    const edit = (i, patch) => onChange(yarns.map((y, n) => (n === i ? { ...y, ...patch } : y)))
    const total = yarns.reduce((s, y) => s + Number(y.share_pct || 0), 0)
    return (
        <div className="repeat">
            <h3>Yarn mix</h3>
            {yarns.map((y, i) => (
                <div key={i}>
                    <select className="control" aria-label="Yarn" required value={y.yarn_spec_id} onChange={(e) => edit(i, { yarn_spec_id: e.target.value })}><option value="">{options.length ? 'Choose yarn…' : 'Add yarn types in kg first'}</option>{options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
                    <span className="with-unit"><input className="control" aria-label="Share" type="number" inputMode="decimal" required min="0.1" max="100" step="any" value={y.share_pct} onChange={(e) => edit(i, { share_pct: e.target.value })} /><span>%</span></span>
                    <span />
                    {yarns.length > 1 && <button type="button" className="button is-quiet is-small" onClick={() => onChange(yarns.filter((_, n) => n !== i))}>Remove</button>}
                </div>
            ))}
            <button type="button" className="button is-small" onClick={() => onChange([...yarns, { yarn_spec_id: '', share_pct: String(Math.max(0, 100 - total)) }])}>Add a yarn</button>
            {Math.abs(total - 100) > 0.01 && <p className="is-late">The shares add up to {num(total)}%. They must come to 100%.</p>}
        </div>
    )
}

export default function Fabrics({ arg, canManage }) {
    const [data, error, reload] = useData('/knitting/fabrics')
    const [specs] = useData('/weaving/yarn-specs')
    const [products] = useData('/products')
    const [rate, setRate] = useState(null)
    const yarnOptions = byId((specs?.rows || []).filter((y) => y.is_active && y.unit === 'kg'), 'yarn_spec_id', (y) => `${y.spec_code} · ${y.yarn_name} ${y.yarn_count}`)
    return (
        <Page title="Knit fabrics" sub="Structure, machine size, stitch length, GSM and yarn mix of each fabric." error={error} actions={canManage && <a className="button is-main" href="#/knitting/fabrics/new">New fabric</a>}>
            <Panel><Table rows={data?.rows} rowKey="fabric_id" empty="No fabrics yet." columns={[
                { key: 'fabric_code', label: 'Code' }, { key: 'fabric_name', label: 'Fabric', text: (f) => `${f.fabric_name} ${typeName(f.structure)}`, render: (f) => <span>{f.fabric_name}<small>{typeName(f.structure)}, {f.fabric_form === 'open' ? 'open width' : 'tubular'}</small></span> },
                { key: 'dia_inches', label: 'Machine', render: machineSpec }, { key: 'yarns', label: 'Yarn', text: (f) => f.yarns.map((y) => y.yarn_name).join(' '), render: (f) => <span>{f.yarns.map((y) => <span key={y.yarn_spec_id} style={{ display: 'block' }}>{pct(y.share_pct)} {y.yarn_name}</span>)}</span> },
                { key: 'gsm', label: 'GSM', num: true, render: (f) => num(f.gsm) }, { key: 'stitch_length_mm', label: 'Stitch, mm', num: true, render: (f) => num(f.stitch_length_mm) }, { key: 'open_width_inches', label: 'Width, in', num: true, render: (f) => num(f.open_width_inches) },
                { key: 'wage_rate', label: 'Rate per kg', num: true, render: (f) => (f.wage_rate === null ? 'Not set' : num(f.wage_rate, 4)) },
                canManage && { key: 'act', label: '', render: (f) => <button type="button" className="button is-small" onClick={() => setRate(f)}>Set rate</button> },
            ].filter(Boolean)} /></Panel>
            {arg === 'new' && canManage && specs && (
                <FormDrawer title="New knit fabric" onClose={() => go('knitting/fabrics')} submit="Save fabric" initial={{ yarns: [{ yarn_spec_id: '', share_pct: '100' }] }} fields={[
                    { name: 'fabric_code', label: 'Code', required: true, max: 50 }, { name: 'fabric_name', label: 'Name', required: true }, { name: 'structure', label: 'Structure', type: 'select', required: true, initial: 'single_jersey', options: TYPES },
                    { name: 'fabric_form', label: 'Form', type: 'select', required: true, initial: 'tubular', options: [['tubular', 'Tubular'], ['open', 'Open width']] },
                    { name: 'dia_inches', label: 'Machine diameter', type: 'number', required: true, unit: 'inches' }, { name: 'gauge', label: 'Machine gauge', type: 'number', step: 1, required: true },
                    { name: 'stitch_length_mm', label: 'Stitch length', type: 'number', required: true, unit: 'mm' }, { name: 'gsm', label: 'GSM', type: 'number', required: true }, { name: 'open_width_inches', label: 'Open width', type: 'number', required: true, unit: 'inches', hint: 'Twice the tube width' },
                    { name: 'loss_pct', label: 'Extra yarn for waste', type: 'number', unit: '%', initial: '2' }, { name: 'wage_rate', label: 'Knitter’s rate', type: 'number', unit: 'per kg' }, { name: 'product_id', label: 'Product in the catalogue', type: 'select', placeholder: 'None', options: byId(Array.isArray(products) ? products : [], 'product_id', 'product_name') },
                ]} extra={(f, set) => <YarnMix yarns={f.yarns} options={yarnOptions} onChange={(yarns) => set({ yarns })} />}
                    onSubmit={async (f) => { await API.post('/knitting/fabrics', f); toast('Fabric saved'); reload() }} />
            )}
            {rate && <FormDrawer title={`Knitter’s rate for ${rate.fabric_code}`} intro="Applies to shifts that are not paid yet." onClose={() => setRate(null)} fields={[{ name: 'wage_rate', label: 'Rate', type: 'number', unit: 'per kg', required: true, initial: rate.wage_rate === null ? '' : Number(rate.wage_rate) }]}
                onSubmit={async (f) => { await API.patch(`/knitting/fabrics/${rate.fabric_id}/rate`, f); toast('Rate saved'); reload() }} />}
        </Page>
    )
}
