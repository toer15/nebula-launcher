import { useEffect, useState } from 'react'
import { Loader2 } from 'lucide-react'
import Modal from './Modal'
import type { AppContext } from '../App'
import type { LoaderOption } from '../types'

const TYPE_LABELS: Record<string, string> = {
  release: 'Releases',
  snapshot: 'Snapshots',
  old_beta: 'Beta',
  old_alpha: 'Alpha',
}

function versionGroups(versions: { id: string; type: string }[], search: string) {
  const q = search.trim().toLowerCase()
  const filtered = q ? versions.filter((v) => v.id.toLowerCase().includes(q)) : versions
  const order = ['release', 'snapshot', 'old_beta', 'old_alpha']
  const groups: { label: string; items: { id: string; type: string }[] }[] = []
  for (const type of order) {
    const items = filtered.filter((v) => v.type === type)
    if (items.length) groups.push({ label: TYPE_LABELS[type] ?? type, items })
  }
  return groups
}

const LOADERS = [
  { id: 'vanilla', label: 'Vanilla', hint: 'No mods' },
  { id: 'fabric', label: 'Fabric', hint: 'Lightweight' },
  { id: 'quilt', label: 'Quilt', hint: 'Fabric fork' },
  { id: 'forge', label: 'Forge', hint: 'Classic' },
  { id: 'neoforge', label: 'NeoForge', hint: 'Modern' },
]

export default function CreateInstanceModal({
  ctx,
  initialVersion,
  onClose,
}: {
  ctx: AppContext
  initialVersion?: string
  onClose: () => void
}) {
  const [name, setName] = useState('')
  const [mcVersion, setMcVersion] = useState(initialVersion ?? '')
  const [versions, setVersions] = useState<{ id: string; type: string }[]>([])
  const [versionSearch, setVersionSearch] = useState('')
  const [loader, setLoader] = useState('vanilla')
  const [loaderVersions, setLoaderVersions] = useState<LoaderOption[]>([])
  const [loaderVersion, setLoaderVersion] = useState('')
  const [busy, setBusy] = useState(false)
  const [loadingLoaders, setLoadingLoaders] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    ;(async () => {
      try {
        const data = await window.nebula.versions.list()
        setVersions(data.versions)
        const latestRelease = data.versions.find((v: any) => v.type === 'release')
        if (!initialVersion && latestRelease) setMcVersion(latestRelease.id)
      } catch (err: any) {
        setError(err?.message ?? 'Could not load versions')
      }
    })()
  }, [initialVersion])

  useEffect(() => {
    if (!mcVersion) return
    if (loader === 'vanilla') {
      setLoaderVersions([])
      setLoaderVersion('')
      return
    }
    setLoadingLoaders(true)
    ;(async () => {
      try {
        const list = await window.nebula.versions.loaders(loader, mcVersion)
        setLoaderVersions(list)
        setLoaderVersion(list[0]?.version ?? '')
      } catch {
        setLoaderVersions([])
        setLoaderVersion('')
      } finally {
        setLoadingLoaders(false)
      }
    })()
  }, [loader, mcVersion])

  useEffect(() => {
    if (!name && mcVersion) {
      const label = loader === 'vanilla' ? `Minecraft ${mcVersion}` : `${loader} ${mcVersion}`
      setName(label)
    }
  }, [mcVersion, loader])

  const submit = async () => {
    if (!mcVersion) return
    setBusy(true)
    setError(null)
    try {
      const instance = await ctx.createInstance({
        name: name || `Minecraft ${mcVersion}`,
        mcVersion,
        loader,
        loaderVersion: loader === 'vanilla' ? undefined : loaderVersion,
        install: true,
      })
      if (instance) {
        onClose()
        ctx.navigate({ name: 'instance', id: instance.id })
      }
    } catch (err: any) {
      setError(err?.message ?? 'Could not create instance')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      title="Create instance"
      subtitle="Pick a Minecraft version and an optional mod loader."
      onClose={onClose}
      width={600}
      footer={
        <>
          <button className="btn ghost" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button className="btn primary" onClick={submit} disabled={busy || !mcVersion}>
            {busy ? <Loader2 size={14} className="spin" /> : null}
            Create & install
          </button>
        </>
      }
    >
      {error && (
        <div className="install-panel" style={{ borderColor: 'rgba(239,68,68,.4)', background: 'rgba(239,68,68,.08)' }}>
          {error}
        </div>
      )}

      <div className="field">
        <label>Instance name</label>
        <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="My instance" />
      </div>

      <div className="field">
        <label>Minecraft version</label>
        <input
          className="input"
          placeholder="Filter versions, e.g. 1.20 or 1.7.10"
          value={versionSearch}
          onChange={(e) => setVersionSearch(e.target.value)}
          style={{ marginBottom: 8 }}
        />
        <select className="select" value={mcVersion} onChange={(e) => setMcVersion(e.target.value)}>
          {versionGroups(versions, versionSearch).map((group) => (
            <optgroup key={group.label} label={group.label}>
              {group.items.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.id}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
      </div>

      <div className="field">
        <label>Mod loader</label>
        <div className="loader-row">
          {LOADERS.map((l) => (
            <button
              key={l.id}
              className={`chip${loader === l.id ? ' active' : ''}`}
              onClick={() => setLoader(l.id)}
              type="button"
            >
              {l.label}
            </button>
          ))}
        </div>
      </div>

      {loader !== 'vanilla' && (
        <div className="field">
          <label>Loader build</label>
          {loadingLoaders ? (
            <div className="muted" style={{ fontSize: 12 }}>
              Loading builds…
            </div>
          ) : loaderVersions.length === 0 ? (
            <div className="muted" style={{ fontSize: 12 }}>
              No {loader} builds found for {mcVersion}.
            </div>
          ) : (
            <select className="select" value={loaderVersion} onChange={(e) => setLoaderVersion(e.target.value)}>
              {loaderVersions.map((v) => (
                <option key={v.version} value={v.version}>
                  {v.version} {v.stable ? '· stable' : ''}
                </option>
              ))}
            </select>
          )}
        </div>
      )}
    </Modal>
  )
}
