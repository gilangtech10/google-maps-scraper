import type { GeoJSONSource, Map } from 'maplibre-gl'
import { api } from '@/lib/api'
import { type DotStyle, groupOf, isShown } from '@/lib/dots'
import { type PointSet, standouts } from '@/lib/geo'
import { KIND_ICONS } from '@/lib/kinds'
import { FONT, type Ink } from './basemap'

const FROM = 13 // zoom
const MOST = 400 // candidates; the map drops those that would overlap
const CELL = 34 // pixels between candidates
export const ICON = 24 // pixels wide
const LAYER = 'named-places'
const short = (name: string) => (name.length > 38 ? `${name.slice(0, 36).trimEnd()}…` : name)

/** A round icon, drawn at twice its size for sharp screens. */
function draw(kind: number, colour: string, edge: string): ImageData {
  const size = (ICON + 2) * 2
  const pen = new OffscreenCanvas(size, size).getContext('2d')!
  const disc = (radius: number, fill: string) => {
    pen.fillStyle = fill
    pen.beginPath()
    pen.arc(size / 2, size / 2, radius, 0, 7)
    pen.fill()
  }
  disc(size / 2 - 1, edge)
  disc(size / 2 - 4, colour)
  const scale = (ICON * 2 * 0.56) / 24
  pen.setTransform(scale, 0, 0, scale, size / 2 - 12 * scale, size / 2 - 12 * scale)
  pen.strokeStyle = edge
  pen.lineWidth = 2.4
  pen.lineCap = pen.lineJoin = 'round'
  pen.stroke(new Path2D(KIND_ICONS[kind]))
  return pen.getImageData(0, 0, size, size)
}

/**
 * Icons with a name for the places that matter most where there is room for them, over the dots of all the others.
 * MapLibre keeps them from covering each other; zooming in makes room for more.
 */
export class NamedPlaces {
  private map: Map
  private ink: Ink
  private names = new globalThis.Map<string, string>()
  private turn = 0

  constructor(map: Map, ink: Ink) {
    this.map = map
    this.ink = ink
    map.addSource(LAYER, { type: 'geojson', data: { type: 'FeatureCollection', features: [] } })
    map.addLayer({
      id: LAYER, type: 'symbol', source: LAYER, minzoom: FROM,
      layout: {
        'icon-image': ['get', 'icon'], 'icon-padding': 1, 'symbol-sort-key': ['get', 'rank'],
        'text-field': ['get', 'name'], 'text-font': FONT, 'text-size': 11.5, 'text-max-width': 9, 'text-line-height': 1.1, 'text-padding': 3,
        'text-variable-anchor': ['left', 'right', 'top', 'bottom'], 'text-radial-offset': 1.3, 'text-justify': 'auto', 'text-optional': true,
      },
      paint: { 'text-color': ink.name, 'text-halo-color': ink.halo, 'text-halo-width': 1.6 },
    })
  }

  private image(kind: number, group: number, by: DotStyle['by']) {
    const id = `place-${by}-${kind}-${group}`
    if (!this.map.hasImage(id)) this.map.addImage(id, draw(kind, this.ink.groups[by][group], this.ink.halo), { pixelRatio: 2 })
    return id
  }

  /** Chooses again, for a new view, other places or another style. */
  async update(set: PointSet | undefined, style: DotStyle) {
    const turn = ++this.turn
    const zoom = this.map.getZoom()
    const b = this.map.getBounds()
    const [dx, dy] = [(b.getEast() - b.getWest()) * 0.15, (b.getNorth() - b.getSouth()) * 0.15] // some extra, for while the map moves
    const chosen = !set || zoom < FROM ? []
      : standouts(set, [b.getWest() - dx, b.getSouth() - dy, b.getEast() + dx, b.getNorth() + dy], zoom, style.by === 'score' ? set.scores : set.busy, CELL, MOST, isShown(set, style))
    const show = () => this.map.getSource<GeoJSONSource>(LAYER)?.setData({
      type: 'FeatureCollection',
      features: chosen.map((i, rank) => {
        const key = set!.key(i)
        return {
          type: 'Feature', geometry: { type: 'Point', coordinates: set!.lngLat(i) },
          properties: { i, key, rank, name: this.names.get(key) ?? '', icon: this.image(set!.kinds[i], groupOf(set!.kinds[i], set!.scores[i], style), style.by) },
        }
      }),
    })
    show()
    const unknown = chosen.map((i) => set!.key(i)).filter((key) => !this.names.has(key))
    if (!unknown.length) return
    const cards = await api.cards(unknown).catch(() => [])
    for (const c of cards) this.names.set(c.key, short(c.name))
    if (turn === this.turn && cards.length) show()
  }

  /** The place whose icon or name is at this point of the screen. */
  at(point: { x: number; y: number }, set: PointSet): number | undefined {
    const hit = this.map.getLayer(LAYER) && this.map.queryRenderedFeatures([point.x, point.y], { layers: [LAYER] })[0]?.properties
    return hit && set.key(hit.i) === hit.key ? hit.i : undefined
  }
}
