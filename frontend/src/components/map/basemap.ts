import type { FeatureCollection } from 'geojson'
import type { LayerSpecification, Map, StyleSpecification } from 'maplibre-gl'
import { BANDS, type DotStyle } from '@/lib/dots'
import { FAMILIES } from '@/lib/kinds'
import { PALETTES, retint } from '@/lib/palette'
import type { Palette } from '@/lib/types'

const STREETS = 'https://tiles.openfreemap.org/planet'
export const FONT = ['Geist Variable', 'sans-serif']

const INK = {
  light: {
    sea: '#d3e2de', land: '#f4f7f4', wood: '#e6eee5', building: '#e7ece8', road: '#ffffff', major: '#ffffff', casing: '#d8e1db',
    line: '#9db3a8', label: '#51665c', name: '#26352e', halo: '#f7faf8', green: '#1f8a62', orange: '#c2501c', outline: '#7c968a',
  },
  dark: {
    sea: '#0a1210', land: '#14201c', wood: '#17261f', building: '#1b2a25', road: '#22332d', major: '#2d423a', casing: '#101a17',
    line: '#48625a', label: '#93aca1', name: '#dbe6e0', halo: '#0f1916', green: '#4fc596', orange: '#fb8c4c', outline: '#5b786d',
  },
}
const FIRST_LABEL = 'road-name'
/** The layer to put data under, so street and town names stay readable. */
export const belowLabels = (map: Map) => (map.getLayer(FIRST_LABEL) ? FIRST_LABEL : undefined)
export type Ink = (typeof INK)['dark'] & { groups: Record<DotStyle['by'], string[]> }

/** The map's colours in the chosen palette: land, sea and labels follow the greys of the app. */
export function inkOf(theme: 'light' | 'dark', palette: Palette): Ink {
  const { shift, tint, [theme]: colours } = PALETTES[palette]
  const ink = Object.fromEntries(Object.entries(INK[theme]).map(([k, hex]) => [k, retint(hex, shift, tint)])) as (typeof INK)['dark']
  return { ...ink, green: colours.data, orange: colours.accent, groups: { kind: FAMILIES.map((f) => f[theme]), score: BANDS.map((b) => b[theme]) } }
}

const width = (...stops: number[]) => ['interpolate', ['exponential', 1.5], ['zoom'], ...stops] as never
const ofClass = (...names: string[]) => ['match', ['get', 'class'], names, true, false] as never

function streets(ink: Ink, labels: boolean): LayerSpecification[] {
  const road = (id: string, classes: string[], minzoom: number, color: string, w: unknown, extra = 0): LayerSpecification => ({
    id, type: 'line', source: 'streets', 'source-layer': 'transportation', minzoom, filter: ofClass(...classes),
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': color, 'line-width': w as never, 'line-gap-width': extra },
  })
  const place = (id: string, classes: string[], minzoom: number, maxzoom: number, size: number): LayerSpecification => ({
    id, type: 'symbol', source: 'streets', 'source-layer': 'place', minzoom, maxzoom, filter: ofClass(...classes),
    layout: { 'text-field': ['coalesce', ['get', 'name:id'], ['get', 'name']], 'text-font': FONT, 'text-size': size, 'text-max-width': 7, 'text-padding': 8 },
    paint: { 'text-color': ink.label, 'text-halo-color': ink.halo, 'text-halo-width': 1.4 },
  })
  return [
    { id: 'wood', type: 'fill', source: 'streets', 'source-layer': 'landcover', filter: ofClass('wood', 'grass'), paint: { 'fill-color': ink.wood } },
    { id: 'water', type: 'fill', source: 'streets', 'source-layer': 'water', paint: { 'fill-color': ink.sea } },
    { id: 'waterway', type: 'line', source: 'streets', 'source-layer': 'waterway', minzoom: 9, paint: { 'line-color': ink.sea, 'line-width': width(9, 0.5, 16, 5) } },
    { id: 'building', type: 'fill', source: 'streets', 'source-layer': 'building', minzoom: 14.5, paint: { 'fill-color': ink.building } },
    road('road-minor', ['minor', 'service', 'tertiary'], 12.5, ink.road, width(12.5, 0.4, 15, 2.5, 18, 12)),
    road('road-main-casing', ['primary', 'secondary', 'trunk', 'motorway'], 11, ink.casing, 1, 0),
    road('road-main', ['primary', 'secondary', 'trunk'], 8, ink.major, width(8, 0.5, 13, 2.2, 18, 18)),
    road('road-motorway', ['motorway'], 6, ink.major, width(6, 0.7, 13, 3.4, 18, 22)),
    { id: 'rail', type: 'line', source: 'streets', 'source-layer': 'transportation', minzoom: 11, filter: ofClass('rail', 'transit'),
      paint: { 'line-color': ink.line, 'line-width': 0.8, 'line-opacity': 0.6 } },
    { id: FIRST_LABEL, type: 'symbol', source: 'streets', 'source-layer': 'transportation_name', minzoom: 14,
      layout: { 'symbol-placement': 'line', 'text-field': ['get', 'name'], 'text-font': FONT, 'text-size': 11, 'symbol-spacing': 380 },
      paint: { 'text-color': ink.label, 'text-halo-color': ink.halo, 'text-halo-width': 1.2 } },
    ...(labels ? [place('suburb', ['suburb', 'village', 'quarter'], 12, 16, 11), place('town', ['town'], 9, 14, 12), place('city', ['city'], 5, 12, 13)] : []),
  ]
}

/** Our own drawing of OpenStreetMap data. Without it (or offline) the province outlines still make a map. */
export function basemap(ink: Ink, provinces: FeatureCollection | undefined, options: { streets: boolean; labels: boolean }): StyleSpecification {
  return {
    version: 8,
    sources: {
      provinces: { type: 'geojson', data: provinces ?? { type: 'FeatureCollection', features: [] } },
      ...(options.streets && { streets: { type: 'vector', url: STREETS } }),
    },
    layers: [
      { id: 'background', type: 'background', paint: { 'background-color': ink.sea } },
      { id: 'land', type: 'fill', source: 'provinces', paint: { 'fill-color': ink.land, 'fill-antialias': false } },
      ...(options.streets ? streets(ink, options.labels) : []),
      { id: 'province-line', type: 'line', source: 'provinces', maxzoom: 10, paint: { 'line-color': ink.line, 'line-width': 0.7, 'line-opacity': 0.7 } },
    ],
  }
}
