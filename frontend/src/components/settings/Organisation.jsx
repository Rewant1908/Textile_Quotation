import { useState } from 'react'
import API from '../../api'
import { toast, useAction, useData } from '../../utils/useData'
import { Control, Panel } from '../ui/Kit'

const BUSINESS = [
    { name: 'name', label: 'Business name', required: true }, { name: 'invoice_prefix', label: 'Invoice prefix', max: 12, hint: 'Shown at the start of every invoice number' },
    { name: 'currency', label: 'Currency', type: 'select', required: true, options: [['NPR', 'Nepalese rupee'], ['INR', 'Indian rupee'], ['BDT', 'Bangladeshi taka'], ['USD', 'US dollar']] }, { name: 'tax_rate', label: 'VAT or GST rate', type: 'number', max: 50, unit: '%', required: true },
    { name: 'phone', label: 'Phone' }, { name: 'email', label: 'Email', type: 'email' }, { name: 'address', label: 'Address', wide: true }, { name: 'logo_url', label: 'Logo web address', wide: true, max: 500 },
]
const WHATSAPP = [
    { name: 'whatsapp_phone_number_id', label: 'Phone number ID', hint: 'From your WhatsApp app at Meta' }, { name: 'whatsapp_verify_token', label: 'Webhook verify token' },
    { name: 'whatsapp_token', label: 'Access token', type: 'password', wide: true, max: 1000, hint: 'Leave empty to keep the one saved now' },
]

/** Business details or WhatsApp keys. Both live on the organisation and are saved together. */
export default function Organisation({ part, onSaved }) {
    const [data, error] = useData('/saas/organization')
    const [edits, setEdits] = useState({})
    const save = useAction((r) => { setEdits({}); onSaved(r.data.organization) })
    const org = data?.organization
    if (!org) return <Panel title={part === 'whatsapp' ? 'WhatsApp' : 'Business and tax'}><p className={error ? 'note is-bad' : 'loading2'}>{error || 'Loading…'}</p></Panel>
    const form = { ...Object.fromEntries([...BUSINESS, ...WHATSAPP].map((f) => [f.name, f.name === 'tax_rate' ? Number(org.tax_rate) : org[f.name] ?? ''])), ...edits }
    const fields = part === 'whatsapp' ? WHATSAPP : BUSINESS
    return (
        <Panel title={part === 'whatsapp' ? 'WhatsApp' : 'Business and tax'}>
            <form onSubmit={(e) => { e.preventDefault(); save.run(() => API.put('/saas/organization', form)).then((ok) => ok && toast('Saved')) }}>
                {part === 'whatsapp' && <p className="hint" style={{ marginBottom: 14 }}>{org.has_whatsapp_token ? 'An access token is saved, encrypted.' : 'No access token saved yet.'} Stock alerts and quotations go out from this number.</p>}
                <div className="fields">{fields.map((f) => (
                    <div key={f.name} className={`field ${f.wide ? 'is-wide' : ''}`}><label htmlFor={`org-${f.name}`}>{f.label}</label><Control field={{ ...f, id: `org-${f.name}`, initial: f.required }} value={form[f.name]} form={form} onChange={(v) => setEdits({ ...edits, [f.name]: v })} />{f.hint && <small>{f.hint}</small>}</div>
                ))}</div>
                {save.error && <p className="note is-bad" role="alert" style={{ marginTop: 14 }}>{save.error}</p>}
                <p style={{ marginTop: 16 }}><button className="button is-main" disabled={save.busy || !Object.keys(edits).length}>{save.busy ? 'Saving…' : 'Save changes'}</button></p>
            </form>
        </Panel>
    )
}
