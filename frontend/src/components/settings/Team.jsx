import { useState } from 'react'
import API from '../../api'
import { useAction, useData } from '../../utils/useData'
import { day, words } from '../../utils/format'
import { Badge, FormDrawer, Panel, Table } from '../ui/Kit'

const ROLES = { admin: 'Runs everything except the plan and owners', staff: 'Works in the mill and on phone screens', dealer: 'Buys from you: sees stock and their own orders' }

export default function Team({ user }) {
    const [data, error, reload] = useData('/saas/members')
    const [org] = useData('/saas/organization')
    const [adding, setAdding] = useState(false)
    const [link, setLink] = useState('')
    const act = useAction(reload)
    const owner = user.role === 'owner'
    // Admins cannot create or change owners and other admins; the server enforces the same rule.
    const roles = owner ? ['owner', 'admin', 'staff', 'dealer'] : ['staff', 'dealer']
    const change = (m, patch, message) => act.run(() => API.patch(`/saas/members/${m.member_id}`, patch), message)
    const full = org && org.usage.active_members + (data?.invitations.length || 0) >= org.usage.max_users
    return (
        <>
            <Panel title="Team" actions={<button type="button" className="button is-main" onClick={() => setAdding(true)} disabled={full}>Invite someone</button>}>
                {org && <p className="hint" style={{ marginBottom: 12 }}>{org.usage.active_members} of {org.usage.max_users} places used.{full && ' Remove someone or change your plan to invite more.'}</p>}
                {(error || act.error) && <p className="note is-bad" role="alert">{error || act.error}</p>}
                {link && <p className="note is-good">Send this link to them: <strong style={{ wordBreak: 'break-all' }}>{link}</strong> <button type="button" className="button is-small" onClick={() => navigator.clipboard?.writeText(link)}>Copy</button></p>}
                <Table rows={data?.members} rowKey="member_id" columns={[
                    { key: 'username', label: 'Name' }, { key: 'email', label: 'Email' },
                    { key: 'role', label: 'Role', render: (m) => (m.user_id === user.user_id || (!owner && !roles.includes(m.role)) ? words(m.role)
                        : <select className="control" aria-label={`Role of ${m.username}`} value={m.role} disabled={act.busy} onChange={(e) => change(m, { role: e.target.value }, 'Role changed')}>{roles.map((r) => <option key={r} value={r}>{words(r)}</option>)}</select>) },
                    { key: 'is_active', label: 'Access', render: (m) => <Badge label={m.is_active ? 'Can log in' : 'Blocked'} tone={m.is_active ? 'good' : 'bad'} /> },
                    { key: 'act', label: '', render: (m) => m.user_id !== user.user_id && (owner || roles.includes(m.role)) && <button type="button" className="button is-small" disabled={act.busy} onClick={() => change(m, { is_active: !m.is_active }, m.is_active ? 'Access blocked' : 'Access restored')}>{m.is_active ? 'Block' : 'Allow'}</button> },
                ]} />
            </Panel>
            {data?.invitations.length > 0 && <Panel title="Invited, not joined yet"><Table rows={data.invitations} rowKey="invite_id" columns={[
                { key: 'email', label: 'Email' }, { key: 'role', label: 'Role', render: (i) => words(i.role) }, { key: 'expires_at', label: 'Link works until', render: (i) => day(i.expires_at) },
                { key: 'act', label: '', render: (i) => <button type="button" className="button is-small" onClick={() => act.run(() => API.delete(`/saas/invitations/${i.invite_id}`), 'Invitation withdrawn')}>Withdraw</button> },
            ]} /></Panel>}
            {adding && <FormDrawer title="Invite someone" onClose={() => setAdding(false)} submit="Make invite link" fields={[
                { name: 'email', label: 'Email', type: 'email', required: true, wide: true }, { name: 'role', label: 'Role', type: 'select', required: true, wide: true, initial: 'staff', options: Object.keys(ROLES).filter((r) => roles.includes(r)).map((r) => [r, words(r)]), hint: (f) => ROLES[f.role] },
            ]} onSubmit={async (f) => { const { data: d } = await API.post('/saas/invitations', f); setLink(d.invitation?.invite_url || ''); reload() }} />}
        </>
    )
}
