import { useEffect, useRef } from 'react'

/**
 * Renders the actual Minecraft head from a skin texture.
 *
 * `dataUrl` is preferred: the main process downloads the PNG from Minecraft
 * Services and hands it over as a data URL, so canvas drawing never hits CORS.
 * A plain texture URL still works through a CSS crop, and a pixel-art Steve
 * head is used when no skin is available at all.
 */
export default function MinecraftAvatar({
  dataUrl,
  url,
  size = 34,
  rounded = 10,
  className = '',
  title,
}: {
  dataUrl?: string | null
  url?: string | null
  size?: number
  rounded?: number
  className?: string
  title?: string
}) {
  const ref = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = ref.current
    if (!canvas || !dataUrl) return
    const context = canvas.getContext('2d')
    if (!context) return
    let cancelled = false
    context.imageSmoothingEnabled = false
    context.clearRect(0, 0, size, size)

    const image = new Image()
    image.onload = () => {
      if (cancelled) return
      const scale = image.width / 64
      context.imageSmoothingEnabled = false
      context.clearRect(0, 0, size, size)
      // Base face at 8,8 then the hat overlay at 40,8.
      context.drawImage(image, 8 * scale, 8 * scale, 8 * scale, 8 * scale, 0, 0, size, size)
      context.drawImage(image, 40 * scale, 8 * scale, 8 * scale, 8 * scale, 0, 0, size, size)
    }
    image.src = dataUrl

    return () => {
      cancelled = true
    }
  }, [dataUrl, size])

  if (dataUrl) {
    return (
      <canvas
        ref={ref}
        width={size}
        height={size}
        className={`mc-avatar ${className}`}
        style={{ width: size, height: size, borderRadius: rounded }}
        title={title}
      />
    )
  }

  if (url) {
    return (
      <span
        className={`mc-avatar mc-avatar-crop ${className}`}
        style={{ width: size, height: size, borderRadius: rounded }}
        title={title}
      >
        <img
          src={url}
          alt=""
          draggable={false}
          style={{ width: size * 8, height: size * 8, left: -size, top: -size }}
        />
      </span>
    )
  }

  return (
    <span
      className={`mc-avatar mc-avatar-fallback ${className}`}
      style={{ width: size, height: size, borderRadius: rounded }}
      title={title}
      aria-hidden="true"
    >
      <svg viewBox="0 0 8 8" shapeRendering="crispEdges" width={size} height={size}>
        <rect width="8" height="8" fill="#c8946c" />
        <rect width="8" height="2" fill="#3b2416" />
        <rect y="2" width="2" height="2" fill="#3b2416" />
        <rect x="6" y="2" width="2" height="2" fill="#3b2416" />
        <rect y="4" width="1" height="3" fill="#a2704b" />
        <rect x="7" y="4" width="1" height="3" fill="#a2704b" />
        <rect x="1" y="3" width="2" height="2" fill="#f7f4ea" />
        <rect x="5" y="3" width="2" height="2" fill="#f7f4ea" />
        <rect x="2" y="4" width="1" height="1" fill="#3f5db3" />
        <rect x="5" y="4" width="1" height="1" fill="#3f5db3" />
        <rect x="3" y="5" width="2" height="1" fill="#b27f57" />
        <rect x="2" y="6" width="4" height="1" fill="#6b4230" />
        <rect y="7" width="8" height="1" fill="#7a4a35" />
      </svg>
    </span>
  )
}
