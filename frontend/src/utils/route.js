import { useSyncExternalStore } from 'react'

const listen = (cb) => { window.addEventListener('hashchange', cb); return () => window.removeEventListener('hashchange', cb) }
const read = () => window.location.hash.replace(/^#\/?/, '')

/** The address after #/, so refresh, back and shared links work. */
export const useRoute = () => useSyncExternalStore(listen, read)
export const go = (path) => { window.location.hash = `#/${path}` }
