import React, { useEffect, useRef } from 'react'

export type CompanionOrbState = 'idle' | 'listening' | 'transcribing' | 'thinking' | 'speaking'

export interface VoiceOrbCanvasProps {
  state: CompanionOrbState
  amplitudeRef: React.RefObject<number>
  compact?: boolean
}

export const VoiceOrbCanvas: React.FC<VoiceOrbCanvasProps> = ({
  state,
  amplitudeRef,
  compact = false
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const size = compact ? 104 : 136

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    const dpr = Math.min(2, window.devicePixelRatio || 1)
    canvas.width = size * dpr
    canvas.height = size * dpr

    const reducedMotion =
      window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches ||
      document.documentElement.getAttribute('data-motion') === 'off'

    let rafId: number | null = null
    let phase = 0

    const draw = (): void => {
      const styles = getComputedStyle(document.documentElement)
      const accent = styles.getPropertyValue('--accent-cobalt').trim() || '#7A86F8'
      const borderStrong = styles.getPropertyValue('--border-strong').trim() || '#383844'
      const surface = styles.getPropertyValue('--bg-surface-elevated').trim() || '#1C1C21'
      const muted = styles.getPropertyValue('--text-muted').trim() || '#9393A5'

      const amp = reducedMotion ? 0 : Math.min(1, Math.max(0, amplitudeRef.current ?? 0))
      const isActive = state === 'listening' || state === 'speaking'
      const isProcessing = state === 'transcribing' || state === 'thinking'

      ctx.save()
      ctx.scale(dpr, dpr)
      ctx.clearRect(0, 0, size, size)

      const cx = size / 2
      const cy = size / 2
      const baseR = size * 0.28

      // Outer precision blueprint guide ring
      ctx.beginPath()
      ctx.arc(cx, cy, baseR + (compact ? 14 : 18), 0, Math.PI * 2)
      ctx.strokeStyle = isActive || isProcessing ? accent : borderStrong
      ctx.globalAlpha = isActive ? 0.35 + amp * 0.45 : isProcessing ? 0.4 : 0.6
      ctx.lineWidth = 1
      ctx.setLineDash(isProcessing ? [4, 4] : [])
      if (isProcessing && !reducedMotion) {
        ctx.lineDashOffset = -phase * 8
      }
      ctx.stroke()
      ctx.setLineDash([])

      // Reactive waveform ring (subtle multi-harmonic modulation)
      const reactiveR = baseR + amp * (compact ? 9 : 13)
      ctx.beginPath()
      const segments = 48
      for (let i = 0; i <= segments; i++) {
        const theta = (i / segments) * Math.PI * 2
        const ripple =
          reducedMotion || !isActive
            ? 0
            : Math.sin(theta * 4 + phase * 3.2) * (1.2 + amp * 4.5) +
              Math.cos(theta * 7 - phase * 2.1) * (amp * 2.2)
        const r = reactiveR + ripple
        const x = cx + Math.cos(theta) * r
        const y = cy + Math.sin(theta) * r
        if (i === 0) ctx.moveTo(x, y)
        else ctx.lineTo(x, y)
      }
      ctx.closePath()
      ctx.globalAlpha = isActive ? 0.16 + amp * 0.18 : 0.08
      ctx.fillStyle = isActive ? accent : muted
      ctx.fill()
      ctx.globalAlpha = isActive ? 0.9 : 0.55
      ctx.strokeStyle = isActive || isProcessing ? accent : borderStrong
      ctx.lineWidth = 1.5
      ctx.stroke()

      // Inner core disc
      ctx.beginPath()
      ctx.arc(cx, cy, baseR * 0.68, 0, Math.PI * 2)
      ctx.globalAlpha = 1
      ctx.fillStyle = surface
      ctx.fill()
      ctx.strokeStyle = isActive ? accent : borderStrong
      ctx.lineWidth = 1.25
      ctx.stroke()

      // Center indicator dot
      ctx.beginPath()
      ctx.arc(cx, cy, isActive ? 4 + amp * 2.5 : 3, 0, Math.PI * 2)
      ctx.fillStyle = isActive || isProcessing ? accent : muted
      ctx.fill()

      ctx.restore()

      if (!reducedMotion && (isActive || isProcessing)) {
        phase += 0.045
        rafId = requestAnimationFrame(draw)
      }
    }

    draw()
    return () => {
      if (rafId !== null) cancelAnimationFrame(rafId)
    }
  }, [state, amplitudeRef, size, compact])

  return (
    <canvas
      ref={canvasRef}
      style={{ width: size, height: size }}
      aria-hidden="true"
      className="shrink-0 select-none"
    />
  )
}
