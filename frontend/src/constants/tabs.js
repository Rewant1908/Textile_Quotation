/** Menu labels for the dealer portal. */
export const USER_TABS = [
    'Dashboard',
    'Register Dealer',
    'Create Quotation',
    'My Quotations',
    'Receivables Ageing',
    'Pending Orders',
    'Ageing Stock',
    'Dispatch Status',
]

const mill = (code, sections) => sections.map(([title, items]) => ({ title, items: items.map(([path, label, hint, extra]) => ({ path: `${code}${path && `/${path}`}`, label, hint, ...extra })) }))
const ADMIN = { admin: true }

/** The top bar: menu, then sections, then pages. `module` hides it when that department is switched off; `admin` hides it from staff. */
export const MENUS = [
    { code: 'weaving', label: 'Weaving', module: 'weaving', sections: mill('weaving', [
        ['Plan', [['', 'Overview'], ['orders', 'Orders'], ['outside', 'Outside weavers', 'Yarn sent, fabric back']]],
        ['Prepare', [['warping', 'Warping and sizing', 'Yarn to beams']]],
        ['Loom shed', [['looms', 'Loom board', 'What each loom is doing'], ['shifts', 'Shift log'], ['upkeep', 'Upkeep', 'Breakdowns and service']]],
        ['Finish', [['rolls', 'Rolls and inspection']]],
        ['Money', [['wages', 'Weaver wages', '', ADMIN], ['report', 'Efficiency report']]],
        ['Set up', [['fabrics', 'Fabrics'], ['loom-list', 'Looms'], ['workers', 'Weavers'], ['defects', 'Defects']]],
    ]) },
    { code: 'knitting', label: 'Knitting', module: 'knitting', sections: mill('knitting', [
        ['Plan', [['', 'Overview'], ['orders', 'Orders'], ['machines', 'Machine plan', 'Queues and free dates'], ['outside', 'Outside knitters', 'Yarn sent, fabric back']]],
        ['Knit', [['shifts', 'Shift log'], ['rolls', 'Rolls and inspection'], ['upkeep', 'Upkeep', 'Needles, sinkers, breakdowns']]],
        ['Money', [['wages', 'Knitter wages', '', ADMIN], ['report', 'Efficiency report']]],
        ['Set up', [['fabrics', 'Fabrics'], ['machine-list', 'Machines'], ['workers', 'Knitters']]],
    ]) },
    { code: 'yarn', label: 'Yarn', module: ['weaving', 'knitting'], sections: mill('yarn', [
        ['', [['stock', 'Yarn stock', 'Lots, quality and price'], ['needed', 'Yarn needed', 'Open orders against stock'], ['moves', 'Movements'], ['types', 'Yarn types']]],
    ]) },
    { code: 'stock', label: 'Stock', sections: [{ items: [
        { path: 'stock/bales', label: 'Bale intake', module: 'purchasing', ...ADMIN }, { path: 'stock/suppliers', label: 'Suppliers', module: 'purchasing', ...ADMIN },
        { path: 'stock/products', label: 'Products', ...ADMIN }, { path: 'stock/dead', label: 'Dead stock', module: 'insights', ...ADMIN },
    ] }] },
    { code: 'sales', label: 'Sales', module: 'sales', sections: [{ items: [
        { path: 'sales/quotations', label: 'Quotation requests' }, { path: 'sales/record', label: 'Record sale', ...ADMIN }, { path: 'sales/retailers', label: 'Retailers', ...ADMIN },
    ] }] },
    { code: 'reports', label: 'Reports', sections: [{ items: [
        { path: 'reports/operations', label: 'Operations', ...ADMIN }, { path: 'reports/analytics', label: 'Analytics', module: 'insights', ...ADMIN }, { path: 'reports/agents', label: 'AI agents', module: 'ai_agents', ...ADMIN },
    ] }] },
]

const NEW = [
    { path: 'weaving/orders/new', label: 'Weaving order', module: 'weaving' }, { path: 'weaving/warping/new', label: 'Warp set', module: 'weaving' }, { path: 'weaving/shifts/new', label: 'Loom shift', module: 'weaving' }, { path: 'weaving/rolls/new', label: 'Woven roll', module: 'weaving' },
    { path: 'knitting/orders/new', label: 'Knitting order', module: 'knitting' }, { path: 'knitting/shifts/new', label: 'Knitting shift', module: 'knitting' }, { path: 'knitting/rolls/new', label: 'Knit roll', module: 'knitting' },
    { path: 'yarn/stock/new', label: 'Yarn receipt', module: ['weaving', 'knitting'] }, { path: 'sales/record', label: 'Sale', module: 'sales', ...ADMIN },
]

/** Menus this person may see, with empty sections and switched-off departments removed. */
export function menusFor(isAdmin, modulesOff) {
    const on = (x) => (!x.admin || isAdmin) && !(x.module && [x.module].flat().every((m) => modulesOff.includes(m)))
    return {
        menus: MENUS.filter(on).map((m) => ({ ...m, sections: m.sections.map((s) => ({ ...s, items: s.items.filter(on) })).filter((s) => s.items.length) })).filter((m) => m.sections.length),
        create: NEW.filter(on),
    }
}
