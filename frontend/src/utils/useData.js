import { useCallback, useEffect, useState } from 'react'
import API from '../api'
import { errorText } from './format'
import { useLiveSync } from './portalSync'

/** Loads `path` and keeps it fresh. Returns [data, error, reload]. A null path loads nothing. */
export function useData(path) {
    const [state, setState] = useState({ path: null, data: null, error: '' })
    const reload = useCallback(async () => {
        if (!path) return
        try {
            const { data } = await API.get(path)
            setState({ path, data, error: '' })
        } catch (err) {
            setState((s) => ({ path, data: s.path === path ? s.data : null, error: errorText(err) }))
        }
    }, [path])
    useEffect(() => { reload() }, [reload])
    useLiveSync(reload, Boolean(path))
    const current = state.path === path
    return [current ? state.data : null, current ? state.error : '', reload]
}

/** Shows a short confirmation at the bottom of the screen. */
export const toast = (text) => window.dispatchEvent(new CustomEvent('kt:toast', { detail: text }))

/** For one-click actions: runs a request, then shows the result or the reason it failed. */
export function useAction(done) {
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState('')
    const run = async (fn, message) => {
        setBusy(true)
        setError('')
        try {
            const result = await fn()
            if (message) toast(message)
            await done?.(result)
            return true
        } catch (err) {
            setError(errorText(err))
            return false
        } finally {
            setBusy(false)
        }
    }
    return { busy, error, run }
}
