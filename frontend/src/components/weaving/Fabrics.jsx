import { useEffect, useState } from 'react'
import API from '../../api'
import { toast, useData } from '../../utils/useData'
import { go } from '../../utils/route'
import { errorText, money, num, today } from '../../utils/format'
import { Badge, FormDrawer, Page, Panel, Table } from '../ui/Kit'
import { byId } from '../mill/options'

const WEAVES = ['Plain', 'Twill', 'Satin', 'Dobby', 'Jacquard', 'Oxford', 'Canvas', 'Poplin'].map((w) => [w, w])
const NEEDS = ['warp_yarn_spec_id', 'weft_yarn_spec_id', 'epi', 'ppi', 'target_width_inches']

/** Works out ends, yarn per metre, GSM and loom output from the construction, and fills the form with one click. */
function Calculator({ form, set }) {
    const [state, setState] = useState({ key: '', spec: null, error: '' })
    const body = Object.fromEntries([...NEEDS, 'warp_crimp_pct', 'weft_crimp_pct', 'total_ends'].map((k) => [k, form[k]]))
    body.rpm = form.calc_rpm
    const key = NEEDS.every((k) => Number(form[k]) > 0) ? JSON.stringify(body) : ''
    useEffect(() => {
        if (!key) return
        const timer = setTimeout(() => API.post('/mill/calculate/woven', JSON.parse(key)).then((r) => setState({ key, spec: r.data.spec, error: '' })).catch((e) => setState({ key, spec: null, error: errorText(e) })), 300)
        return () => clearTimeout(timer)
    }, [key])
    if (!key) return <p className="hint">Fill in both yarns, ends, picks and width to see the yarn use and GSM.</p>
    if (state.key !== key) return <p className="hint">Working it out…</p>
    if (state.error) return <p className="note">{state.error}. Enter the yarn use by hand.</p>
    const s = state.spec
    return (
        <div className="repeat">
            <h3>Worked out from the construction</h3>
            <dl className="result">
                <div><dt>Total ends</dt><dd>{num(s.total_ends)}</dd></div><div><dt>GSM</dt><dd>{num(s.gsm, 1)}</dd></div>
                <div><dt>Warp per metre</dt><dd>{num(s.warp_kg_per_meter * 1000, 1)} g</dd></div><div><dt>Weft per metre</dt><dd>{num(s.weft_kg_per_meter * 1000, 1)} g</dd></div>
                {s.loom_meters_per_day && <div><dt>One loom a day</dt><dd>{num(s.loom_meters_per_day, 0)} m</dd></div>}
            </dl>
            <button type="button" className="button is-small" onClick={() => {
                const perUnit = form.output_unit === 'yard' ? 0.9144 : 1
                set({ warp_qty_per_output: (s.warp_kg_per_meter * perUnit).toFixed(4), weft_qty_per_output: (s.weft_kg_per_meter * perUnit).toFixed(4), target_gsm: String(s.gsm), total_ends: String(s.total_ends) })
            }}>Use these numbers</button>
        </div>
    )
}

