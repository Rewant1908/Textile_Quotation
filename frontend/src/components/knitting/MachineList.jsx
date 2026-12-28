import { useState } from 'react'
import API from '../../api'
import { go } from '../../utils/route'
import { toast, useData } from '../../utils/useData'
import { num, pct } from '../../utils/format'
import { Badge, FormDrawer, Page, Panel, Table } from '../ui/Kit'
import { machineSpec, TYPES, typeName } from './options'

export default function MachineList({ arg, canManage }) {
    const [data, error, reload] = useData('/knitting/machines')
    const [edit, setEdit] = useState(null)
    const row = edit || (arg === 'new' && canManage ? {} : null)
    const close = () => { setEdit(null); if (arg) go('knitting/machine-list') }
    const v = (k, d = '') => (row?.[k] === null || row?.[k] === undefined ? d : String(row[k]).replace(/\.0+$/, ''))
    return (
        <Page title="Knitting machines" error={error} actions={canManage && <a className="button is-main" href="#/knitting/machine-list/new">Add a machine</a>}>
            <Panel><Table rows={data?.rows} rowKey="machine_id" empty="No machines yet." onRow={canManage ? setEdit : undefined} columns={[
                { key: 'machine_code', label: 'Machine' }, { key: 'machine_type', label: 'Type', render: (m) => typeName(m.machine_type) }, { key: 'dia_inches', label: 'Size', render: machineSpec }, { key: 'feeders', label: 'Feeders', num: true },
                { key: 'rpm', label: 'RPM', num: true, render: (m) => num(m.rpm) }, { key: 'target_efficiency_pct', label: 'Target', num: true, render: (m) => pct(m.target_efficiency_pct) }, { key: 'location', label: 'Shed' },
                { key: 'status', label: 'Status', render: (m) => <Badge value={m.status} label={{ active: 'In use', maintenance: 'Stopped', inactive: 'Not in use' }[m.status]} /> },
            ]} /></Panel>
            {row && (
                <FormDrawer key={row.machine_id || 'new'} title={row.machine_id ? row.machine_code : 'Add a machine'} onClose={close} submit="Save machine" fields={[
                    { name: 'machine_code', label: 'Machine number', required: true, max: 40, initial: v('machine_code') }, { name: 'machine_type', label: 'Type', type: 'select', required: true, initial: v('machine_type', 'single_jersey'), options: TYPES },
                    { name: 'dia_inches', label: 'Diameter', type: 'number', required: true, unit: 'inches', initial: v('dia_inches') }, { name: 'gauge', label: 'Gauge', type: 'number', step: 1, required: true, unit: 'needles per inch', initial: v('gauge') },
                    { name: 'feeders', label: 'Feeders', type: 'number', step: 1, required: true, initial: v('feeders') }, { name: 'rpm', label: 'Speed', type: 'number', required: true, unit: 'rpm', initial: v('rpm') },
                    { name: 'target_efficiency_pct', label: 'Target efficiency', type: 'number', max: 100, unit: '%', initial: v('target_efficiency_pct', '85') }, { name: 'service_every_days', label: 'Service every', type: 'number', step: 1, unit: 'days', initial: v('service_every_days') }, { name: 'location', label: 'Shed', max: 80, initial: v('location') },
                ]} onSubmit={async (f) => { await (row.machine_id ? API.put(`/knitting/machines/${row.machine_id}`, f) : API.post('/knitting/machines', f)); toast('Machine saved'); reload() }} />
            )}
        </Page>
    )
}
