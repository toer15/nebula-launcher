import { useEffect, useMemo, useRef, useState } from 'react'
import { Check, Loader2 } from 'lucide-react'
import Modal from './Modal'
import type { AppContext } from '../App'
import type { LoaderOption } from '../types'

const TYPE_LABELS: Record<string, string> = {
  release: 'Releases',
  snapshot: 'Snapshots',
  old_beta: 'Beta',
  old_alpha: 'Alpha',
}

type VersionType = 'all' | 'release' | 'snapshot' | 'old_beta' | 'old_alpha'

const VERSION_TYPES: { key: VersionType; label: string }[] = [
  { key: 'all', label: 'All versions' },
  { key: 'release', label: 'Releases' },
  { key: 'snapshot', label: 'Snapshots' },
  { key: 'old_beta', label: 'Beta' },
  { key: 'old_alpha', label: 'Alpha' },
]

function versionGroups(versions: { id: string; type: string }[], search: string, versionType: VersionType) {
  const q = search.trim().toLowerCase()
  const filtered = versions.filter(
    (v) => (versionType === 'all' || v.type === versionType) && (!q || v.id.toLowerCase().includes(q)),
  )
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
  const [nameEdited, setNameEdited] = useState(false)
  const [mcVersion, setMcVersion] = useState(initialVersion ?? '')
  const [versions, setVersions] = useState<{ id: string; type: string }[]>([])
  const [versionSearch, setVersionSearch] = useState('')
  const [versionType, setVersionType] = useState<VersionType>('all')
  const [loader, setLoader] = useState('vanilla')
  const [loaderVersions, setLoaderVersions] = useState<LoaderOption[]>([])
  const [loaderVersion, setLoaderVersion] = useState('')
  const [busy, setBusy] = useState(false)
  const [loadingLoaders, setLoadingLoaders] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [copyFrom, setCopyFrom] = useState('')
  const [createdId, setCreatedId] = useState<string | null>(null)
  const [failedId, setFailedId] = useState<string | null>(null)
  const canceledRef = useRef(false)

  const copySources = ctx.instances.filter((entry) => entry.installed)
  const fixedVersion = Boolean(initialVersion)

  const groups = useMemo(
    () => versionGroups(versions, versionSearch, versionType),
    [versions, versionSearch, versionType],
  )
  const matchingVersions = groups.reduce((count, group) => count + group.items.length, 0)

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
      setLoadingLoaders(false)
      return
    }
    let cancelled = false
    setLoadingLoaders(true)
    setLoaderVersions([])
    setLoaderVersion('')
    ;(async () => {
      try {
        const list = await window.nebula.versions.loaders(loader, mcVersion)
        if (cancelled) return
        setLoaderVersions(list)
        setLoaderVersion(list[0]?.version ?? '')
      } catch {
        if (cancelled) return
        setLoaderVersions([])
        setLoaderVersion('')
      } finally {
        if (!cancelled) setLoadingLoaders(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [loader, mcVersion])

  useEffect(() => {
    // Keep the suggested name in sync with the chosen version and loader,
    // but never overwrite a name the player typed themselves.
    if (nameEdited || !mcVersion) return
    setName(loader === 'vanilla' ? `Minecraft ${mcVersion}` : `${loader} ${mcVersion}`)
  }, [mcVersion, loader, nameEdited])

  const loaderReady = loader === 'vanilla' || (!loadingLoaders && Boolean(loaderVersion))
  const activeInstall = busy && createdId
    ? ctx.downloads.find((entry) => entry.instanceId === createdId && entry.status === 'active')
    : undefined
  const installPercent = activeInstall
    ? Math.round(Math.min(1, Math.max(0, activeInstall.progress)) * 100)
    : 0

  const cancelInstall = async () => {
    if (!createdId) return
    canceledRef.current = true
    try {
      await window.nebula.install.cancel(createdId)
    } catch {
      /* the install may have just finished */
    }
    setBusy(false)
    onClose()
  }

  const complete = async (instanceId: string) => {
    if (copyFrom) {
      try {
        const count = await window.nebula.instances.copyContent(copyFrom, instanceId)
        ctx.notify(
          count > 0
            ? `Added ${count} item${count === 1 ? '' : 's'} from ${copySources.find((entry) => entry.id === copyFrom)?.name ?? 'that version'}`
            : 'That version had nothing to copy',
          count > 0 ? 'success' : 'info',
        )
      } catch (err: any) {
        // The version itself installed; copied content is a convenience and
        // must not make the successful install look like it failed.
        ctx.notify(err?.message ?? 'Could not copy content from that version', 'error')
      }
    }
    onClose()
    ctx.navigate({ name: 'instance', id: instanceId })
  }

  const retry = async () => {
    if (!failedId) return
    setBusy(true)
    setError(null)
    canceledRef.current = false
    try {
      const result = await ctx.install(failedId)
      if (canceledRef.current) return
      if (result.ok) {
        setFailedId(null)
        await complete(failedId)
      } else {
        setError(result.error ?? 'The download did not finish. Check your connection and try again.')
      }
    } catch (err: any) {
      setError(err?.message ?? 'The install did not finish. Try again.')
    } finally {
      if (!canceledRef.current) setBusy(false)
    }
  }

  const submit = async () => {
    if (!mcVersion) return
    if (!loaderReady) {
      setError(
        loader === 'vanilla'
          ? 'Choose a Minecraft version first.'
          : `No ${loader} build is available for Minecraft ${mcVersion}. Pick another loader or Minecraft version.`,
      )
      return
    }
    setBusy(true)
    setError(null)
    setCreatedId(null)
    setFailedId(null)
    canceledRef.current = false
    try {
      const result = await ctx.createInstance(
        {
          name: name || `Minecraft ${mcVersion}`,
          mcVersion,
          loader,
          loaderVersion: loader === 'vanilla' ? undefined : loaderVersion,
          install: true,
        },
        (created) => setCreatedId(created.id),
      )
      // Cancel closes the dialog and leaves the unfinished version in the
      // library, where its Install button can resume the download.
      if (canceledRef.current) return
      if (!result) {
        setError('Could not create this version. Please try again.')
        return
      }
      if (!result.installed) {
        // Keep the chooser open so the failure is visible and the same
        // instance can be retried without creating a duplicate.
        setFailedId(result.instance.id)
        setError(result.error ?? 'The download did not finish. Check your connection and try again.')
        return
      }
      await complete(result.instance.id)
    } catch (err: any) {
      setError(err?.message ?? 'Could not install this version')
    } finally {
      if (!canceledRef.current) setBusy(false)
    }
  }

  return (
    <Modal
      title={fixedVersion ? `Install Minecraft ${initialVersion}` : 'Install a version'}
      subtitle={
        fixedVersion
          ? 'Choose a name and an optional mod loader — the version is already picked.'
          : 'Pick a Minecraft version and an optional mod loader.'
      }
      onClose={() => {
        // Keep the dialog (and its progress) on screen until the install
        // finishes; the install runs in the main process either way.
        if (!busy) onClose()
      }}
      width={600}
      footer={
        <>
          <button className="btn ghost" onClick={busy ? cancelInstall : onClose} disabled={busy && !activeInstall}>
            {busy ? 'Cancel install' : 'Cancel'}
          </button>
          {failedId ? (
            <button className="btn primary" onClick={retry} disabled={busy}>
              {busy ? <Loader2 size={14} className="spin" /> : null}
              {busy ? 'Retrying…' : 'Retry install'}
            </button>
          ) : (
            <button className="btn primary" onClick={submit} disabled={busy || !mcVersion || !loaderReady}>
              {busy ? <Loader2 size={14} className="spin" /> : null}
              {busy ? 'Installing…' : 'Create & install'}
            </button>
          )}
        </>
      }
    >
      {error && (
        <div className="install-panel" style={{ borderColor: 'rgba(239,68,68,.4)', background: 'rgba(239,68,68,.08)' }}>
          {error}
        </div>
      )}

      {busy && activeInstall && (
        <div className="install-panel" aria-live="polite" style={{ position: 'sticky', top: 0, zIndex: 2 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}>
            <strong>{activeInstall.stage}</strong>
            <span>{activeInstall.current > 0 ? `${installPercent}%` : ''}</span>
          </div>
          <div className={`progress${activeInstall.current === 0 ? ' indeterminate' : ''}`}>
            <i style={{ width: `${installPercent}%` }} />
          </div>
          <span>{activeInstall.detail}</span>
        </div>
      )}

      <div className="field">
        <label>Name</label>
        <input
          className="input"
          value={name}
          onChange={(e) => {
            setName(e.target.value)
            setNameEdited(true)
          }}
          placeholder="Minecraft 1.21.4"
        />
      </div>

      {fixedVersion ? (
        <div className="field">
          <label>Minecraft version</label>
          <div className="install-panel" style={{ margin: 0, display: 'flex', flexDirection: 'column', gap: 4 }}>
            <strong>{initialVersion}</strong>
            <span>This version is already selected — no need to pick it again.</span>
          </div>
        </div>
      ) : (
        <div className="field">
          <label>Minecraft version</label>
          <input
            className="input"
            placeholder="Filter versions, e.g. 1.20 or 1.7.10"
            value={versionSearch}
            onChange={(e) => setVersionSearch(e.target.value)}
            style={{ marginBottom: 8 }}
          />
          <div className="chip-row" style={{ marginBottom: 8 }}>
            {VERSION_TYPES.map((type) => (
              <button
                key={type.key}
                type="button"
                className={`chip${versionType === type.key ? ' active' : ''}`}
                onClick={() => setVersionType(type.key)}
              >
                {type.label}
              </button>
            ))}
          </div>
          <div className="version-picker-meta">
            <span>{matchingVersions.toLocaleString()} versions</span>
            <span>Selected: {mcVersion || '—'}</span>
          </div>
          <div className="version-picker" role="listbox" aria-label="Minecraft versions">
            {groups.length === 0 ? (
              <div className="version-picker-empty">No versions match that search.</div>
            ) : (
              groups.map((group) => (
                <div key={group.label} className="version-group">
                  <div className="version-group-label">{group.label}</div>
                  {group.items.map((v) => (
                    <button
                      key={v.id}
                      type="button"
                      role="option"
                      aria-selected={mcVersion === v.id}
                      className={`version-option${mcVersion === v.id ? ' active' : ''}`}
                      onClick={() => setMcVersion(v.id)}
                    >
                      <span>{v.id}</span>
                      {mcVersion === v.id && <Check size={13} />}
                    </button>
                  ))}
                </div>
              ))
            )}
          </div>
        </div>
      )}

      <div className="field">
        <label>Mod loader</label>
        <div className="loader-row">
          {LOADERS.map((l) => (
            <button
              key={l.id}
              className={`chip${loader === l.id ? ' active' : ''}`}
              onClick={() => setLoader(l.id)}
              type="button"
              title={l.hint}
            >
              {l.label}
            </button>
          ))}
        </div>
        <p className="hint" style={{ marginTop: 6 }}>
          {LOADERS.find((entry) => entry.id === loader)?.hint}. You can change the loader later from the version’s settings.
        </p>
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
      {copySources.length > 0 && (
        <div className="field">
          <label>Add everything you had</label>
          <select className="select" value={copyFrom} onChange={(e) => setCopyFrom(e.target.value)}>
            <option value="">Nothing — start with empty folders</option>
            {copySources.map((source) => (
              <option key={source.id} value={source.id}>
                {source.name} · {source.mcVersion}
              </option>
            ))}
          </select>
          <p className="hint" style={{ marginTop: 6 }}>
            Copies every mod, resource pack, shader pack and data pack from that version into this new one. This version keeps its own separate copies.
          </p>
        </div>
      )}
    </Modal>
  )
}
