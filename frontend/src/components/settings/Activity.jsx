import API from '../../api'
import { useAction, useData } from '../../utils/useData'
import { words } from '../../utils/format'
import { Panel, Table } from '../ui/Kit'
import { saveFile } from '../setup/readSheet'

const details = (d) => { try { return Object.entries(typeof d === 'string' ? JSON.parse(d) : d || {}).filter(([, v]) => v !== null && typeof v !== 'object').slice(0, 5).map(([k, v]) => `${words(k)}: ${v}`).join(', ') } catch { return '' } }

export default function Activity() {
    const [data, error] = useData('/saas/audit-logs?limit=200')
    const act = useAction()
    const download = () => act.run(async () => { const r = await API.get('/saas/export'); saveFile('erp-export.json', JSON.stringify(r.data, null, 2), 'application/json') }, 'Export downloaded')
    return (
        <Panel title="Activity" actions={<button type="button" className="button" disabled={act.busy} onClick={download}>{act.busy ? 'Preparing…' : 'Export all data'}</button>}>
            {(error || act.error) && <p className="note is-bad" role="alert">{error || act.error}</p>}
            <Table rows={data?.logs} rowKey="audit_id" empty="Nothing recorded yet." columns={[
                { key: 'created_at', label: 'When', text: (a) => a.created_at, render: (a) => new Date(a.created_at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) }, { key: 'username', label: 'Who', render: (a) => a.username || 'System' },
                { key: 'action', label: 'What', text: (a) => a.action.replaceAll(/[._]/g, ' '), render: (a) => words(a.action.replaceAll('.', ' ')) }, { key: 'details_json', label: 'Details', text: (a) => details(a.details_json), render: (a) => details(a.details_json) || '–' },
            ]} />
        </Panel>
    )
}
