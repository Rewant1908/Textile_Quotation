import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { errorText, words } from '../../utils/format'

const TONES = {
    good: ['accepted', 'approved', 'active', 'running', 'completed', 'ready', 'available', 'paid', 'in_use'],
    wait: ['planned', 'draft', 'uninspected', 'pending', 'warped', 'prepared', 'assigned', 'needs_beam', 'released', 'quarantine', 'hold', 'rework', 'partially_produced', 'in_progress', 'normal', 'reserved'],
    bad: ['rejected', 'stopped', 'cancelled', 'maintenance', 'urgent', 'high', 'scrapped', 'late', 'damaged'],
}
export function Badge({ value, label, tone }) {
    const t = tone || Object.keys(TONES).find((k) => TONES[k].includes(value)) || 'plain'
    return <span className={`badge2 is-${t}`}>{label || words(value)}</span>
}

export function Page({ title, sub, actions, back, error, children }) {
    return (
        <div className="page">
            <header className="page-head">
                <div>
                    {back && <a className="page-back" href={`#/${back[0]}`}>‹ {back[1]}</a>}
                    <h1>{title}</h1>
                    {sub && <p>{sub}</p>}
                </div>
                {actions && <div className="page-actions">{actions}</div>}
            </header>
            {error && <p className="note is-bad" role="alert">{error}</p>}
            {children}
        </div>
    )
}

export function Panel({ title, actions, children, flush }) {
    return (
        <section className={`panel ${flush ? 'is-flush' : ''}`}>
            {(title || actions) && <header><h2>{title}</h2>{actions && <div className="page-actions">{actions}</div>}</header>}
            {children}
        </section>
    )
}

export function Stats({ items }) {
    return (
        <dl className="stats">
            {items.filter(Boolean).map((s) => (
                <div key={s.label} className={s.tone ? `is-${s.tone}` : ''}>
                    <dt>{s.label}</dt><dd>{s.href ? <a href={`#/${s.href}`}>{s.value}</a> : s.value}</dd>{s.hint && <small>{s.hint}</small>}
                </div>
            ))}
        </dl>
    )
}

/** Progress of one number towards another, with the numbers written out. */
export function Progress({ value, of, text }) {
    const share = Number(of) > 0 ? Math.min(100, (Number(value) / Number(of)) * 100) : 0
    return <span className="progress"><span>{text}</span><i style={{ '--share': `${share}%` }} /></span>
}

export function StageBar({ steps, current }) {
    const at = steps.findIndex(([code]) => code === current)
    return (
        <ol className="stagebar" aria-label="Progress">
            {steps.map(([code, label], i) => (
                <li key={code} className={i < at ? 'past' : i === at ? 'now' : ''} aria-current={i === at ? 'step' : undefined}>{label}</li>
            ))}
        </ol>
    )
}

export function Tabs({ tabs, value, onChange }) {
    return (
        <div className="tabs2" role="group">
            {tabs.map(([code, label]) => <button key={code} type="button" aria-pressed={value === code} onClick={() => onChange(code)}>{label}</button>)}
        </div>
    )
}

const asText = (c, row) => String(c.text ? c.text(row) : row[c.key] ?? '')

/**
 * columns: [{ key, label, num?, render?(row), text?(row) for search and sorting }]
 * filter: { key, options: [[value, label]] } adds a dropdown. onRow makes rows open something.
 */
