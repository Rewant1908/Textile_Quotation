import { useState } from 'react'
import { go } from '../../utils/route'
import MenuButton from './MenuButton'

/** Dropdown menus on a computer; one Menu button with folding sections on smaller screens. */
export default function TopBar({ brand, logo, initials, menus, create, path, account }) {
    const [open, setOpen] = useState(false)
    // The page whose address is the longest match for where we are, so "weaving" does not claim "weaving/orders".
    const here = menus.flatMap((m) => m.sections.flatMap((s) => s.items)).map((i) => i.path).filter((p) => path === p || path.startsWith(`${p}/`)).sort((a, b) => b.length - a.length)[0]
    const item = (i) => ({ key: i.path, label: i.label, hint: i.hint, current: i.path === here, onSelect: () => go(i.path) })
    return (
        <>
            <header className="topbar">
                <a className="topbar-brand" href={`#/${menus[0]?.sections[0].items[0].path || ''}`} onClick={() => setOpen(false)}>
                    {logo ? <img src={logo} alt="" /> : <span aria-hidden="true">{initials}</span>}<span>{brand}</span>
                </a>
                {menus.map((m) => (
                    <MenuButton key={m.code} label={m.label} active={path.split('/')[0] === m.code} groups={m.sections.map((s) => ({ title: s.title, items: s.items.map(item) }))} />
                ))}
                <div className="topbar-end">
                    <button type="button" className="topbar-toggle" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Close' : 'Menu'}</button>
                    {create.length > 0 && <MenuButton label="New" className="is-new" groups={[{ items: create.map((i) => ({ key: i.path, label: i.label, onSelect: () => go(i.path) })) }]} />}
                    <MenuButton label={account.name} groups={account.groups} />
                </div>
            </header>
            {open && (
                <nav className="sitemap" aria-label="Menu">
                    {menus.map((m) => (
                        <details key={m.code} name="menu" open={path.split('/')[0] === m.code}>
                            <summary>{m.label}</summary>
                            {m.sections.map((s) => (
                                <div key={s.title || 'all'}>{s.title && <p>{s.title}</p>}{s.items.map((i) => <a key={i.path} href={`#/${i.path}`} aria-current={i.path === here ? 'page' : undefined} onClick={() => setOpen(false)}>{i.label}</a>)}</div>
                            ))}
                        </details>
                    ))}
                </nav>
            )}
        </>
    )
}
