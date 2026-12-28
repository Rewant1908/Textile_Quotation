// Textile calculations. Yarn counts are converted to English cotton count (Ne): 840 yards per hank, hanks per pound.

const GRAMS_PER_LB = 453.592;
const YARDS_PER_METER = 1.09361;
const INCHES_PER_METER = 39.3701;
const round = (n, d = 2) => Math.round((n + Number.EPSILON) * 10 ** d) / 10 ** d;

/** Reads "40s", "2/40s", "40s/2", "150D", "75/36D", "20 tex", "Nm 60". Returns the resultant Ne, or null. */
export function yarnNe(count, ply = 1) {
    const s = String(count || '').toLowerCase().replace(/\s+/g, '');
    const nums = (s.match(/\d+(\.\d+)?/g) || []).map(Number).filter((n) => n > 0);
    if (!nums.length) return null;
    const plies = Math.max(1, Number(ply) || 1);
    if (/dtex/.test(s)) return 5905.4 / (nums[0] * plies);
    if (/tex/.test(s)) return 590.54 / (nums[0] * plies);
    if (/\dd(en|\b|$)/.test(s) || /den/.test(s)) {
        // "75/36D" is 75 denier with 36 filaments; "2/150D" is two plies of 150.
        const twoPly = nums.length > 1 && nums[0] <= 4;
        return 5314.9 / (twoPly ? nums[0] * nums[1] : nums[0] * plies);
    }
    let single = nums[0];
    let folds = plies;
    if (nums.length > 1 && s.includes('/')) {
        // "2/40" and "40/2" both mean two plies of 40.
        single = Math.max(nums[0], nums[1]);
        folds = Math.min(nums[0], nums[1]);
    }
    return (/nm/.test(s) ? single * 0.5905 : single) / folds;
}

/** Weight in grams of `ends` yarns running one metre. */
const gramsPerMeter = (ends, ne) => (ends * YARDS_PER_METER * GRAMS_PER_LB) / (840 * ne);

export const warpKg = (ends, meters, ne) => (gramsPerMeter(ends, ne) * meters) / 1000;

export function loomMetersPerMinute(rpm, ppi) {
    return Number(rpm) / (Number(ppi) * INCHES_PER_METER);
}
export const picksInMeters = (meters, ppi) => Math.round(meters * Number(ppi) * INCHES_PER_METER);

export function wovenSpec({ epi, ppi, width_inches, warp_ne, weft_ne, warp_crimp_pct = 0, weft_crimp_pct = 0, total_ends, rpm, efficiency_pct = 85 }) {
    const ends = Number(total_ends) || Math.round(epi * width_inches);
    const warpG = gramsPerMeter(ends, warp_ne) * (1 + warp_crimp_pct / 100);
    // One metre of cloth holds ppi x 39.37 picks, each one cloth-width long.
    const weftG = gramsPerMeter((ppi * INCHES_PER_METER * width_inches) / INCHES_PER_METER, weft_ne) * (1 + weft_crimp_pct / 100);
    return {
        total_ends: ends,
        warp_kg_per_meter: round(warpG / 1000, 4),
        weft_kg_per_meter: round(weftG / 1000, 4),
        gsm: round((warpG + weftG) / (width_inches / INCHES_PER_METER), 1),
        loom_meters_per_day: rpm ? round(loomMetersPerMinute(rpm, ppi) * 1440 * (efficiency_pct / 100), 1) : null,
    };
}

const DOUBLE_BED = new Set(['rib', 'interlock', 'jacquard']);

/** Circular knitting output at 100% efficiency. */
export function knitKgPerHour({ dia_inches, gauge, feeders, rpm, stitch_length_mm, ne, structure }) {
    const needles = Math.PI * dia_inches * gauge * (DOUBLE_BED.has(structure) ? 2 : 1);
    const metersPerHour = (needles * feeders * rpm * 60 * stitch_length_mm) / 1000;
    return (metersPerHour * YARDS_PER_METER * GRAMS_PER_LB) / (840 * ne * 1000);
}

export const knitMeters = (kg, gsm, openWidthInches) => round((kg * 1000) / (gsm * (openWidthInches / INCHES_PER_METER)), 2);

/** Four-point system: penalty points per 100 square yards. */
export function pointsPer100SqYd(points, meters, widthInches) {
    const sqYd = meters * YARDS_PER_METER * (widthInches / 36);
    return sqYd > 0 ? round((points * 100) / sqYd, 1) : null;
}

export { round };
