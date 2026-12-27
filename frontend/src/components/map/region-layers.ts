import type { ExpressionSpecification, FilterSpecification, GeoJSONSource, Map } from 'maplibre-gl'
import type { toGeoJson } from '@/lib/geo'
import { FONT, type Ink } from './basemap'

type Collections = ReturnType<typeof toGeoJson>
const NOTHING = { type: 'FeatureCollection' as const, features: [] }

/** Clickable region outlines with their names. How they are filled is up to the page. */
export function addRegions(map: Map, ink: Ink, fill: { color: ExpressionSpecification | string; opacity: ExpressionSpecification | number }, names = true) {
  map.addSource('regions', { type: 'geojson', data: NOTHING, promoteId: 'code', tolerance: 0.2 })
  map.addSource('region-names', { type: 'geojson', data: NOTHING })
  map.addLayer({ id: 'region-fill', type: 'fill', source: 'regions', paint: { 'fill-color': fill.color, 'fill-opacity': fill.opacity, 'fill-antialias': false } })
  map.addLayer({
    id: 'region-line', type: 'line', source: 'regions',
    paint: { 'line-color': ink.outline, 'line-width': ['interpolate', ['linear'], ['zoom'], 4, 0.4, 12, 1.2], 'line-opacity': 0.7 },
  })
  map.addLayer({
    id: 'region-hover', type: 'line', source: 'regions', filter: ['==', ['get', 'code'], ''],
    paint: { 'line-color': ink.orange, 'line-width': 2.5 }, layout: { 'line-join': 'round' },
  })
  if (names) {
    map.addLayer({
      id: 'region-name', type: 'symbol', source: 'region-names', minzoom: 6,
      layout: { 'text-field': ['get', 'name'], 'text-font': FONT, 'text-size': 12, 'text-max-width': 8, 'text-padding': 4, 'symbol-sort-key': ['-', ['get', 'size']] },
      paint: { 'text-color': ink.label, 'text-halo-color': ink.halo, 'text-halo-width': 1.5 },
    })
  }
}

export function setRegions(map: Map, data: Collections) {
  map.getSource<GeoJSONSource>('regions')?.setData(data.areas)
  map.getSource<GeoJSONSource>('region-names')?.setData(data.labels)
}

/** Outlines the region under the pointer and reports it. Returns the clean-up. */
export function trackHover(map: Map, onHover: (code: string | null, at: { x: number; y: number }) => void) {
  let current: string | null = null
  const show = (code: string | null, at: { x: number; y: number }) => {
    if (code !== current) {
      current = code
      map.setFilter('region-hover', ['==', ['get', 'code'], code ?? ''] as FilterSpecification)
      map.getCanvas().style.cursor = code ? 'pointer' : ''
    }
    onHover(code, at)
  }
  const move = map.on('mousemove', 'region-fill', (e) => show((e.features?.[0]?.properties.code as string) ?? null, e.point))
  const leave = map.on('mouseleave', 'region-fill', (e) => show(null, e.point))
  return () => { move.unsubscribe(); leave.unsubscribe() }
}
