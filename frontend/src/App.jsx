import { useState, useEffect, Component } from 'react'
import CustomerForm         from './components/CustomerForm'
import QuotationForm        from './components/QuotationForm'
import QuotationHistory     from './components/QuotationHistory'
import LoginPage            from './components/LoginPage'
import DealerDashboard      from './components/DealerDashboard'
import DealerReceivables    from './components/DealerReceivables'
import DealerPendingOrders  from './components/DealerPendingOrders'
import DealerAgeingStock    from './components/DealerAgeingStock'
import DealerDispatches     from './components/DealerDispatches'
import Header               from './components/Header'
import Footer               from './components/Footer'
import FloorApp             from './components/floor/FloorApp'
import Workspace            from './components/Workspace'
import TopBar               from './components/ui/TopBar'
import { Toaster }          from './components/ui/Kit'
import API                  from './api'
import { USER_TABS, menusFor } from './constants/tabs'
import { go, useRoute }     from './utils/route'
// theme.css imported first so App.css admin styles always win on shared selectors
import './theme.css'
import './App.css'
import './components/setup/setup.css'
import './components/ui/erp.css'

const STORAGE_KEY = 'kt_impex_user'
const TOKEN_KEY   = 'kt_impex_token'

class TabErrorBoundary extends Component {
    constructor(props) {
        super(props)
        this.state = { hasError: false, error: null }
    }
    static getDerivedStateFromError(error) {
        return { hasError: true, error }
    }
    componentDidCatch(error, info) {
        console.error('Tab render error:', error, info)
    }
    componentDidUpdate(prevProps) {
        if (prevProps.tabKey !== this.props.tabKey) {
            this.setState({ hasError: false, error: null })
        }
    }
    render() {
        if (this.state.hasError) {
            return (
                <div style={{ padding: '2rem', maxWidth: 600, margin: '0 auto' }}>
                    <div style={{ background: '#fef2f2', border: '1px solid #fca5a5', borderRadius: 8, padding: '1.5rem' }}>
                        <h3 style={{ color: '#b91c1c', marginBottom: '0.5rem' }}>Something went wrong loading this tab</h3>
                        <p style={{ color: '#7f1d1d', fontSize: 14, marginBottom: '1rem' }}>
                            {this.state.error?.message || 'Unknown error'}
                        </p>
                        <button className="btn btn-primary"
                            onClick={() => this.setState({ hasError: false, error: null })}>
                            Try again
                        </button>
                    </div>
                </div>
            )
        }
        return this.props.children
    }
}

