import { fourPoint } from './options'
import { num } from '../../utils/format'

/** Four-point check. kinds: [{ name, points }]. Shows the score and usual grade as defects are added. */
export default function DefectRows({ kinds, defects = [], onChange, meters, width }) {
    const edit = (i, patch) => onChange(defects.map((d, n) => (n === i ? { ...d, ...patch } : d)))
    const total = defects.reduce((s, d) => s + Number(d.count || 1) * Number(d.points || 1), 0)
    const result = fourPoint(total, meters, width)
    return (
        <>
            <div className="repeat">
                <h3>Defects found</h3>
                {defects.map((d, i) => (
                    <div key={i}>
                        <select className="control" aria-label="Defect" value={d.name} onChange={(e) => edit(i, { name: e.target.value, points: kinds.find((k) => k.name === e.target.value)?.points || 1 })}>
                            {kinds.map((k) => <option key={k.name} value={k.name}>{k.name}</option>)}
                        </select>
                        <input className="control" type="number" inputMode="numeric" min="1" aria-label="How many" placeholder="How many" value={d.count} onChange={(e) => edit(i, { count: e.target.value })} />
                        <select className="control" aria-label="Points each" value={d.points} onChange={(e) => edit(i, { points: Number(e.target.value) })}>
                            {[1, 2, 3, 4].map((p) => <option key={p} value={p}>{p} pt</option>)}
                        </select>
                        <button type="button" className="button is-quiet is-small" onClick={() => onChange(defects.filter((_, n) => n !== i))}>Remove</button>
                    </div>
                ))}
                {kinds.length > 0
                    ? <button type="button" className="button is-small" onClick={() => onChange([...defects, { name: kinds[0].name, count: '1', points: kinds[0].points }])}>Add a defect</button>
                    : <p className="hint">Add defect names under Weaving, Defects first.</p>}
                <p className="hint">Points by length of the fault: 1 up to 3 inches, 2 up to 6, 3 up to 9, 4 above that or for any hole.</p>
            </div>
            {result && (
                <dl className="result">
                    <div><dt>Points</dt><dd>{total}</dd></div>
                    <div><dt>Per 100 sq yd</dt><dd>{num(result.score, 1)}</dd></div>
                    <div><dt>Usual grade</dt><dd>{result.grade}</dd></div>
                </dl>
            )}
        </>
    )
}
