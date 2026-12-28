const trim = (v, digits) => Number(v || 0).toLocaleString(undefined, { maximumFractionDigits: digits })

export const num = (v, digits = 2) => (v === null || v === undefined || v === '' ? '–' : trim(v, digits))
export const metres = (v) => `${num(v || 0)} m`
export const qty = (v, unit) => (v === null || v === undefined ? '–' : `${trim(v, unit === 'kg' ? 3 : 1)} ${{ meter: 'm', yard: 'yd' }[unit] || unit}`)
export const pct = (v) => (v === null || v === undefined ? '–' : `${trim(v, 1)}%`)
export const money = (v) => (v === null || v === undefined ? '–' : Number(v).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }))
export const words = (s) => { const t = String(s || '').replaceAll('_', ' '); return t.charAt(0).toUpperCase() + t.slice(1) }
export const day = (iso) => (iso ? new Date(`${String(iso).slice(0, 10)}T00:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: String(iso).startsWith(String(new Date().getFullYear())) ? undefined : 'numeric' }) : '–')
/** True when the date is past or at most `days` away. */
export const within = (iso, days) => Boolean(iso) && (new Date(iso) - Date.now()) / 864e5 <= days
export const minutes = (m) => (m >= 60 ? `${Math.floor(m / 60)} h ${m % 60 ? `${m % 60} min` : ''}`.trim() : `${m || 0} min`)
/** Today, or `back` days ago, in the user's own time zone. */
export const today = (back = 0) => {
    const d = new Date()
    d.setDate(d.getDate() - back)
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
export const errorText = (err) => err?.response?.data?.error || 'Could not reach the server. Try again.'
export const newKey = () => `${Date.now()}-${Math.random().toString(36).slice(2)}`
