import { useData } from '../../utils/useData'
import { qty } from '../../utils/format'
import { Page, Panel, Table } from '../ui/Kit'

export default function YarnNeed() {
    const [data, error] = useData('/mill/yarn-need')
    return (
        <Page title="Yarn needed" sub="What open weaving and knitting orders still have to draw, against approved stock." error={error} actions={<a className="button" href="#/yarn/stock/new">Receive yarn</a>}>
            <Panel>
                <Table rows={data?.rows} rowKey="yarn_spec_id" empty="No open order needs more yarn." columns={[
                    { key: 'yarn_name', label: 'Yarn', text: (r) => `${r.yarn_name} ${r.spec_code}`, render: (r) => <span>{r.yarn_name}<small>{r.spec_code}, {r.yarn_count}</small></span> },
                    { key: 'orders', label: 'For', text: (r) => r.orders.map((o) => o.order_number).join(' '), render: (r) => <span>{r.orders.map((o) => <span key={o.order_number} style={{ display: 'block' }}>{o.order_number}: {qty(o.qty, r.unit)}</span>)}</span> },
                    { key: 'needed', label: 'Needed', num: true, render: (r) => qty(r.needed, r.unit) }, { key: 'in_stock', label: 'In stock', num: true, render: (r) => qty(r.in_stock, r.unit) }, { key: 'on_hold', label: 'On hold', num: true, render: (r) => (Number(r.on_hold) ? qty(r.on_hold, r.unit) : '–') },
                    { key: 'short', label: 'To buy', num: true, render: (r) => (r.short > 0 ? <span className="is-late">{qty(r.short, r.unit)}</span> : 'Enough') },
                ]} />
            </Panel>
        </Page>
    )
}
