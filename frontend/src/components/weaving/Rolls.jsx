import { useState } from 'react'
import { useData } from '../../utils/useData'
import { Page, Panel, Table } from '../ui/Kit'
import RollQr from '../ui/RollQr'
import { InspectForm, RollForm, rollColumns } from './RollForm'

export default function Rolls({ arg }) {
    const [data, error, reload] = useData('/weaving/rolls')
    const [form, setForm] = useState(arg === 'new' ? 'new' : null)
    const [label, setLabel] = useState(null)
    return (
        <Page title="Rolls and inspection" sub="A roll goes into stock for sale only after it passes." error={error} actions={<button type="button" className="button is-main" onClick={() => setForm('new')}>Receive a roll</button>}>
            <Panel>
                <Table rows={data?.rows} rowKey="roll_id" empty="No rolls received yet." onRow={setLabel}
                    filter={{ key: 'inspection_status', label: 'Quality', all: 'All rolls', options: [['uninspected', 'To check'], ['accepted', 'Passed'], ['hold', 'On hold'], ['rejected', 'Rejected']] }}
                    columns={rollColumns({ onInspect: setForm })} />
            </Panel>
            {label && (
                <Panel title={`Label for ${label.roll_code}`} actions={<><button type="button" className="button" onClick={() => window.print()}>Print</button><button type="button" className="button is-quiet" onClick={() => setLabel(null)}>Close</button></>}>
                    <div className="print-area setup-labels"><div><RollQr code={label.roll_code} size={140} /><strong>{label.roll_code}</strong><span>{label.construction_name}</span></div></div>
                </Panel>
            )}
            {form === 'new' && <RollForm onClose={() => setForm(null)} onSaved={reload} />}
            {form?.roll_id && <InspectForm roll={form} onClose={() => setForm(null)} onSaved={reload} />}
        </Page>
    )
}
