import { useSyncExternalStore } from 'react'

/** Hash routes: `#/` (home) and `#/project/<id>` (editor). Hash routing keeps GitHub Pages happy. */
export type Route = { name: 'home' } | { name: 'editor'; projectId: string }

export function parseRoute(hash: string): Route {
  const m = /^#\/project\/([^/]+)/.exec(hash)
  return m ? { name: 'editor', projectId: decodeURIComponent(m[1]) } : { name: 'home' }
}

export function navigate(route: Route): void {
  location.hash = route.name === 'home' ? '#/' : `#/project/${encodeURIComponent(route.projectId)}`
}

const subscribe = (cb: () => void) => {
  window.addEventListener('hashchange', cb)
  return () => window.removeEventListener('hashchange', cb)
}

export function useRoute(): Route {
  const hash = useSyncExternalStore(subscribe, () => location.hash)
  return parseRoute(hash)
}
