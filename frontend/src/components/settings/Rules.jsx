import API from '../../api'
import { useAction, useData } from '../../utils/useData'
import { Panel } from '../ui/Kit'

const RULES = [
    ['sell_uninspected_grey', 'Sell woven rolls before inspection', 'Off: a roll can be sold only after it passes.'],
    ['allow_concurrent_beam', 'Allow two beams on one loom', 'For looms that take a top and a bottom beam.'],
    ['allow_complete_with_hold_rework', 'Complete an order while rolls are on hold', 'Off: every roll needs a decision first.'],
]

export default function Rules() {
    const [data, error, reload] = useData('/weaving/config')
    const act = useAction(reload)
    return (
        <Panel title="Factory rules">
            {(error || act.error) && <p className="note is-bad" role="alert">{error || act.error}</p>}
            <div style={{ display: 'grid', gap: 18 }}>{data && RULES.map(([key, label, hint]) => (
                <label className="check" key={key}><input type="checkbox" checked={data.config[key]} disabled={act.busy} onChange={(e) => act.run(() => API.put('/weaving/config', { [key]: e.target.checked }), 'Saved')} /><span><strong>{label}</strong><br /><span className="hint">{hint}</span></span></label>
            ))}</div>
        </Panel>
    )
}
