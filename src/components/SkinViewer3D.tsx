import { useEffect, useRef, useState } from 'react'
import { IdleAnimation, SkinViewer, WalkingAnimation } from 'skinview3d'
import type { SkinModel } from '../types'

export type ViewerAnimation = 'idle' | 'walk' | 'none'

export default function SkinViewer3D({
  skinUrl,
  model,
  animation = 'idle',
  autoRotate = true,
  width = 300,
  height = 360,
}: {
  skinUrl?: string
  model?: SkinModel
  animation?: ViewerAnimation
  autoRotate?: boolean
  width?: number
  height?: number
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const viewerRef = useRef<SkinViewer | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loaded, setLoaded] = useState(false)
  const [dragging, setDragging] = useState(false)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    let viewer: SkinViewer | null = null
    try {
      viewer = new SkinViewer({ canvas, width, height, skin: undefined })
      viewer.controls.enablePan = false
      viewer.controls.enableDamping = true
      viewer.controls.minDistance = 30
      viewer.controls.maxDistance = 110
      viewer.autoRotate = autoRotate
      viewer.animation = animation === 'walk' ? new WalkingAnimation() : animation === 'idle' ? new IdleAnimation() : null
      viewer.fov = 40
      viewerRef.current = viewer
    } catch (err: any) {
      setError(err?.message ?? '3D preview unavailable')
    }

    return () => {
      try {
        viewer?.dispose()
      } catch {
        /* ignore */
      }
      viewerRef.current = null
    }
    // The viewer is created once; skin/animation updates happen below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    const viewer = viewerRef.current
    if (!viewer) return
    if (!skinUrl) {
      setLoaded(false)
      return
    }
    let cancelled = false
    setLoaded(false)
    setError(null)
    viewer
      .loadSkin(skinUrl, { model: model === 'slim' ? 'slim' : model === 'classic' ? 'default' : 'auto-detect' })
      .then(() => {
        if (!cancelled) setLoaded(true)
      })
      .catch(() => {
        if (!cancelled) setError('Could not load this skin texture')
      })
    return () => {
      cancelled = true
    }
  }, [skinUrl, model])

  useEffect(() => {
    const viewer = viewerRef.current
    if (!viewer) return
    viewer.animation =
      animation === 'walk' ? new WalkingAnimation() : animation === 'idle' ? new IdleAnimation() : null
  }, [animation])

  useEffect(() => {
    const viewer = viewerRef.current
    if (!viewer) return
    viewer.autoRotate = autoRotate && !dragging
  }, [autoRotate, dragging])

  useEffect(() => {
    const viewer = viewerRef.current
    if (!viewer) return
    viewer.width = width
    viewer.height = height
  }, [width, height])

  return (
    <div className="skin-viewer" style={{ width, height }}>
      <canvas
        ref={canvasRef}
        onPointerDown={() => setDragging(true)}
        onPointerUp={() => setDragging(false)}
        onPointerLeave={() => setDragging(false)}
      />
      {!loaded && !error && <div className="skin-viewer-hint">Loading preview…</div>}
      {error && <div className="skin-viewer-hint">{error}</div>}
      {loaded && <div className="skin-viewer-hint bottom">Drag to rotate</div>}
    </div>
  )
}
