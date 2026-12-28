import API from '../../api'
import { newKey, qty } from '../../utils/format'
import { toast, useData } from '../../utils/useData'
import { FormDrawer } from '../ui/Kit'
import { byId } from './options'

/**
 * Issue yarn to a job, or take it back. `held` lists lots already on the job (needed for returns).
 * `send(body)` posts it; specs limits which yarns are offered.
 */
export default function YarnMove({ title, type, specs, held = [], send, onClose, onSaved, guardMixing }) {
    const [data] = useData('/weaving/yarn-lots')
    if (!data) return null
    const issue = type === 'issue'
    const lots = issue
        ? data.rows.filter((l) => specs.includes(l.yarn_spec_id) && l.quality_status === 'approved' && Number(l.available_qty) > 0).map((l) => ({ ...l, left: l.available_qty }))
        : held.filter((l) => Number(l.net) > 0).map((l) => ({ ...l, left: l.net }))
    const unit = (f) => lots.find((l) => String(l.yarn_lot_id) === f.yarn_lot_id)?.unit || 'kg'
    const mixes = (f) => {
        const lot = lots.find((l) => String(l.yarn_lot_id) === f.yarn_lot_id)
        return issue && guardMixing && lot && held.find((h) => h.yarn_spec_id === lot.yarn_spec_id && h.yarn_lot_id !== lot.yarn_lot_id && Number(h.net) > 0)
    }
    return (
        <FormDrawer title={title} onClose={onClose} submit={issue ? 'Issue yarn' : 'Take back'} initial={{ key: newKey() }}
            fields={[
                { name: 'yarn_lot_id', label: 'Yarn lot', type: 'select', required: true, wide: true, none: issue ? 'No approved stock of this yarn' : 'No yarn on this job', options: byId(lots, 'yarn_lot_id', (l) => `${l.lot_code} · ${l.yarn_name} · ${qty(l.left, l.unit)}`) },
                { name: 'quantity', label: 'Quantity', type: 'number', required: true, unit },
                ...(issue && guardMixing ? [{ name: 'mix', label: 'This order already uses another lot', type: 'select', required: true, wide: true, options: [['no', 'Do not mix lots'], ['yes', 'Mix the lots anyway']], hint: (f) => `Lot ${mixes(f)?.lot_code} is already on it. Two lots side by side can show as bars in the fabric.`, when: (f) => Boolean(mixes(f)) }] : []),
            ]}
            onSubmit={async (f) => {
                await send({ type, yarn_lot_id: Number(f.yarn_lot_id), quantity: f.quantity, idempotency_key: f.key, ...(f.mix === 'yes' ? { allow_mixed_lot: true } : {}) }, API)
                toast(issue ? 'Yarn issued' : 'Yarn returned')
                onSaved()
            }} />
    )
}
