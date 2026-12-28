import { useEffect, useId, useRef, useState } from 'react'

/**
 * A dropdown menu. groups: [{ title?, items: [{ key, label, hint?, disabled?, onSelect }] }]
 * Arrow keys, Home, End and Escape work; clicking or tabbing away closes it.
 */
export default function MenuButton({ label, groups, active = false, className = '' }) {
    const [open, setOpen] = useState(false)
    const root = useRef(null)
    const id = useId()
    const items = () => [...root.current.querySelectorAll('[role=menuitem]:not(:disabled)')]

    useEffect(() => {
        if (!open) return
        items()[0]?.focus()
        const away = (e) => { if (!root.current?.contains(e.target)) setOpen(false) }
        document.addEventListener('pointerdown', away)
        return () => document.removeEventListener('pointerdown', away)
    }, [open])

    const close = () => { setOpen(false); root.current.querySelector('button').focus() }
    const onKeyDown = (e) => {
        if (!open) {
            if (e.key === 'ArrowDown') { e.preventDefault(); setOpen(true) }
            return
        }
        const list = items()
        const at = list.indexOf(document.activeElement)
        const to = { ArrowDown: (at + 1) % list.length, ArrowUp: (at - 1 + list.length) % list.length, Home: 0, End: list.length - 1 }[e.key]
        if (to !== undefined) { e.preventDefault(); list[to]?.focus() }
        else if (e.key === 'Escape') { e.preventDefault(); close() }
        else if (e.key === 'Tab') setOpen(false)
    }

    return (
        <div className="menu" ref={root} onKeyDown={onKeyDown}>
            <button type="button" className={`${className} ${active ? 'active' : ''}`} aria-haspopup="menu" aria-expanded={open}
                aria-controls={open ? id : undefined} onClick={() => setOpen(!open)}>
                {label}<span className="menu-caret" aria-hidden="true" />
            </button>
            {open && (
                <div className="menu-panel" role="menu" id={id}>
                    {groups.map((g, i) => (
                        <div key={g.title || i} role="group" aria-label={g.title}>
                            {g.title && <div className="menu-title" aria-hidden="true">{g.title}</div>}
                            {g.items.map((it) => (
                                <button key={it.key} type="button" role="menuitem" tabIndex={-1} disabled={it.disabled} aria-current={it.current ? 'page' : undefined}
                                    onClick={() => { close(); it.onSelect() }}>
                                    <span>{it.label}</span>{it.hint && <small>{it.hint}</small>}
                                </button>
                            ))}
                        </div>
                    ))}
                </div>
            )}
        </div>
    )
}
