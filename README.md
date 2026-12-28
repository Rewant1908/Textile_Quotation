# KT Impex — Textile-Native Multi-Tenant ERP, Weaving & Quotation Platform

> A domain-specific, multi-tenant **Textile Wholesale & Manufacturing ERP** built around **Yarn Lots → Warp Beams → Loom Shifts → Grey-Fabric QC → Bales → Thans (Rolls) → Meterage**, dealer quotation workflows, ACID-safe Order-to-Cash, WhatsApp Cloud API enquiry automation, and a multi-agent AI operations coordinator.

📚 **Deep Documentation:** Read the full architecture, database schema, ACID design, weaving manufacturing specs, AI tools, and API references in the **[GitHub Wiki](https://github.com/Rewant1908/CSE250-TextileQuotation/wiki)**.

---

## 1. Problem Statement

B2B textile wholesalers and grey-fabric mills do not operate like generic discrete-goods retailers. In real textile operations:

1. **Inventory Enters in Yarn / Bales and Sells in Measured Rolls & Meters:** Manufacturing units consume yarn lots (`kg`/`cone`/`bag`) across warp beams and loom shifts to weave grey-fabric rolls, while wholesale traders break factory bales (`bales`) into individual cut rolls (`thans`) tracked by fabric type, color, design, shade lot, width, shrinkage, GSM, and remaining meterage.
2. **Quality Holds & Uninspected Output Cannot Leak Into Sales:** Newly woven grey rolls or quarantined yarn lots must stay non-sellable until inspected and accepted—yet accepted grey rolls should flow seamlessly into wholesale quotations, dispatches, and tax invoices.
3. **Cross-Portal Race Conditions Create Inventory & Financial Discrepancies:** When a dealer submits a roll quotation on the Dealer Portal at the same moment an admin records an in-store sale on the Admin Portal, naive stock updates either oversell into negative stock, silently clamp balances to `0`, or show stale cached counts.
4. **Silent Capital Lockup in Dead Stock:** Slow-moving colors or prints sit unnoticed in warehouse racks for 60–90+ days unless velocity (`new`, `fast`, `medium`, `slow`, `dead`) is recomputed automatically on movements.
5. **Generic ERPs Require Heavy Customization:** Horizontal platforms like **Odoo**, **Zoho Inventory/Books**, or **Tally** handle generic SKUs—forcing textile mills and traders into costly customization for bale-to-than breakdown, weaving warp/weft lot traceability, loom/beam scheduling, per-meter margin replay, and dealer quoting.

---

## 2. What This Platform Solves (Beyond Generic ERPs)

| Capability | Generic ERPs (Odoo / Zoho / Tally) | KT Impex Textile-Native ERP |
|---|---|---|
| **Grey-Fabric Weaving Vertical** | Requires custom manufacturing add-ons | Native **Yarn Specs/Lots → Versioned Constructions → Production Orders → Warp Beams → Loom Assignments → Immutable Shift Reporting → Grey Roll Receipt & Inspection → Explainable Costing** ([Wiki](https://github.com/Rewant1908/CSE250-TextileQuotation/wiki/Grey-Fabric-Weaving-ERP)) |
| **Bale → Than Roll Hierarchy** | Generic UOM conversions | Native **Bale Intake → Multi-Than Breakdown** with `than_code`, `shade_lot`, `width_inches`, `shrinkage_pct`, `finish_type`, remnant auto-flagging, and Cut-Piece Bundles |
| **Database + Portal ACID Guarantees** | Application-only checks prone to race conditions | `FOR UPDATE` deterministic row locking, MariaDB triggers (`trg_quotation_accepted_stock_deduct`, `trg_quotation_lifecycle_guard`), and post-commit Redis invalidation for cross-device DB/API consistency, plus `BroadcastChannel` refresh for same-browser tabs ([Wiki](https://github.com/Rewant1908/CSE250-TextileQuotation/wiki/ACID-and-Cross-Portal-Sync)) |
| **Quality-Gated Sellable Inventory** | Single on-hand counter | Uninspected, `hold`, `rework`, and `rejected` grey rolls stay isolated from `/api/inventory/search`, `/api/quotations`, and `/api/transactions` unless org policy explicitly overrides |
| **Per-Meter Margin & Cost Replay** | Average SKU costing loses roll variance | `cost_per_meter_at_sale` snapshot + realized margin calculation + weaving actual costing with explicit surfacing of missing cost inputs |
| **Automatic Dead-Stock Velocity** | Manual slow-moving stock reports | Trigger-backed `movement_speed` classifier (`new`, `fast`, `medium`, `slow`, `dead`) + liquidation clearance markdowns |
| **Dealer Portal + WhatsApp Bot** | Separate third-party add-ons | Role-isolated **Dealer Cockpit** (tiered pricing, ageing stock offers, receivables ageing, Bilty/LR tracking, read-only Tax Invoices) + **WhatsApp Cloud API** bot |
| **Multi-Agent AI Coordinator** | Read-only single chat widgets | **Coordinator Boss** + **13 specialist domains** backed by **77 tenant-scoped tools**, confirmation-gated production mutations, and SSE streaming ([Wiki](https://github.com/Rewant1908/CSE250-TextileQuotation/wiki/Multi-Agent-AI-Coordinator)) |
| **Multi-Tenant SaaS Isolation** | Single-company DB or complex setup | Shared-schema `organization_id` across `AsyncLocalStorage` tenant context, `t:{orgId}:` Redis keys, audit logs, and SaaS billing |

---

## 3. Architecture Overview

```text
React 19 + Vite 8 SPA (Admin Portal + Dealer Cockpit + Weaving ERP + cross-tab BroadcastChannel sync)
        │  JWT (org_id, role) + REST + SSE
        ▼
Express 5 API Server (Node.js ESM)
  ├── tenantMiddleware (AsyncLocalStorage organization context)
  ├── checkPermission (RBAC: owner, admin, staff, dealer, user)
  ├── cacheMiddleware (Redis partitioned by t:{orgId}: + post-commit flush)
  ├── Domain Services (orderToCashService, weaving/*, auditService, saasBillingService)
  ├── AI Agent Coordinator + 13 Specialists (77 tools, Gemini / OpenAI-compatible Groq)
  └── BullMQ Producer ──► Redis ──► Background Worker (backend/worker.js)
        │
        ▼
MariaDB (46 tables, migrations 001–015, FOR UPDATE transactions, ACID triggers & CHECK constraints)
```

### Technology Stack

| Layer | Implementation |
|---|---|
| **Backend** | Node.js (ESM), Express 5, Zod config validation, Pino structured logging |
| **Database** | MariaDB (`mariadb` pool), versioned SQL & JS migrations (`001`–`018`) in `backend/migrations/` |
| **Cache & Queues** | Redis (`ioredis` / `redis`) + BullMQ worker (`backend/worker.js`), post-commit `invalidatePortalCaches()` |
| **Auth & RBAC** | `bcrypt`, `jsonwebtoken` (HS256 with `org_id` & `role`), granular `PERMISSION_ROLES`, `scopeGuard` |
| **AI Agents** | `@google/generative-ai` & `openai` SDK, SSE streaming, tenant-scoped `agent_memories` |
| **Frontend** | React 19, Vite 8, Axios, `BroadcastChannel` + `useLiveSync`, modular components (`App.css` + `theme.css`) |
| **Messaging** | Meta WhatsApp Cloud API (`/api/whatsapp`, `/webhooks/whatsapp`) |
| **Testing & CI** | Node test runner (`node --test`), **168 automated tests**, ESLint, Vite build, k6 smoke test |

---

## 4. Role-Based Portals & Modules

### Admin / Owner Portal (`role: 'owner' | 'admin'`, dropdown top bar)
1. **Operations** (`OperationsDashboard`) — Inventory KPIs, valuation & unrealized margin, live than search, rack transfers, shrinkage/damage adjustments, remnant filtering, and Cut-Piece Bundles.
2. **Dead Stock** (`DeadStockAnalytics`) — 60+ day idle capital tracking, configurable threshold, clearance markdowns.
3. **Analytics** (`AnalyticsDashboard`) — Monthly P&L, payment aging, GST/VAT Tax Register (sales/purchases/debit notes/HSN), Festival Demand Forecast, supplier/retailer margins.
4. **Record Sale** (`SaleRecorder`) — Direct sale against sellable thans with row locking, credit-limit guard/override, instant Tax Invoice generation.
5. **Retailers** (`RetailerManager`) — Party profiles, credit limits/days, ledger replay, and Auto-FIFO lump-sum payment allocation.
6. **Suppliers** (`SupplierManager`) — Factory intelligence, Mill Purchase Orders (POs), and Supplier Payables Ledger.
7. **Bale Intake** (`BaleManager`) — PO-linked bale receipts, multi-than breakdown, and Mill Bale Returns with Debit Notes.
8. **Quotation Requests** (`QuotationHistory`) — Transactional quotation acceptance/decline, partial/full Bilty/LR dispatches, Tax Invoices, and Sales Return Credit Notes.
9. **Manage Products** (`AdminProductManager`) — Catalogue CRUD with `hsn_code`, `min_order_qty`, `bale_price`, and `cut_price`.
10. **AI Agents** (`AgentChat`) — SSE-streaming Coordinator Boss & specialists across wholesale, O2C, and weaving tools.
11. **Weaving, Knitting and Yarn** (`components/weaving`, `components/knitting`, `components/yarn`, shared screens in `components/mill`) — see section 5. Staff see these menus and quotation requests; dealers see none of them.
12. **Settings** (`components/settings`) — Business and tax, team, plan and bills, WhatsApp, departments, factory rules, staff phones, Excel import, Tally export, activity log and data export. Super admins also get all businesses and bank-transfer approvals.

### Dealer Portal (`role: 'dealer' | 'user' | 'staff'`)
1. **Dealer Cockpit** (`DealerDashboard`) — Personal KPIs, credit exposure card, auto-synced quotation overview, and scoped Dealer AI Assistant.
2. **Create Quotation** (`QuotationForm`) — Sellable roll (`than_id`) selector with live stock validation, tiered wholesale rates (`Cut-Piece <10m`, `Than Rate`, `Bale 50m+`, `Clearance`), and dynamic org tax preview.
3. **My Quotations** (`QuotationHistory`) — Dealer-scoped quotes, dispatch details, and Tax Invoice preview.
4. **Cockpit Sub-Views** (`DealerReceivables`, `DealerPendingOrders`, `DealerAgeingStock`, `DealerDispatches`) — Invoice aging buckets, open quotes, one-click `⚡ Quote Roll` clearance offers, and Bilty/LR dispatch tracking.

---

## 5. Grey-Fabric Weaving Vertical (Manufacturing Flow)

```text
Yarn Purchase / Opening Stock (yarn_specs + yarn_lots + 'receipt' yarn_movements)
   └─► Fabric Construction (versioned sort, effective_date, warp/weft specs & est. ratios)
          └─► Production Order (WPO-YYYY-XXXXXX: draft -> planned -> released -> in_progress / partially_produced -> completed)
                 ├─► Warp Beam Tracking (weaving_beams: prepared -> assigned -> in_use -> completed)
                 ├─► Yarn Issue / Return / Adjustment (FOR UPDATE + idempotency_key -> yarn_movements)
                 ├─► Loom Assignment & Shift Reporting (conflict guards + immutable shifts & corrections)
                 └─► Grey Roll Receipt & Quality Inspection (weaving_grey_rolls + weaving_roll_inspections)
                        ├─► [accepted] ──► Synced to `thans` (stock_source='weaving_grey', status='available') + stock_in
                        └─► [uninspected / hold / rework / rejected] ──► Isolated from sales & quotations
```

- Theoretical yarn requirements (`planned_warp_qty`, `planned_weft_qty`) are explicitly separated as **`[ESTIMATE]`** from posted **`[ACTUAL]`** yarn issues, shift production, grey roll receipts, and recorded labor/overhead costs.
- Tenants can configure `weaving_sell_uninspected` and `weaving_allow_concurrent_beam` under **Settings, Factory rules** (`WEAVING_APPROVE_EXCEPTION`).

---

### Weaving

Menu order follows the cloth: plan, prepare, loom shed, finish, money, set up. API: `/api/weaving` and `/api/mill`.

- **Fabrics** work out ends, yarn per metre, GSM and loom output from yarn count, ends, picks, width and crimp.
- **Warping and sizing**: a warp set takes yarn, records warping and sizing waste and cost, and makes beams. Sizing can be done outside.
- **Loom board**: each loom's order, metres left on its beam, the day the beam runs out, and seven-day efficiency. One order can run on several looms.
- **Shift log** keeps stops by reason. Efficiency is picks made against picks possible at the loom's speed over the whole shift.
- **Inspection** uses the four-point system and suggests a grade. Only passed rolls become stock.
- **Outside weavers**: yarn sent, fabric back, allowed loss and any shortage.
- **Wages** are piece rates from the shift log. Posting locks the shifts and charges each order.
- **Cost of open orders**: yarn is spread over the ordered quantity and sizing over the beamed length. Completing an order restates its stock at the real cost.

### Knitting

API: `/api/knitting` and `/api/mill`. Orders are in kg and go only to machines with the fabric's diameter and gauge. The machine plan shows each queue and free date. Yarn is issued by lot, with a warning before two lots of one yarn are mixed. Rolls are weighed, inspected, and stocked in metres.

### Settings and phone screens

Under **Settings** (API under `/api/setup`):

- **Import data**: fabric rolls, customers, suppliers and yarn from `.xlsx` or `.csv`. Every row is checked first; one bad row means nothing is saved. Lengths in yards are stored in metres.
- **Departments**: switch weaving, knitting or office areas on or off. A mill department that is off refuses new jobs in the API too. Office switches only hide menu screens.
- **Staff phones**: choose which jobs each staff member sees. This is not a permission.
- **Tally export**: ledgers and sales, receipt and credit-note vouchers as TallyPrime XML. Purchases and job-work bills are not exported.

**Phone screens** (API under `/api/floor`) open by default for staff on a small screen, in English, Hindi and Nepali (`frontend/src/components/floor/strings.js`). Camera scanning needs HTTPS (or localhost); typing a code or using a handheld scanner works anywhere.

Warehouse stock (`thans`) is always in metres. Convert with `backend/services/units.js` whenever a weaving order quantity becomes stock. Migration 016 corrects rolls that were stocked in yards before this rule existed.

## 6. Database Schema & Migrations (`001`–`018`)

Managed via `backend/migrations/runner.js`:
- `001_baseline` – `003_import_memory_files`: Core wholesale/O2C tables, triggers, and DB-backed `agent_memories`.
- `004_multitenancy`: `organizations`, `organization_members`, `organization_id` scoping, and tenant composite indexes.
- `005_erp_order_to_cash` – `008_erp_batch4_returns_bundles_payables`: O2C fulfillment (`orders`, `dispatches`, `invoices`, `payments`), textile roll attributes (`shade_lot`, `width_inches`, `shrinkage_pct`, `finish_type`, `is_remnant`), POs, `credit_notes`, `cut_piece_bundles`, `supplier_payments`.
- `009_saas_layer` – `011_saas_billing`: SaaS plans, team invites, AI quota metering, `audit_logs`, per-tenant WhatsApp Cloud API config, SaaS billing/Khalti checkout.
- `012_weaving_vertical`: Complete grey-fabric weaving schema (12 tables + `thans.stock_source` & `thans.weaving_roll_id`).
- `013_acid_constraints`: Hardened DB triggers enforcing quotation stock availability (`SIGNAL SQLSTATE '45000'`) and immutable quotation lifecycle rules.
- `014_repair_beam_consumption`: Rebuilds `weaving_beams.warp_qty_consumed` from the yarn ledger.
- `015_processing_vertical`: Process lots. The screens and API were removed; the tables stay so old records are not lost.
- `016_yard_rolls_to_metres`, `017_adoption_tools`: Yard correction; import history and staff phone jobs.
- `018_weaving_knitting_depth`: Warp sets, knitting, workers, wages, machine stops and upkeep.

---

## 7. Quick Start & Verification

### 1. Install Dependencies & Configure Environment
```bash
npm install
cd frontend && npm install && cd ..
cp backend/.env.example backend/.env
# Configure MariaDB credentials, JWT_SECRET (>=32 chars), REDIS_URL,
# and GEMINI_API_KEY (AGENT_PROVIDER=gemini) or OPENAI_API_KEY + OPENAI_BASE_URL (AGENT_PROVIDER=openai)
```

Optional settings:

- `SECRETS_KEY`: encrypts saved WhatsApp tokens. Without it a key is derived from `JWT_SECRET`, so changing `JWT_SECRET` means entering the token again.
- `KHALTI_SECRET_KEY`, or `ESEWA_SECRET_KEY` with `ESEWA_MERCHANT_CODE`: online plan payments. Without them only bank transfer is offered.
- `BILLING_SANDBOX=1`: fake payments for local testing. Never set it on a live server.

### 2. Migrate Database & Optional Seed Data
```bash
npm run migrate
npm run migrate:status
# Optional sample dataset (local/dev only — rotate credentials immediately elsewhere):
mariadb -u <user> -p <db_name> < database/seed.sql
```

### 3. Start Backend & Frontend
```bash
npm start                     # Backend API on http://localhost:5000
cd frontend && npm run dev    # Frontend SPA on http://localhost:5173
```

### 4. Run Automated Tests & Checks
```bash
npm test                                  # 168 tests (Node test runner)
cd frontend && npm run build              # Vite production bundle check
npm run backup                            # Compressed MariaDB backup to backups/
k6 run tests/load/k6-erp-smoke.js         # Load test smoke script
```

---

## 8. GitHub Wiki Index

In-depth documentation lives in the **[GitHub Wiki](https://github.com/Rewant1908/CSE250-TextileQuotation/wiki)**:
- **[Home](https://github.com/Rewant1908/CSE250-TextileQuotation/wiki)** — System map & module navigation
- **[Grey-Fabric Weaving ERP](https://github.com/Rewant1908/CSE250-TextileQuotation/wiki/Grey-Fabric-Weaving-ERP)** — Masters, production queue, beams, loom shifts, roll QC, costing & variance
- **[ACID & Cross-Portal Sync](https://github.com/Rewant1908/CSE250-TextileQuotation/wiki/ACID-and-Cross-Portal-Sync)** — Lock ordering, MariaDB triggers, cache invalidation, `BroadcastChannel` sync
- **[Database Architecture](https://github.com/Rewant1908/CSE250-TextileQuotation/wiki/Database)** — All 46 tables, migrations `001`–`015`, constraints & indexes
- **[Order-to-Cash & Procurement](https://github.com/Rewant1908/CSE250-TextileQuotation/wiki/Order-to-Cash-and-Procurement)** — POs, Bale->Than breakdown, bundles, Bilty dispatch, Tax Invoices, FIFO collections & Credit Notes
- **[Multi-Agent AI Coordinator](https://github.com/Rewant1908/CSE250-TextileQuotation/wiki/Multi-Agent-AI-Coordinator)** — 13 specialists, 77 tools, confirmation gates, SSE runner & memory
- **[Multi-Tenant SaaS & Security](https://github.com/Rewant1908/CSE250-TextileQuotation/wiki/Security)** — RBAC permissions, `organization_id` isolation, SaaS billing, audit logs & WhatsApp Cloud API
- **[Node.js API & Architecture](https://github.com/Rewant1908/CSE250-TextileQuotation/wiki/Node-JS)** — Route reference, domain services & error conventions
- **[Frontend React & Vite](https://github.com/Rewant1908/CSE250-TextileQuotation/wiki/Frontend-%E2%80%94-React-&-Vite)** — Component architecture, portal routing & state synchronization
- **[Installation & Operations](https://github.com/Rewant1908/CSE250-TextileQuotation/wiki/Installation)** — Setup, migrations, Redis/BullMQ worker & troubleshooting
