import API from '../../api'
import { toast, useData } from '../../utils/useData'
import { FormDrawer } from '../ui/Kit'
import { byId } from '../mill/options'
import { fits, machineSpec } from './options'

/** Moves an order to a machine with the right diameter and gauge. */
export default function MachineForm({ order, onClose, onSaved }) {
    const [machines] = useData('/knitting/machines')
    if (!machines) return null
    return (
        <FormDrawer title={`Machine for ${order.order_number}`} onClose={onClose} initial={{ machine_id: order.machine_id ? String(order.machine_id) : '' }}
            fields={[{ name: 'machine_id', label: `Machines with ${machineSpec(order)}`, type: 'select', required: true, wide: true, none: 'No machine fits this fabric', options: byId(fits(machines.rows, order), 'machine_id', 'machine_code') }]}
            onSubmit={async (f) => { await API.post(`/knitting/orders/${order.knitting_order_id}/machine`, f); toast('Machine saved'); onSaved() }} />
    )
}
