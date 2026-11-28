import { useEffect, useRef } from 'react'

/**
 * Draws the front face of a Minecraft skin (the 8×8 head region at 8,8)
 * onto a canvas so avatars stay pixel-crisp at any size.
 */
export default function SkinHead({
  url,
  size = 48,
  className,
  fallback,
}: {
  url?: string | null
  size?: number
  className?: string
  fallback?: string
}) {
  const ref = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = ref.current
    if (!canvas) return
    const context = canvas.getContext('2d')
    if (!context) return
    context.imageSmoothingEnabled = false
    context.clearRect(0, 0, size, size)
    if (!url) return

    let cancelled = false
    const image = new Image()
    image.crossOrigin = 'anonymous'
    image.onload = () => {
      if (cancelled) return
      const scale = image.width / 64
      context.imageSmoothingEnabled = false
      context.clearRect(0, 0, size, size)
      context.drawImage(image, 8 * scale, 8 * scale, 8 * scale, 8 * scale, 0, 0, size, size)
      // Hat layer, if the skin has one.
      context.globalAlpha = 0.95
      context.drawImage(image, 40 * scale, 8 * scale, 8 * scale, 8 * scale, 0, 0, size, size)
      context.globalAlpha = 1
    }
    image.onerror = () => {
      /* keep the placeholder */
    }
    image.src = url

    return () => {
      cancelled = true
    }
  }, [url, size])

  if (!url && fallback) {
    return (
      <div className={className} style={{ width: size, height: size, display: 'grid', placeItems: 'center' }}>
        {fallback.slice(0, 1).toUpperCase()}
      </div>
    )
  }

  return <canvas ref={ref} width={size} height={size} className={className} />
}
