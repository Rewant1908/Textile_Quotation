// Choices shared by the weaving and knitting forms.

export const PRIORITIES = [['normal', 'Normal'], ['high', 'High'], ['urgent', 'Urgent'], ['low', 'Low']]
export const SHIFTS = [['A', 'A'], ['B', 'B'], ['C', 'C'], ['DAY', 'Day'], ['NIGHT', 'Night']]
export const SHIFT_LENGTHS = [['480', '8 hours'], ['600', '10 hours'], ['720', '12 hours'], ['360', '6 hours']]
export const RESULTS = [['accepted', 'Good, put in stock'], ['hold', 'Hold'], ['rejected', 'Reject']]
export const GRADES = [['A', 'A'], ['B', 'B'], ['C', 'C'], ['Reject', 'Reject']]
export const REASONS = {
    warp_break: 'Warp break', weft_break: 'Weft break', beam_change: 'Beam change', yarn_break: 'Yarn break', needle_break: 'Broken needle', lycra_slip: 'Lycra slip',
    fabric_fault: 'Fabric fault', adjustment: 'Adjustment', mechanical: 'Mechanical', electrical: 'Electrical', no_yarn: 'No yarn', no_power: 'No power', no_worker: 'No worker', other: 'Other',
}
export const JOBS = { breakdown: 'Breakdown', service: 'Service', needle_change: 'Needle change', sinker_change: 'Sinker change', gaiting: 'Gaiting', knotting: 'Knotting' }

export const byId = (rows, key, label) => (rows || []).map((r) => [String(r[key]), typeof label === 'function' ? label(r) : r[label]])
export const plainError = (message) => Object.assign(new Error(message), { isPlain: true })

/** Fields for work sent to an outside weaver or knitter. */
export const outsideFields = (worker, unit, suppliers) => {
    const when = (f) => f.made_by === 'outside'
    return [
        { name: 'made_by', label: 'Made at', type: 'select', required: true, initial: 'own', options: [['own', 'Our own machines'], ['outside', `Outside ${worker}`]] },
        { name: 'supplier_id', label: `Outside ${worker}`, type: 'select', required: true, options: byId(suppliers, 'supplier_id', 'supplier_name'), none: 'Add them under Stock, Suppliers', when },
        { name: 'job_rate', label: 'Job charge', type: 'number', unit, when },
        { name: 'allowed_loss_pct', label: 'Allowed yarn loss', type: 'number', unit: '%', initial: '2', when },
    ]
}

/** Points per 100 square yards, and the grade that usually goes with it. */
export function fourPoint(points, meters, widthInches) {
    const area = Number(meters) * 1.09361 * (Number(widthInches) / 36)
    if (!(area > 0)) return null
    const score = Math.round((points * 1000) / area) / 10
    return { score, grade: score <= 20 ? 'A' : score <= 40 ? 'B' : 'C' }
}
