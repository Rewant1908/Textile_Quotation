import { useState } from 'react'
import { useData } from '../../utils/useData'
import { day, minutes, num, pct, qty, today } from '../../utils/format'
import { Bars, Page, Panel, Period, Stats, Table, Tabs } from '../ui/Kit'
import { REASONS } from './options'

/** Efficiency by machine, person, fabric, shift or day, and what stopped the machines. */
export default function Report({ department }) {
    const weaving = department === 'weaving'
    const machine = weaving ? 'loom' : 'machine'
    const [range, setRange] = useState({ from: today(29), to: today() })
    const [by, setBy] = useState(machine)
    const [data, error] = useData(`${weaving ? '/mill/weaving-report' : '/knitting/report'}?by=${by}&from=${range.from}&to=${range.to}`)
    const [quality] = useData(weaving ? '/weaving/quality/analytics' : null)
    const sum = (k) => (data?.rows || []).reduce((s, r) => s + Number(r[k] || 0), 0)
    const rated = (data?.rows || []).filter((r) => r.efficiency !== null)
    const weight = rated.reduce((s, r) => s + Number(r.shift_minutes), 0)
    const defects = weaving ? (quality?.by_loom || []).filter((r) => Number(r.total_defects)).map((r) => ({ name: r.loom_code, value: r.total_defects })) : (data?.defects || []).map((d) => ({ name: d.name, value: d.count }))
    return (
        <Page title="Efficiency report" error={error} actions={<Period value={range} onChange={setRange} />}
            sub={weaving ? 'Efficiency is picks made against the picks possible at the loom’s speed for the whole shift.' : 'Efficiency is kg made against what the machine could knit at its speed for the whole shift.'}>
            <Stats items={[
                { label: 'Made', value: qty(sum('produced'), data?.unit || 'm') },
                { label: 'Efficiency', value: weight ? pct(rated.reduce((s, r) => s + Number(r.efficiency) * Number(r.shift_minutes), 0) / weight) : '–' },
                { label: 'Stopped', value: minutes(sum('stopped_minutes')) },
                { label: 'Waste', value: `${num(sum('waste'))} kg` },
            ]} />
            <Tabs value={by} onChange={setBy} tabs={[[machine, weaving ? 'By loom' : 'By machine'], ['worker', weaving ? 'By weaver' : 'By knitter'], ['fabric', 'By fabric'], ['shift', 'By shift'], ['day', 'By day']]} />
            <Panel>
                <Table rows={data?.rows} rowKey="label" search={false} empty="No shifts logged in these dates." columns={[
                    { key: 'label', label: { worker: 'Name', fabric: 'Fabric', shift: 'Shift', day: 'Day' }[by] || (weaving ? 'Loom' : 'Machine'), render: (r) => (by === 'day' ? day(r.label) : r.label) },
                    { key: 'shifts', label: 'Shifts', num: true },
                    { key: 'produced', label: 'Made', num: true, render: (r) => qty(r.produced, data.unit) },
                    { key: 'efficiency', label: 'Efficiency', num: true, render: (r) => pct(r.efficiency) },
                    { key: 'stopped_minutes', label: 'Stopped', num: true, render: (r) => minutes(Number(r.stopped_minutes)) },
                    { key: 'waste', label: 'Waste, kg', num: true, render: (r) => num(r.waste) },
                ]} />
            </Panel>
            <div className="split">
                <Panel title={`Why ${weaving ? 'looms' : 'machines'} stopped`}>
                    {data?.stops.length ? <Bars label="Minutes lost by reason" rows={data.stops.map((s) => ({ name: REASONS[s.reason], value: s.minutes, stops: s.stops }))} format={(v, r) => `${minutes(Number(v))} (${r.stops}×)`} /> : <p className="hint">No stops written down in these dates.</p>}
                </Panel>
                <Panel title={weaving ? 'Defects by loom, all time' : 'Defects found'}>
                    {defects.length ? <Bars label="Defects" rows={defects} format={(v) => num(v)} /> : <p className="hint">No defects recorded.</p>}
                </Panel>
            </div>
        </Page>
    )
}
