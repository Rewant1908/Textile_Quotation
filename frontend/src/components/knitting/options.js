export const TYPES = [['single_jersey', 'Single jersey'], ['rib', 'Rib'], ['interlock', 'Interlock'], ['jacquard', 'Jacquard'], ['fleece', 'Fleece'], ['flat', 'Flat knit']]
export const typeName = (t) => TYPES.find(([k]) => k === t)?.[1] || t
export const DEFECTS = [['Hole', 4], ['Needle line', 2], ['Dropped stitch', 4], ['Barre', 2], ['Lycra out', 2], ['Oil stain', 2], ['Yarn contamination', 1], ['Thick or thin yarn', 1], ['Press-off', 4]].map(([name, points]) => ({ name, points }))
export const STATUS = { planned: 'Planned', running: 'Knitting', completed: 'Completed', cancelled: 'Cancelled' }
export const machineSpec = (m) => `${Number(m.dia_inches)}″ ${m.gauge}G`
/** Machines that can knit this fabric. */
export const fits = (machines, fabric) => machines.filter((m) => fabric && m.status !== 'inactive' && Number(m.dia_inches) === Number(fabric.dia_inches) && m.gauge === fabric.gauge)
