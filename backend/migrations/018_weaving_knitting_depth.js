// 018_weaving_knitting_depth.js — warping & sizing, loom efficiency, workers & piece wages, machine
// upkeep, outside weavers/knitters, and the knitting department.

const TAIL = 'ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci'
const org = (name) => `CONSTRAINT fk_${name}_org FOREIGN KEY (organization_id) REFERENCES organizations (organization_id) ON DELETE RESTRICT`

export async function up(conn, { log = console.log } = {}) {
    // ── Shared: workers, piece rates, wage runs ─────────────────────────────
    await conn.query(`
        CREATE TABLE IF NOT EXISTS mill_workers (
            worker_id INT NOT NULL AUTO_INCREMENT, organization_id INT UNSIGNED NOT NULL,
            worker_name VARCHAR(100) NOT NULL, phone VARCHAR(30) DEFAULT NULL,
            department ENUM('weaving','knitting','both') NOT NULL DEFAULT 'weaving',
            is_active TINYINT(1) NOT NULL DEFAULT 1, created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
            PRIMARY KEY (worker_id), UNIQUE KEY uq_mw_name (organization_id, worker_name), ${org('mw')}
        ) ${TAIL}`)
    await conn.query(`
        CREATE TABLE IF NOT EXISTS mill_wage_runs (
            wage_run_id INT NOT NULL AUTO_INCREMENT, organization_id INT UNSIGNED NOT NULL,
            department ENUM('weaving','knitting') NOT NULL, date_from DATE NOT NULL, date_to DATE NOT NULL,
            total_amount DECIMAL(14,2) NOT NULL, lines_json JSON NOT NULL, created_by VARCHAR(100) DEFAULT NULL,
            created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
            PRIMARY KEY (wage_run_id), KEY idx_mwr_org (organization_id, department, date_to), ${org('mwr')}
        ) ${TAIL}`)

    // ── Weaving masters ─────────────────────────────────────────────────────
    await conn.query(`
        ALTER TABLE fabric_constructions
            ADD COLUMN IF NOT EXISTS weave VARCHAR(40) DEFAULT NULL,
            ADD COLUMN IF NOT EXISTS total_ends INT DEFAULT NULL,
            ADD COLUMN IF NOT EXISTS reed_count DECIMAL(6,2) DEFAULT NULL,
            ADD COLUMN IF NOT EXISTS warp_crimp_pct DECIMAL(5,2) NOT NULL DEFAULT 0,
            ADD COLUMN IF NOT EXISTS weft_crimp_pct DECIMAL(5,2) NOT NULL DEFAULT 0,
            ADD COLUMN IF NOT EXISTS wage_basis ENUM('meter','thousand_picks') NOT NULL DEFAULT 'meter',
            ADD COLUMN IF NOT EXISTS wage_rate DECIMAL(10,4) DEFAULT NULL`)
    await conn.query(`
        ALTER TABLE weaving_looms
            ADD COLUMN IF NOT EXISTS target_efficiency_pct DECIMAL(5,2) NOT NULL DEFAULT 85,
            ADD COLUMN IF NOT EXISTS service_every_days INT DEFAULT NULL`)
    await conn.query(`
        ALTER TABLE weaving_production_orders
            ADD COLUMN IF NOT EXISTS made_by ENUM('own','outside') NOT NULL DEFAULT 'own',
            ADD COLUMN IF NOT EXISTS supplier_id INT(11) DEFAULT NULL,
            ADD COLUMN IF NOT EXISTS job_rate DECIMAL(10,2) DEFAULT NULL COMMENT 'Outside weaver charge per order unit',
            ADD COLUMN IF NOT EXISTS allowed_loss_pct DECIMAL(5,2) NOT NULL DEFAULT 0`)

    // ── Warping & sizing ────────────────────────────────────────────────────
    await conn.query(`
        CREATE TABLE IF NOT EXISTS weaving_warp_sets (
            warp_set_id INT NOT NULL AUTO_INCREMENT, organization_id INT UNSIGNED NOT NULL,
            set_number VARCHAR(40) NOT NULL, production_order_id INT(11) NOT NULL,
            total_ends INT NOT NULL, beams_planned INT NOT NULL, meters_per_beam DECIMAL(12,2) NOT NULL,
            sizing ENUM('own','outside','none') NOT NULL DEFAULT 'own', supplier_id INT(11) DEFAULT NULL,
            status ENUM('planned','warped','ready','cancelled') NOT NULL DEFAULT 'planned',
            warped_on DATE DEFAULT NULL, warped_by VARCHAR(100) DEFAULT NULL, warping_waste_kg DECIMAL(10,3) NOT NULL DEFAULT 0,
            sized_on DATE DEFAULT NULL, size_pickup_pct DECIMAL(5,2) DEFAULT NULL, sizing_waste_kg DECIMAL(10,3) NOT NULL DEFAULT 0,
            chemical_cost DECIMAL(12,2) NOT NULL DEFAULT 0, sizing_charge DECIMAL(12,2) NOT NULL DEFAULT 0,
            notes VARCHAR(500) DEFAULT NULL, created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
            PRIMARY KEY (warp_set_id), UNIQUE KEY uq_wws_number (organization_id, set_number),
            KEY idx_wws_order (organization_id, production_order_id), ${org('wws')},
            CONSTRAINT fk_wws_order FOREIGN KEY (production_order_id) REFERENCES weaving_production_orders (production_order_id) ON DELETE RESTRICT
        ) ${TAIL}`)
    await conn.query('ALTER TABLE weaving_beams ADD COLUMN IF NOT EXISTS warp_set_id INT DEFAULT NULL')

    // ── Shift log: efficiency and stops ─────────────────────────────────────
    await conn.query(`
        ALTER TABLE weaving_shift_entries
            ADD COLUMN IF NOT EXISTS worker_id INT DEFAULT NULL,
            ADD COLUMN IF NOT EXISTS shift_minutes INT NOT NULL DEFAULT 480,
            ADD COLUMN IF NOT EXISTS picks BIGINT DEFAULT NULL,
            ADD COLUMN IF NOT EXISTS efficiency_pct DECIMAL(6,2) DEFAULT NULL,
            ADD COLUMN IF NOT EXISTS wage_run_id INT DEFAULT NULL`)

    // ── Knitting ────────────────────────────────────────────────────────────
    await conn.query(`
        CREATE TABLE IF NOT EXISTS knitting_machines (
            machine_id INT NOT NULL AUTO_INCREMENT, organization_id INT UNSIGNED NOT NULL,
            machine_code VARCHAR(40) NOT NULL, machine_type ENUM('single_jersey','rib','interlock','jacquard','fleece','flat') NOT NULL DEFAULT 'single_jersey',
            dia_inches DECIMAL(5,1) NOT NULL, gauge INT NOT NULL, feeders INT NOT NULL, rpm DECIMAL(6,2) NOT NULL,
            target_efficiency_pct DECIMAL(5,2) NOT NULL DEFAULT 85, service_every_days INT DEFAULT NULL,
            location VARCHAR(80) DEFAULT NULL, status ENUM('active','maintenance','inactive') NOT NULL DEFAULT 'active',
            created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
            PRIMARY KEY (machine_id), UNIQUE KEY uq_km_code (organization_id, machine_code), ${org('km')}
        ) ${TAIL}`)
    await conn.query(`
        CREATE TABLE IF NOT EXISTS knitting_fabrics (
            fabric_id INT NOT NULL AUTO_INCREMENT, organization_id INT UNSIGNED NOT NULL,
            fabric_code VARCHAR(50) NOT NULL, fabric_name VARCHAR(160) NOT NULL,
            structure ENUM('single_jersey','rib','interlock','jacquard','fleece','flat') NOT NULL DEFAULT 'single_jersey',
            dia_inches DECIMAL(5,1) NOT NULL, gauge INT NOT NULL, stitch_length_mm DECIMAL(6,3) NOT NULL,
            gsm DECIMAL(6,1) NOT NULL, open_width_inches DECIMAL(5,1) NOT NULL COMMENT 'Full opened-out width, also for tubular rolls',
            fabric_form ENUM('tubular','open') NOT NULL DEFAULT 'tubular', loss_pct DECIMAL(5,2) NOT NULL DEFAULT 2,
            wage_rate DECIMAL(10,4) DEFAULT NULL COMMENT 'Piece rate per kg', product_id INT(11) DEFAULT NULL,
            is_active TINYINT(1) NOT NULL DEFAULT 1, created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
            PRIMARY KEY (fabric_id), UNIQUE KEY uq_kf_code (organization_id, fabric_code), ${org('kf')}
        ) ${TAIL}`)
    await conn.query(`
        CREATE TABLE IF NOT EXISTS knitting_fabric_yarns (
            fabric_id INT NOT NULL, yarn_spec_id INT(11) NOT NULL, organization_id INT UNSIGNED NOT NULL,
            share_pct DECIMAL(5,2) NOT NULL,
            PRIMARY KEY (fabric_id, yarn_spec_id), ${org('kfy')},
            CONSTRAINT fk_kfy_fabric FOREIGN KEY (fabric_id) REFERENCES knitting_fabrics (fabric_id) ON DELETE CASCADE,
            CONSTRAINT fk_kfy_spec FOREIGN KEY (yarn_spec_id) REFERENCES yarn_specs (yarn_spec_id) ON DELETE RESTRICT
        ) ${TAIL}`)
    await conn.query(`
        CREATE TABLE IF NOT EXISTS knitting_orders (
            knitting_order_id INT NOT NULL AUTO_INCREMENT, organization_id INT UNSIGNED NOT NULL,
            order_number VARCHAR(40) NOT NULL, fabric_id INT NOT NULL, machine_id INT DEFAULT NULL,
            planned_kg DECIMAL(12,3) NOT NULL, produced_kg DECIMAL(12,3) NOT NULL DEFAULT 0,
            due_date DATE DEFAULT NULL, priority ENUM('low','normal','high','urgent') NOT NULL DEFAULT 'normal',
            status ENUM('planned','running','completed','cancelled') NOT NULL DEFAULT 'planned',
            sales_order_id INT(11) DEFAULT NULL, customer_id INT(11) DEFAULT NULL,
            made_by ENUM('own','outside') NOT NULL DEFAULT 'own', supplier_id INT(11) DEFAULT NULL,
            job_rate DECIMAL(10,2) DEFAULT NULL COMMENT 'Outside knitter charge per kg', allowed_loss_pct DECIMAL(5,2) NOT NULL DEFAULT 2,
            selling_price_per_meter DECIMAL(10,2) DEFAULT NULL, notes VARCHAR(500) DEFAULT NULL,
            created_by INT(11) DEFAULT NULL, created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP, completed_at TIMESTAMP NULL DEFAULT NULL,
            PRIMARY KEY (knitting_order_id), UNIQUE KEY uq_ko_number (organization_id, order_number),
            KEY idx_ko_status (organization_id, status), ${org('ko')},
            CONSTRAINT fk_ko_fabric FOREIGN KEY (fabric_id) REFERENCES knitting_fabrics (fabric_id) ON DELETE RESTRICT,
            CONSTRAINT fk_ko_machine FOREIGN KEY (machine_id) REFERENCES knitting_machines (machine_id) ON DELETE RESTRICT
        ) ${TAIL}`)
    await conn.query(`
        CREATE TABLE IF NOT EXISTS knitting_shift_entries (
            knit_shift_id INT NOT NULL AUTO_INCREMENT, organization_id INT UNSIGNED NOT NULL,
            knitting_order_id INT NOT NULL, machine_id INT NOT NULL, report_date DATE NOT NULL,
            shift_name ENUM('A','B','C','DAY','NIGHT') NOT NULL DEFAULT 'A', worker_id INT DEFAULT NULL, operator_name VARCHAR(100) NOT NULL,
            produced_kg DECIMAL(12,3) NOT NULL DEFAULT 0, waste_kg DECIMAL(10,3) NOT NULL DEFAULT 0,
            shift_minutes INT NOT NULL DEFAULT 480, downtime_minutes INT NOT NULL DEFAULT 0, efficiency_pct DECIMAL(6,2) DEFAULT NULL,
            wage_run_id INT DEFAULT NULL, notes VARCHAR(500) DEFAULT NULL, created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
            PRIMARY KEY (knit_shift_id), UNIQUE KEY uq_kse (organization_id, knitting_order_id, machine_id, report_date, shift_name), ${org('kse')},
            CONSTRAINT fk_kse_order FOREIGN KEY (knitting_order_id) REFERENCES knitting_orders (knitting_order_id) ON DELETE RESTRICT,
            CONSTRAINT fk_kse_machine FOREIGN KEY (machine_id) REFERENCES knitting_machines (machine_id) ON DELETE RESTRICT
        ) ${TAIL}`)
    await conn.query(`
        CREATE TABLE IF NOT EXISTS knitting_rolls (
            knit_roll_id INT NOT NULL AUTO_INCREMENT, organization_id INT UNSIGNED NOT NULL,
            roll_code VARCHAR(40) NOT NULL, knitting_order_id INT NOT NULL, machine_id INT DEFAULT NULL,
            operator_name VARCHAR(100) DEFAULT NULL, weight_kg DECIMAL(10,3) NOT NULL, length_m DECIMAL(10,2) NOT NULL,
            length_source ENUM('measured','from_weight') NOT NULL DEFAULT 'from_weight', actual_gsm DECIMAL(6,1) DEFAULT NULL,
            warehouse_location VARCHAR(80) DEFAULT NULL, inspection_status ENUM('uninspected','accepted','hold','rejected') NOT NULL DEFAULT 'uninspected',
            grade ENUM('pending','A','B','C','Reject') NOT NULL DEFAULT 'pending', defects_json JSON DEFAULT NULL,
            inspected_by VARCHAR(100) DEFAULT NULL, inspected_at TIMESTAMP NULL DEFAULT NULL, qc_notes VARCHAR(500) DEFAULT NULL,
            than_id INT(11) DEFAULT NULL, idempotency_key VARCHAR(100) DEFAULT NULL, received_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
            PRIMARY KEY (knit_roll_id), UNIQUE KEY uq_kr_code (organization_id, roll_code), UNIQUE KEY uq_kr_idem (organization_id, idempotency_key),
            KEY idx_kr_order (organization_id, knitting_order_id), ${org('kr')},
            CONSTRAINT fk_kr_order FOREIGN KEY (knitting_order_id) REFERENCES knitting_orders (knitting_order_id) ON DELETE RESTRICT
        ) ${TAIL}`)
    await conn.query(`
        CREATE TABLE IF NOT EXISTS knitting_costs (
            cost_id INT NOT NULL AUTO_INCREMENT, organization_id INT UNSIGNED NOT NULL, knitting_order_id INT NOT NULL,
            cost_type ENUM('labor','overhead','power','job_charge','other') NOT NULL, amount DECIMAL(12,2) NOT NULL,
            description VARCHAR(255) DEFAULT NULL, incurred_date DATE NOT NULL, created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
            PRIMARY KEY (cost_id), KEY idx_kc_order (organization_id, knitting_order_id), ${org('kc')},
            CONSTRAINT fk_kc_order FOREIGN KEY (knitting_order_id) REFERENCES knitting_orders (knitting_order_id) ON DELETE RESTRICT
        ) ${TAIL}`)

    // ── Used by both departments ────────────────────────────────────────────
    await conn.query(`
        CREATE TABLE IF NOT EXISTS machine_stops (
            stop_id INT NOT NULL AUTO_INCREMENT, organization_id INT UNSIGNED NOT NULL,
            shift_entry_id INT(11) DEFAULT NULL, knit_shift_id INT DEFAULT NULL,
            reason VARCHAR(30) NOT NULL, stop_count INT NOT NULL DEFAULT 1, minutes INT NOT NULL DEFAULT 0,
            PRIMARY KEY (stop_id), KEY idx_ms_shift (organization_id, shift_entry_id), KEY idx_ms_knit (organization_id, knit_shift_id), ${org('ms')},
            CONSTRAINT fk_ms_shift FOREIGN KEY (shift_entry_id) REFERENCES weaving_shift_entries (shift_entry_id) ON DELETE CASCADE,
            CONSTRAINT fk_ms_knit FOREIGN KEY (knit_shift_id) REFERENCES knitting_shift_entries (knit_shift_id) ON DELETE CASCADE
        ) ${TAIL}`)
    await conn.query(`
        CREATE TABLE IF NOT EXISTS machine_jobs (
            job_id INT NOT NULL AUTO_INCREMENT, organization_id INT UNSIGNED NOT NULL,
            loom_id INT(11) DEFAULT NULL, machine_id INT DEFAULT NULL,
            kind ENUM('gaiting','knotting','breakdown','service','needle_change','sinker_change') NOT NULL,
            beam_id INT(11) DEFAULT NULL, started_at DATETIME NOT NULL, finished_at DATETIME DEFAULT NULL,
            done_by VARCHAR(100) DEFAULT NULL, parts_qty INT DEFAULT NULL, cost DECIMAL(12,2) NOT NULL DEFAULT 0, notes VARCHAR(500) DEFAULT NULL,
            PRIMARY KEY (job_id), KEY idx_mj_loom (organization_id, loom_id, started_at), KEY idx_mj_machine (organization_id, machine_id, started_at), ${org('mj')},
            CONSTRAINT fk_mj_loom FOREIGN KEY (loom_id) REFERENCES weaving_looms (loom_id) ON DELETE RESTRICT,
            CONSTRAINT fk_mj_machine FOREIGN KEY (machine_id) REFERENCES knitting_machines (machine_id) ON DELETE RESTRICT
        ) ${TAIL}`)
    await conn.query(`
        ALTER TABLE yarn_movements
            ADD COLUMN IF NOT EXISTS warp_set_id INT DEFAULT NULL,
            ADD COLUMN IF NOT EXISTS knitting_order_id INT DEFAULT NULL,
            ADD KEY IF NOT EXISTS idx_ym_knit (organization_id, knitting_order_id),
            ADD KEY IF NOT EXISTS idx_ym_warp_set (organization_id, warp_set_id)`)
    await conn.query(`
        ALTER TABLE thans
            MODIFY COLUMN stock_source ENUM('trader_bale','weaving_grey','processed','opening_stock','knitting') NOT NULL DEFAULT 'trader_bale',
            ADD COLUMN IF NOT EXISTS knit_roll_id INT DEFAULT NULL`)
    log('[migrate] 018_weaving_knitting_depth: completed!')
}
