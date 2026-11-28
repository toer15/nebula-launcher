import { useCallback, useEffect, useState } from 'react'
import type { Instance, InstalledContent } from '../types'

/** Tracks the content installed in one version, keyed by project id. */
export function useInstalledContent(instanceId: string | undefined) {
  const [installed, setInstalled] = useState<Record<string, InstalledContent>>({})

  const reload = useCallback(async () => {
    if (!instanceId) {
      setInstalled({})
      return
    }
    try {
      const list = await window.nebula.content.list(instanceId)
      const map: Record<string, InstalledContent> = {}
      for (const entry of list) if (entry.projectId) map[entry.projectId] = entry
      setInstalled(map)
    } catch {
      setInstalled({})
    }
  }, [instanceId])

  useEffect(() => {
    void reload()
  }, [reload])

  return { installed, reload }
}

/** Finds the version (instance) a modpack was installed as, if any. */
export function installedPack(
  instances: Instance[],
  projectId: string | number,
  provider: 'modrinth' | 'curseforge' = 'modrinth',
) {
  return (
    instances.find(
      (entry) =>
        entry.modpack &&
        entry.modpack.projectId === String(projectId) &&
        (entry.modpack.provider ?? 'modrinth') === provider,
    ) ?? null
  )
}