export default function Fabrics({ arg, canManage }) {
    const [data, error, reload] = useData('/weaving/constructions')
    const [yarns] = useData('/weaving/yarn-specs')
    const [look] = useData('/products')
    const [rate, setRate] = useState(null)
    const list = (yarns?.rows || []).filter((y) => y.is_active)
    const yarnOptions = byId(list, 'yarn_spec_id', (y) => `${y.spec_code} · ${y.yarn_count}`)
    const perUnit = (f) => `kg per ${f.output_unit === 'yard' ? 'yard' : 'metre'}`
    return (
        <Page title="Woven fabrics" sub="The construction of each fabric: yarns, ends, picks, width, yarn use and the weaver’s rate." error={error} actions={canManage && <a className="button is-main" href="#/weaving/fabrics/new">New fabric</a>}>
            <Panel>
                <Table rows={data?.rows} rowKey="construction_id" empty="No fabrics yet." columns={[
                    { key: 'construction_code', label: 'Code', render: (c) => `${c.construction_code}${c.version > 1 ? ` v${c.version}` : ''}` },
                    { key: 'construction_name', label: 'Fabric', text: (c) => `${c.construction_name} ${c.weave || ''}`, render: (c) => <span>{c.construction_name}{c.weave && <small>{c.weave}</small>}</span> },
                    { key: 'epi', label: 'Ends × picks', render: (c) => `${num(c.epi)} × ${num(c.ppi)}` }, { key: 'target_width_inches', label: 'Width, in', num: true, render: (c) => num(c.target_width_inches) },
                    { key: 'target_gsm', label: 'GSM', num: true, render: (c) => num(c.target_gsm) }, { key: 'warp_qty_per_output', label: 'Warp, kg', num: true, render: (c) => num(c.warp_qty_per_output, 4) }, { key: 'weft_qty_per_output', label: 'Weft, kg', num: true, render: (c) => num(c.weft_qty_per_output, 4) },
                    { key: 'wage_rate', label: 'Weaver’s rate', num: true, render: (c) => (c.wage_rate === null ? (canManage ? 'Not set' : '–') : `${num(c.wage_rate, 4)} per ${c.wage_basis === 'thousand_picks' ? '1,000 picks' : 'metre'}`) },
                    canManage && { key: 'act', label: '', render: (c) => <button type="button" className="button is-small" onClick={() => setRate(c)}>Set rate</button> },
                ].filter(Boolean)} />
            </Panel>
            {arg === 'new' && canManage && yarns && (
                <FormDrawer title="New woven fabric" onClose={() => go('weaving/fabrics')} submit="Save fabric"
                    fields={[
                        { name: 'construction_code', label: 'Code', required: true, max: 50 }, { name: 'construction_name', label: 'Name', required: true },
                        { name: 'weave', label: 'Weave', type: 'select', options: WEAVES }, { name: 'output_unit', label: 'Measured in', type: 'select', required: true, initial: 'meter', options: [['meter', 'Metres'], ['yard', 'Yards']] },
                        { title: 'Construction' },
                        { name: 'warp_yarn_spec_id', label: 'Warp yarn', type: 'select', required: true, options: yarnOptions, none: 'Add yarn types first' }, { name: 'weft_yarn_spec_id', label: 'Weft yarn', type: 'select', required: true, options: yarnOptions, none: 'Add yarn types first' },
                        { name: 'epi', label: 'Ends per inch', type: 'number', required: true }, { name: 'ppi', label: 'Picks per inch', type: 'number', required: true },
                        { name: 'target_width_inches', label: 'Width', type: 'number', required: true, unit: 'inches' }, { name: 'reed_count', label: 'Reed', type: 'number' },
                        { name: 'warp_crimp_pct', label: 'Warp crimp', type: 'number', unit: '%', initial: '5' }, { name: 'weft_crimp_pct', label: 'Weft crimp', type: 'number', unit: '%', initial: '5' },
                        { name: 'total_ends', label: 'Total ends', type: 'number', step: 1, hint: 'Ends per inch × width, plus selvedge' }, { name: 'calc_rpm', label: 'Loom speed', type: 'number', unit: 'rpm', hint: 'Only used to show daily output' },
                        { title: 'Yarn use and rate' },
                        { name: 'warp_qty_per_output', label: 'Warp yarn', type: 'number', required: true, unit: perUnit }, { name: 'weft_qty_per_output', label: 'Weft yarn', type: 'number', required: true, unit: perUnit },
                        { name: 'shrinkage_allowance_pct', label: 'Extra yarn for waste', type: 'number', unit: '%', initial: '2' }, { name: 'target_gsm', label: 'GSM', type: 'number' },
                        { name: 'wage_basis', label: 'Weaver is paid per', type: 'select', required: true, initial: 'meter', options: [['meter', 'Metre'], ['thousand_picks', '1,000 picks']] }, { name: 'wage_rate', label: 'Rate', type: 'number' },
                        { name: 'product_id', label: 'Product in the catalogue', type: 'select', placeholder: 'None', options: byId(Array.isArray(look) ? look : [], 'product_id', (p) => p.product_name || p.name), wide: true },
                    ]}
                    extra={(form, set) => <Calculator form={form} set={set} />}
                    onSubmit={async (f) => { await API.post('/weaving/constructions', { ...f, effective_date: today() }); toast('Fabric saved'); reload() }} />
            )}
            {rate && (
                <FormDrawer title={`Weaver’s rate for ${rate.construction_code}`} onClose={() => setRate(null)} intro="Applies to shifts that are not paid yet."
                    fields={[{ name: 'wage_basis', label: 'Paid per', type: 'select', required: true, initial: rate.wage_basis, options: [['meter', 'Metre'], ['thousand_picks', '1,000 picks']] }, { name: 'wage_rate', label: 'Rate', type: 'number', required: true, initial: rate.wage_rate === null ? '' : Number(rate.wage_rate) }]}
                    onSubmit={async (f) => { await API.put(`/mill/weaving-rate/${rate.construction_id}`, f); toast(`Rate set to ${money(f.wage_rate)}`); reload() }} />
            )}
            {yarns && !list.length && canManage && <p className="note"><Badge label="First step" tone="wait" /> Add your <a href="#/yarn/types/new">yarn types</a>, then make a fabric from them.</p>}
        </Page>
    )
}
