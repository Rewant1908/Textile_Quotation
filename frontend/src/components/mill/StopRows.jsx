import { REASONS } from './options'

/** Why the machine stopped this shift: reason, how often, how long. */
export default function StopRows({ reasons, stops = [], onChange }) {
    const edit = (i, patch) => onChange(stops.map((s, n) => (n === i ? { ...s, ...patch } : s)))
    return (
        <div className="repeat">
            <h3>Stops in this shift</h3>
            {stops.map((s, i) => (
                <div key={i}>
                    <select className="control" aria-label="Reason" value={s.reason} onChange={(e) => edit(i, { reason: e.target.value })}>
                        {reasons.map((r) => <option key={r} value={r}>{REASONS[r]}</option>)}
                    </select>
                    <input className="control" type="number" inputMode="numeric" min="1" aria-label="Times" placeholder="Times" value={s.count} onChange={(e) => edit(i, { count: e.target.value })} />
                    <input className="control" type="number" inputMode="numeric" min="0" aria-label="Minutes" placeholder="Minutes" value={s.minutes} onChange={(e) => edit(i, { minutes: e.target.value })} />
                    <button type="button" className="button is-quiet is-small" onClick={() => onChange(stops.filter((_, n) => n !== i))}>Remove</button>
                </div>
            ))}
            <button type="button" className="button is-small" onClick={() => onChange([...stops, { reason: reasons[0], count: '', minutes: '' }])}>Add a stop</button>
        </div>
    )
}
