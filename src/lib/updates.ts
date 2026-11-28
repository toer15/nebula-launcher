import { useEffect, useState } from 'react'
import type { UpdateState } from '../types'

/** Live updater state from the main process, shared by the banner and Settings. */
export function useUpdateState() {
  const [state, setState] = useState<UpdateState | null>(null)

  useEffect(() => {
    let alive = true
    window.nebula.updates
      .get()
      .then((next) => {
        if (alive) setState(next)
      })
      .catch(() => {
        /* older build without the updater bridge */
      })
    const off = window.nebula.updates.onStatus((next) => {
      if (alive) setState(next)
    })
    return () => {
      alive = false
      off()
    }
  }, [])

  return state
}

export function updateStatusLabel(state: UpdateState | null | undefined) {
  switch (state?.status) {
    case 'checking':
      return 'Checking GitHub Releases…'
    case 'available':
      return state.availableVersion ? `Version ${state.availableVersion} is available` : 'Update available'
    case 'downloading':
      return `Downloading update${typeof state.percent === 'number' ? ` · ${Math.round(state.percent)}%` : ''}`
    case 'downloaded':
      return state.availableVersion ? `Version ${state.availableVersion} is ready to install` : 'Update ready to install'
    case 'not-available':
      return 'You are on the latest version'
    case 'error':
      return 'Update check failed'
    case 'disabled':
      return 'Updates are only available in the installed app'
    case 'unsupported':
      return 'Automatic updates are unavailable in the portable build'
    default:
      return 'Not checked yet'
  }
}

export function formatBytes(bytes: number | undefined) {
  if (!bytes) return '0 MB'
  return `${(bytes / (1024 * 1024)).toFixed(bytes > 10 * 1024 * 1024 ? 0 : 1)} MB`
}
