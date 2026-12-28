import { createElement } from 'react'
import AdminProductManager from './AdminProductManager'
import AgentChat from './AgentChat'
import AnalyticsDashboard from './AnalyticsDashboard'
import BaleManager from './BaleManager'
import DeadStockAnalytics from './DeadStockAnalytics'
import OperationsDashboard from './OperationsDashboard'
import QuotationHistory from './QuotationHistory'
import RetailerManager from './RetailerManager'
import SaleRecorder from './SaleRecorder'
import SupplierManager from './SupplierManager'
import Outside from './mill/Outside'
import Report from './mill/Report'
import Shifts from './mill/Shifts'
import Upkeep from './mill/Upkeep'
import Wages from './mill/Wages'
import Workers from './mill/Workers'
import * as K from './knitting'
import SettingsPage from './settings/SettingsPage'
import { Page } from './ui/Kit'
import * as W from './weaving'
import YarnMoves from './yarn/YarnMoves'
import YarnNeed from './yarn/YarnNeed'
import YarnStock from './yarn/YarnStock'
import YarnTypes from './yarn/YarnTypes'

const SHARED = { outside: Outside, report: Report, shifts: Shifts, upkeep: Upkeep, wages: Wages, workers: Workers }
const PAGES = {
    weaving: { ...SHARED, '': W.Overview, orders: W.Orders, warping: W.Warping, looms: W.LoomBoard, rolls: W.Rolls, fabrics: W.Fabrics, 'loom-list': W.LoomList, defects: W.Defects },
    knitting: { ...SHARED, '': K.Overview, orders: K.Orders, machines: K.MachineBoard, rolls: K.Rolls, fabrics: K.Fabrics, 'machine-list': K.MachineList },
    yarn: { stock: YarnStock, needed: YarnNeed, moves: YarnMoves, types: YarnTypes },
    stock: { bales: BaleManager, suppliers: SupplierManager, products: AdminProductManager, dead: DeadStockAnalytics },
    sales: { quotations: QuotationHistory, record: SaleRecorder, retailers: RetailerManager },
    reports: { operations: OperationsDashboard, analytics: AnalyticsDashboard, agents: AgentChat },
}

/** Shows the page for an address such as weaving/orders/12. `allowed` lists the addresses in this person's menus. */
export default function Workspace({ path, allowed, user, isAdmin, onSaved, onModules }) {
    const [area, page = '', arg] = path.split('/')
    if (area === 'settings' && isAdmin) return <SettingsPage section={page || undefined} user={user} onSaved={onSaved} onModules={onModules} />
    const screen = allowed.includes(page ? `${area}/${page}` : area) && PAGES[area]?.[page]
    if (!screen) return <Page title="This page is not available"><p className="hint">It may be switched off, or your login may not include it. Choose something from the menu above.</p></Page>
    // Remounting on the address keeps "new" links working from any page.
    return createElement(screen, { key: `${area}/${page}/${arg === 'new' ? 'new' : ''}`, arg, user, canManage: isAdmin, ...(SHARED[page] === screen ? { department: area } : {}) })
}
