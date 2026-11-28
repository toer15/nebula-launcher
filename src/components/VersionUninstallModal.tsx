import { useState } from 'react'
import { AlertTriangle, Loader2, Trash2 } from 'lucide-react'
import type { AppContext } from '../App'
import Modal from './Modal'

function formatBytes(bytes: number) {
  if (!bytes) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB']
  let value = bytes
  let unit = 0
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024
    unit++
  }
  return `${value.toFixed(value >= 10 || unit === 0 ? 0 : 1)} ${units[unit]}`
}

export default function VersionUninstallModal({
  ctx,
  versionId,
  onClose,
  onUninstalled,
}: {
  ctx: AppContext
  versionId: string
  onClose: () => void
  onUninstalled?: () => void
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const uninstall = async () => {
    setBusy(true)
    setError(null)
    try {
      const result = await window.nebula.versions.uninstall(versionId)
      await ctx.refresh()
      onUninstalled?.()
      const freed = result.freedBytes > 0 ? ` · ${formatBytes(result.freedBytes)} freed` : ''
      const affected = result.affectedInstances.length
      const reinstall =
        affected > 0 ? ` · ${affected} instance${affected === 1 ? '' : 's'} need${affected === 1 ? 's' : ''} a reinstall` : ''
      ctx.notify(
        result.removed ? `Uninstalled Minecraft ${versionId}${freed}${reinstall}` : `No downloaded files found for Minecraft ${versionId}`,
        result.removed ? 'success' : 'info',
      )
      onClose()
    } catch (err: any) {
      setError(err?.message ?? 'Could not uninstall this version')
      setBusy(false)
    }
  }

  return (
    <Modal
      title={`Uninstall Minecraft ${versionId}?`}
      onClose={onClose}
      width={480}
      footer={
        <>
          <button className="btn ghost" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button className="btn danger" onClick={uninstall} disabled={busy}>
            {busy ? <Loader2 size={14} className="spin" /> : <Trash2 size={14} />}
            {busy ? 'Uninstalling…' : 'Uninstall files'}
          </button>
        </>
      }
    >
      <div className="hint" style={{ marginTop: 4 }}>
        This removes the downloaded game and loader files for this version from this PC. Your instances, worlds, mods,
        configs and backups stay on disk. Any instance using this version will need to download the files again before it
        can play.
      </div>
      {error && (
        <div className="inline-alert" style={{ marginTop: 14 }}>
          <AlertTriangle size={14} />
          <span>{error}</span>
        </div>
      )}
    </Modal>
  )
}
