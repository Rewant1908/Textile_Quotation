import { go } from '../../utils/route'
import { Page } from '../ui/Kit'
import ImportPanel from '../setup/ImportPanel'
import ModulesPanel from '../setup/ModulesPanel'
import StaffJobsPanel from '../setup/StaffJobsPanel'
import TallyPanel from '../setup/TallyPanel'
import Activity from './Activity'
import Organisation from './Organisation'
import Plan from './Plan'
import Platform from './Platform'
import Rules from './Rules'
import Team from './Team'

const card = (child) => <section className="panel old">{child}</section>

export default function SettingsPage({ section = 'business', user, onSaved, onModules }) {
    const groups = [
        ['Business', [['business', 'Business and tax'], ['team', 'Team'], ['plan', 'Plan and bills'], ['whatsapp', 'WhatsApp']]],
        ['Mill', [['departments', 'Departments'], ['rules', 'Factory rules'], ['phones', 'Staff phones']]],
        ['Data', [['import', 'Import from Excel'], ['tally', 'Tally export'], ['activity', 'Activity and export']]],
        ...(user.platform_role === 'super_admin' ? [['Platform', [['platform', 'All businesses']]]] : []),
    ]
    const screens = {
        business: () => <Organisation key="business" part="business" onSaved={onSaved} />, whatsapp: () => <Organisation key="whatsapp" part="whatsapp" onSaved={onSaved} />,
        team: () => <Team user={user} />, plan: () => <Plan user={user} onSaved={onSaved} />, departments: () => card(<ModulesPanel onModules={onModules} />), rules: () => <Rules />,
        phones: () => card(<StaffJobsPanel />), import: () => card(<ImportPanel />), tally: () => card(<TallyPanel />), activity: () => <Activity />, platform: () => <Platform />,
    }
    const at = groups.some(([, items]) => items.some(([k]) => k === section)) ? section : 'business'
    return (
        <Page title="Settings">
            <div className="settings">
                <nav aria-label="Settings">{groups.map(([title, items]) => (
                    <div key={title}><p>{title}</p>{items.map(([k, label]) => <a key={k} style={{ display: 'block' }} href={`#/settings/${k}`} aria-current={k === at ? 'page' : undefined}>{label}</a>)}</div>
                ))}</nav>
                <select className="control settings-pick" aria-label="Settings section" value={at} onChange={(e) => go(`settings/${e.target.value}`)}>
                    {groups.map(([title, items]) => <optgroup key={title} label={title}>{items.map(([k, label]) => <option key={k} value={k}>{label}</option>)}</optgroup>)}
                </select>
                <div className="settings-main">{screens[at]()}</div>
            </div>
        </Page>
    )
}
