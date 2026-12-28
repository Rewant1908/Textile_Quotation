import { useState } from 'react'
import API from '../../api'
import { useAction, useData } from '../../utils/useData'
import { day, money, num, today } from '../../utils/format'
import { Page, Panel, Period, Stats, Table } from '../ui/Kit'

const UNIT = { meter: 'm', thousand_picks: 'thousand picks', kg: 'kg' }
const lineColumns = [
    { key: 'worker', label: 'Name' }, { key: 'shifts', label: 'Shifts', num: true },
    { key: 'items', label: 'Work', text: (r) => r.items.map((i) => i.fabric).join(' '), render: (r) => <span>{r.items.map((i) => <span key={i.fabric} style={{ display: 'block' }}>{i.fabric}: {num(i.qty)} {UNIT[i.basis]} × {i.rate === null ? 'no rate' : num(i.rate, 4)}</span>)}</span> },
    { key: 'amount', label: 'Wage', num: true, render: (r) => money(r.amount) },
]

/** Piece wages from the shift log. Posting closes the shifts so nobody is paid twice. */
export default function Wages({ department }) {
    const [range, setRange] = useState({ from: today(6), to: today() })
    const [data, error, reload] = useData(`/mill/wages?department=${department}&from=${range.from}&to=${range.to}`)
    const [opened, setOpened] = useState(null)
    const post = useAction(reload)
    return (
        <Page title={department === 'weaving' ? 'Weaver wages' : 'Knitter wages'} error={error || post.error}
            sub="Worked out from shifts that are not paid yet. Rates are set on each fabric." actions={<Period value={range} onChange={setRange} />}>
            {data?.missing_rate.length > 0 && <p className="note">Set a wage rate first for {data.missing_rate.join(', ')} on the <a href={`#/${department}/fabrics`}>Fabrics</a> page.</p>}
            <Panel title="To pay" actions={data?.lines.length > 0 && (
                <button type="button" className="button is-main" disabled={post.busy || data.missing_rate.length > 0}
                    onClick={() => window.confirm(`Post wages of ${money(data.total)} for ${data.lines.length} people? These shifts are then closed.`)
                        && post.run(() => API.post('/mill/wages', { department, ...range }), 'Wages posted')}>Post {money(data.total)}</button>
            )}>
                <Table rows={data?.lines} rowKey="worker" search={false} empty="No unpaid shifts in these dates." columns={lineColumns} />
            </Panel>
            <Panel title="Posted">
                <Table rows={data?.runs} rowKey="wage_run_id" search={false} empty="No wages posted yet." onRow={(r) => setOpened(opened?.wage_run_id === r.wage_run_id ? null : r)} columns={[
                    { key: 'date_to', label: 'Period', render: (r) => `${day(r.date_from)} to ${day(r.date_to)}` },
                    { key: 'people', label: 'People', num: true, render: (r) => r.lines.length },
                    { key: 'created_by', label: 'Posted by' }, { key: 'total_amount', label: 'Total', num: true, render: (r) => money(r.total_amount) },
                ]} />
            </Panel>
            {opened && (
                <Panel title={`${day(opened.date_from)} to ${day(opened.date_to)}`} actions={<button type="button" className="button" onClick={() => window.print()}>Print</button>}>
                    <Stats items={[{ label: 'Total', value: money(opened.total_amount) }, { label: 'People', value: opened.lines.length }]} />
                    <Table rows={opened.lines} rowKey="worker" search={false} columns={lineColumns} />
                </Panel>
            )}
        </Page>
    )
}