export function Table({ columns, rows, rowKey, empty, onRow, filter, search = true, page = 50, foot }) {
    const [term, setTerm] = useState('')
    const [pick, setPick] = useState(filter?.initial || '')
    const [sort, setSort] = useState(null)
    const [shown, setShown] = useState(page)
    const visible = useMemo(() => {
        const q = term.trim().toLowerCase()
        let out = (rows || []).filter((r) => (!pick || (filter.match ? filter.match(r, pick) : r[filter.key] === pick))
            && (!q || columns.some((c) => asText(c, r).toLowerCase().includes(q))))
        if (sort) {
            const c = columns.find((x) => x.key === sort.key)
            const val = (r) => (c.num ? Number(r[c.key] ?? -Infinity) : asText(c, r).toLowerCase())
            out = [...out].sort((a, b) => (val(a) < val(b) ? -1 : val(a) > val(b) ? 1 : 0) * (sort.down ? -1 : 1))
        }
        return out
    }, [rows, columns, term, pick, sort, filter])
    if (rows === null || rows === undefined) return <p className="loading2">Loading…</p>
    if (!rows.length) return <div className="empty">{empty}</div>
    const many = rows.length > 6
    return (
        <>
            {((search && many) || filter) && (
                <div className="table-tools">
                    {search && many && <input type="search" className="control" placeholder="Search" aria-label="Search" value={term} onChange={(e) => setTerm(e.target.value)} />}
                    {filter && (
                        <select className="control" aria-label={filter.label} value={pick} onChange={(e) => setPick(e.target.value)}>
                            <option value="">{filter.all || 'All'}</option>
                            {filter.options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                        </select>
                    )}
                    {visible.length !== rows.length && <span className="hint">{visible.length} of {rows.length}</span>}
                </div>
            )}
            <div className="table2">
                <table>
                    <thead><tr>{columns.map((c) => (
                        <th key={c.key} className={c.num ? 'num' : ''} aria-sort={sort?.key === c.key ? (sort.down ? 'descending' : 'ascending') : undefined}>
                            {c.label && many && !c.fixed
                                ? <button type="button" onClick={() => setSort(sort?.key === c.key ? (sort.down ? null : { key: c.key, down: true }) : { key: c.key })}>{c.label}</button>
                                : c.label}
                        </th>
                    ))}</tr></thead>
                    <tbody>{visible.slice(0, shown).map((r) => (
                        <tr key={r[rowKey]} className={onRow ? 'opens' : ''} onClick={onRow ? (e) => { if (!e.target.closest('a,button,input,select')) onRow(r) } : undefined}>
                            {columns.map((c, i) => {
                                const cell = c.render ? c.render(r) : r[c.key] ?? '–'
                                return (
                                    <td key={c.key} data-label={c.label} className={`${c.num ? 'num' : ''} ${c.label ? '' : 'acts'}`}>
                                        {i === 0 && onRow ? <button type="button" className="link" onClick={() => onRow(r)}>{cell}</button> : cell}
                                    </td>
                                )
                            })}
                        </tr>
                    ))}</tbody>
                    {foot && <tfoot>{foot}</tfoot>}
                </table>
            </div>
            {!visible.length && <p className="empty">Nothing matches. Clear the search or filter.</p>}
            {visible.length > shown && <button type="button" className="button is-quiet" onClick={() => setShown(shown + page)}>Show more ({visible.length - shown})</button>}
        </>
    )
}

export function Drawer({ title, onClose, children }) {
    const ref = useRef(null)
    const id = useId()
    useEffect(() => { const d = ref.current; d.showModal(); return () => d.close() }, [])
    return (
        <dialog ref={ref} className="drawer" aria-labelledby={id} onCancel={(e) => { e.preventDefault(); onClose() }}>
            <header><h2 id={id}>{title}</h2><button type="button" className="button is-quiet" onClick={onClose}>Close</button></header>
            {children}
        </dialog>
    )
}

export function Control({ field: f, value, onChange, form }) {
    const props = { id: f.id, name: f.name, className: 'control', required: f.required, value: value ?? '', onChange: (e) => onChange(e.target.value) }
    if (f.type === 'select') {
        const options = typeof f.options === 'function' ? f.options(form) : f.options
        return (
            <select {...props}>
                {(!f.required || !f.initial) && <option value="">{options.length ? f.placeholder || 'Choose…' : f.none || 'None yet'}</option>}
                {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
        )
    }
    if (f.type === 'textarea') return <textarea {...props} rows={3} maxLength={f.max || 500} />
    const input = f.type === 'number'
        ? <input {...props} type="number" inputMode="decimal" step={f.step || 'any'} min={f.min ?? 0} max={f.max} />
        : <input {...props} type={f.type || 'text'} maxLength={f.type === 'date' ? undefined : f.max || 160} max={f.type === 'date' ? f.max : undefined} autoComplete="off" />
    return f.unit ? <span className="with-unit">{input}<span>{typeof f.unit === 'function' ? f.unit(form) : f.unit}</span></span> : input
}

/**
 * A form in a side panel.
 * fields: [{ name, label, type, options, required, unit, hint, initial, wide, when(form) } | { title }]
 * `extra(form, set)` renders live results or repeating rows below the fields.
 */
export function FormDrawer({ title, intro, fields, initial = {}, submit = 'Save', onSubmit, onClose, extra }) {
    const [form, setForm] = useState(() => ({ ...Object.fromEntries(fields.filter((f) => f.name).map((f) => [f.name, f.initial ?? ''])), ...initial }))
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState('')
    const base = useId()
    const set = (patch) => setForm((f) => ({ ...f, ...patch }))
    const save = async (e) => {
        e.preventDefault()
        setBusy(true)
        setError('')
        try {
            await onSubmit(form)
            onClose()
        } catch (err) {
            setError(err.response ? errorText(err) : err.isPlain ? err.message : errorText(err))
            setBusy(false)
        }
    }
    return (
        <Drawer title={title} onClose={onClose}>
            <form onSubmit={save}>
                <div className="drawer-body">
                    {intro && <p className="hint">{intro}</p>}
                    <div className="fields">
                        {fields.filter((f) => !f.when || f.when(form)).map((f) => (f.title
                            ? <h3 key={f.title}>{f.title}</h3>
                            : (
                                <div key={f.name} className={`field ${f.wide || f.type === 'textarea' ? 'is-wide' : ''}`}>
                                    <label htmlFor={`${base}-${f.name}`}>{f.label}{!f.required && f.type !== 'select' && <small> optional</small>}</label>
                                    <Control field={{ ...f, id: `${base}-${f.name}` }} value={form[f.name]} form={form} onChange={(v) => set({ [f.name]: v, ...f.onPick?.(v, form) })} />
                                    {f.hint && <small>{typeof f.hint === 'function' ? f.hint(form) : f.hint}</small>}
                                </div>
                            )))}
                    </div>
                    {extra?.(form, set)}
                </div>
                <footer>
                    {error && <p className="note is-bad" role="alert">{error}</p>}
                    <button className="button is-main" disabled={busy}>{busy ? 'Saving…' : submit}</button>
                    <button type="button" className="button" onClick={onClose}>Cancel</button>
                </footer>
            </form>
        </Drawer>
    )
}

/** Horizontal bars for comparing one measure across a few names. */
export function Bars({ rows, format, label }) {
    const max = Math.max(...rows.map((r) => Number(r.value)), 0) || 1
    return (
        <ul className="bars" aria-label={label}>
            {rows.map((r) => (
                <li key={r.name}><span>{r.name}</span><i><b style={{ '--share': `${(Number(r.value) / max) * 100}%` }} /></i><strong>{format(r.value, r)}</strong></li>
            ))}
        </ul>
    )
}

export function Period({ value, onChange }) {
    return (
        <div className="period">
            <label>From <input type="date" className="control" value={value.from} max={value.to} onChange={(e) => e.target.value && onChange({ ...value, from: e.target.value })} /></label>
            <label>To <input type="date" className="control" value={value.to} min={value.from} onChange={(e) => e.target.value && onChange({ ...value, to: e.target.value })} /></label>
        </div>
    )
}

export function Toaster() {
    const [text, setText] = useState('')
    useEffect(() => {
        let timer
        const show = (e) => { setText(e.detail); clearTimeout(timer); timer = setTimeout(() => setText(''), 3500) }
        window.addEventListener('kt:toast', show)
        return () => { window.removeEventListener('kt:toast', show); clearTimeout(timer) }
    }, [])
    return <div className="toaster" role="status">{text && <span>{text}</span>}</div>
}
