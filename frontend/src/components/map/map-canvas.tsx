import 'maplibre-gl/dist/maplibre-gl.css'
import { useQuery } from '@tanstack/react-query'
import { AttributionControl, Map, type MapOptions, NavigationControl, type PaddingOptions, ScaleControl, setWorkerUrl } from 'maplibre-gl'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url'
import { type ReactNode, useEffect, useRef, useState } from 'react'
import { useSettings } from '@/hooks/queries'
import { api } from '@/lib/api'
import { type Bounds, INDONESIA, toGeoJson } from '@/lib/geo'
import { usePalette, useResolvedTheme } from '@/lib/theme'
import { cn } from '@/lib/utils'
import { basemap, type Ink, inkOf } from './basemap'

setWorkerUrl(workerUrl)

export interface MapView {
  map: Map
  ink: Ink
}

interface Props {
  streets?: boolean
  labels?: boolean
  bounds?: Bounds
  padding?: number | PaddingOptions
  options?: Partial<MapOptions>
  className?: string
  label: string
  /** Adds the page's own layers. Runs again with a fresh map whenever the theme changes; may return a clean-up. */
  onReady: (view: MapView) => void | (() => void)
  children?: ReactNode
}

/** A themed map of Indonesia. A theme change rebuilds the map in place, keeping the view. */
export function MapCanvas({ streets: wanted = true, labels = true, bounds = INDONESIA, padding = 24, options, className, label, onReady, children }: Props) {
  const box = useRef<HTMLDivElement>(null)
  const theme = useResolvedTheme()
  const palette = usePalette()
  const streets = useSettings().street_map && wanted
  const camera = useRef<Pick<MapOptions, 'center' | 'zoom'> | null>(null)
  const ready = useRef(onReady)
  const start = useRef({ bounds, fitBoundsOptions: { padding } })
  const [failed, setFailed] = useState(false)
  const provinces = useQuery({
    queryKey: ['province-outlines'], queryFn: async () => toGeoJson(await api.shapes({ level: 0 })).areas, staleTime: Infinity,
  }).data
  useEffect(() => {
    ready.current = onReady
  })

  useEffect(() => {
    if (!box.current || !provinces) return
    const ink = inkOf(theme, palette)
    let map: Map
    try {
      map = new Map({
        container: box.current,
        style: basemap(ink, provinces, { streets, labels }),
        ...(camera.current ?? start.current),
        minZoom: 3.2, maxZoom: 18.5, maxBounds: [80, -24, 156, 20], renderWorldCopies: false, dragRotate: false, pitchWithRotate: false,
        touchPitch: false, attributionControl: false, fadeDuration: 120, ...options,
      })
    } catch {
      setFailed(true) // no WebGL on this computer
      return
    }
    map.touchZoomRotate.disableRotation()
    map.keyboard.disableRotation()
    if (options?.interactive !== false) {
      map.addControl(new NavigationControl({ showCompass: false }), 'top-right')
      if (streets) map.addControl(new ScaleControl({ maxWidth: 90 }), 'bottom-left')
    }
    if (streets) {
      map.addControl(new AttributionControl({ compact: false }), 'bottom-right')
      // the street data draws the sea itself, so once it arrives everything else is land
      const online = () => {
        if (!map.isSourceLoaded('streets') || !map.querySourceFeatures('streets', { sourceLayer: 'water' }).length) return
        map.off('idle', online)
        map.setPaintProperty('background', 'background-color', ink.land)
      }
      map.on('idle', online)
    }
    map.once('idle', () => map.triggerRepaint()) // the very first frame can get lost while the page is still being laid out
    map.on('error', () => {}) // offline: the outlines keep working without street tiles
    let cleanUp: void | (() => void)
    map.once('style.load', () => { cleanUp = ready.current({ map, ink }) })
    return () => {
      camera.current = { center: map.getCenter(), zoom: map.getZoom() }
      cleanUp?.()
      map.remove()
    }
  }, [theme, palette, provinces, streets, labels, options])

  return (
    <div className={cn('relative min-h-0 min-w-0 flex-1 overflow-hidden', className)}>
      {failed ? <p className="p-5 text-sm text-muted-foreground">The map needs WebGL, which is turned off on this computer.</p>
        : <div ref={box} role="region" aria-label={label} className="size-full" />}
      {children}
    </div>
  )
}
