import { useQuery } from '@tanstack/react-query'
import { type Map, Marker } from 'maplibre-gl'
import { useEffect } from 'react'
import { placeQuery } from '@/hooks/queries'

const PIN = `<svg viewBox="0 0 32 42" class="h-10.5 w-8 origin-bottom fill-primary stroke-card drop-shadow-md animate-in zoom-in-50 slide-in-from-top-3 duration-200">
  <path stroke-width="2" d="M16 41C16 41 30 25.5 30 15.5a14 14 0 1 0-28 0C2 25.5 16 41 16 41Z"/><circle cx="16" cy="15.5" r="5" class="fill-card stroke-none"/></svg>`

/** Puts a pin on the selected place for as long as it is selected, and with `follow` moves the map when it is out of sight. */
export function usePin(map: Map | undefined, key: string | null, follow = true) {
  const place = useQuery({ ...placeQuery(key ?? ''), enabled: !!key }).data
  const [lng, lat] = place && place.key === key ? [place.lng, place.lat] : [null, null]
  useEffect(() => {
    if (!map || lng === null || lat === null) return
    const element = document.createElement('div')
    element.className = 'pointer-events-none'
    element.innerHTML = PIN
    const marker = new Marker({ element, anchor: 'bottom' }).setLngLat([lng, lat]).addTo(map)
    if (follow && !map.getBounds().contains([lng, lat])) map.easeTo({ center: [lng, lat], zoom: Math.max(15, map.getZoom()) })
    return () => { marker.remove() }
  }, [map, lng, lat, follow])
  return place
}