function App() {
    const [user, setUser] = useState(() => {
        try {
            const saved = localStorage.getItem(STORAGE_KEY)
            return saved ? JSON.parse(saved) : null
        } catch { return null }
    })
    const [activeTab, setActiveTab]           = useState(0)
    const [sessionExpired, setSessionExpired] = useState(false)
    const [prefillThan, setPrefillThan]       = useState(null)
    const [orgs, setOrgs]                     = useState([])
    const [modulesOff, setModulesOff]         = useState([])
    // null = decide by device: staff on a phone start on the phone screens
    const [floorChoice, setFloorChoice]       = useState(null)
    const route = useRoute()

    const handleQuoteThan = (thanOffer) => {
        setPrefillThan(thanOffer)
        setActiveTab(2) // Create Quotation tab
    }

    const handleLogin = (u) => {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(u))
        setUser(u)
        setActiveTab(0)
    }

    const handleLogout = () => {
        localStorage.removeItem(STORAGE_KEY)
        localStorage.removeItem(TOKEN_KEY)
        setOrgs([])
        go('')
        setModulesOff([])
        setFloorChoice(null)
        setUser(null)
        setActiveTab(0)
    }

    const handleSwitchOrg = async (organization_id) => {
        try {
            const res = await API.post('/auth/switch-org', { organization_id })
            const d = res.data
            if (d.token) localStorage.setItem(TOKEN_KEY, d.token)
            const nextUser = {
                user_id:        d.user_id,
                username:       d.username,
                role:           d.role,
                platform_role:  d.platform_role || 'user',
                org_id:         d.org_id,
                org_name:       d.org_name,
                org_slug:       d.org_slug,
                plan:           d.plan || 'starter',
                invoice_prefix: d.invoice_prefix || 'KTI',
                logo_url:       d.logo_url || null,
            }
            localStorage.setItem(STORAGE_KEY, JSON.stringify(nextUser))
            setUser(nextUser)
            setActiveTab(0)
            go('')
        } catch (err) {
            console.error('Switch org failed:', err)
        }
    }

    useEffect(() => {
        if (!user?.user_id) return
        API.get('/saas/my-orgs').then(r => setOrgs(r.data?.orgs || [])).catch(() => {})
    }, [user?.user_id, user?.org_id])

    const showModules = (list) => setModulesOff(list.filter((m) => !m.is_on).map((m) => m.code))
    useEffect(() => {
        if (!['owner', 'admin', 'staff'].includes(user?.role)) return
        API.get('/setup/modules').then(r => showModules(r.data.modules)).catch(() => {})
    }, [user?.role, user?.org_id])

    useEffect(() => {
        const handleExpiry = () => {
            setSessionExpired(true)
            setTimeout(() => {
                setSessionExpired(false)
                handleLogout()
            }, 3000)
        }
        window.addEventListener('kt:session-expired', handleExpiry)
        return () => window.removeEventListener('kt:session-expired', handleExpiry)
    }, [])

    if (!user) return <LoginPage onLogin={handleLogin} />

    const isAdmin = user.role === 'admin' || user.role === 'owner'
    const isStaff = user.role === 'staff'
    const isInternal = isAdmin || isStaff
    const showFloor = isInternal && (floorChoice ?? (isStaff && window.matchMedia('(max-width: 640px)').matches))

    const sessionBanner = sessionExpired && (
        <div style={{
            position: 'fixed', top: 0, left: 0, right: 0, zIndex: 9999,
            background: '#b91c1c', color: '#fff', padding: '14px 24px',
            display: 'flex', alignItems: 'center', justifyContent: 'space-between',
            fontFamily: 'sans-serif', fontSize: '15px', boxShadow: '0 2px 8px rgba(0,0,0,0.25)',
        }}>
            <span>⚠️ Your session has expired. Redirecting to login…</span>
            <button onClick={() => { setSessionExpired(false); handleLogout() }}
                style={{ background: 'none', border: '1px solid #fff', color: '#fff',
                         padding: '4px 12px', borderRadius: '4px', cursor: 'pointer' }}>
                Dismiss
            </button>
        </div>
    )

    const brandName = user.org_name || 'KT Impex'
    const brandInitials = brandName.split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase() || 'KT'

    if (showFloor) return (
        <>
            {sessionBanner}
            <FloorApp user={user} onDesk={() => setFloorChoice(false)} onLogout={handleLogout} />
        </>
    )

    // ── Mill and office workspace ────────────────────────────────────────────
    if (isInternal) {
        const { menus, create } = menusFor(isAdmin, modulesOff)
        const allowed = menus.flatMap((m) => m.sections.flatMap((sec) => sec.items.map((i) => i.path)))
        const path = route || allowed[0] || ''
        const saveOrg = (org) => {
            const nextUser = { ...user, org_name: org.name || user.org_name, plan: org.plan || user.plan, invoice_prefix: org.invoice_prefix || user.invoice_prefix, logo_url: org.logo_url === undefined ? user.logo_url : org.logo_url }
            localStorage.setItem(STORAGE_KEY, JSON.stringify(nextUser))
            setUser(nextUser)
        }
        const account = { name: user.username, groups: [
            orgs.length > 1 && { title: 'Switch business', items: orgs.map((o) => ({ key: `org${o.organization_id}`, label: o.name, disabled: o.organization_id === user.org_id, onSelect: () => handleSwitchOrg(o.organization_id) })) },
            { items: [
                isAdmin && { key: 'settings', label: 'Settings', onSelect: () => go('settings/business') },
                { key: 'phone', label: 'Phone screens', hint: 'What staff see on the floor', onSelect: () => setFloorChoice(true) },
                { key: 'logout', label: 'Log out', onSelect: handleLogout },
            ].filter(Boolean) },
        ].filter(Boolean) }
        return (
            <div className="erp">
                {sessionBanner}
                <TopBar brand={brandName} logo={user.logo_url} initials={brandInitials} menus={menus} create={create} path={path} account={account} />
                <main className="content">
                    <TabErrorBoundary tabKey={path}>
                        <Workspace path={path} allowed={allowed} user={user} isAdmin={isAdmin} onSaved={saveOrg} onModules={showModules} />
                    </TabErrorBoundary>
                </main>
                <Toaster />
            </div>
        )
    }

    // ── Dealer layout ─────────────────────────────────────────────────────────
    return (
        <div className="dealer-page">
            {sessionBanner}
            <Header user={user} onLogout={handleLogout} orgs={orgs} onSwitchOrg={handleSwitchOrg} />
            <nav className="kt-tabs">
                {USER_TABS.map((tab, i) => (
                    <button key={i}
                        className={`kt-tab-btn ${activeTab === i ? 'active' : ''}`}
                        onClick={() => setActiveTab(i)}>
                        {tab}
                    </button>
                ))}
            </nav>
            <main className="kt-content">
                <TabErrorBoundary tabKey={activeTab}>
                    {activeTab === 0 && <DealerDashboard     user={user} onQuoteThan={handleQuoteThan} />}
                    {activeTab === 1 && <CustomerForm        user={user} />}
                    {activeTab === 2 && <QuotationForm       user={user} prefillThan={prefillThan} onPrefillConsumed={() => setPrefillThan(null)} />}
                    {activeTab === 3 && <QuotationHistory    user={user} />}
                    {activeTab === 4 && <DealerReceivables   user={user} />}
                    {activeTab === 5 && <DealerPendingOrders user={user} />}
                    {activeTab === 6 && <DealerAgeingStock   user={user} onQuoteThan={handleQuoteThan} />}
                    {activeTab === 7 && <DealerDispatches    user={user} />}
                </TabErrorBoundary>
            </main>
            <Footer brandName={brandName} />
        </div>
    )
}

export default App
