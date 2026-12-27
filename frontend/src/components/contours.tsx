import { useId, useMemo } from 'react'
import { contourPaths } from '@/lib/contours'
import { cn } from '@/lib/utils'

const W = 1200

/** Terrain unique to `seed`; the part left of `progress` (0–1) is inked in the marker colour. */
export function Contours({ seed, progress = 0, page = false, className }: {
  seed: number
  progress?: number
  page?: boolean // a whole page instead of a header strip
  className?: string
}) {
  const H = page ? 800 : 240
  const id = useId()
  const paths = useMemo(() => contourPaths(seed, W, H, page ? 16 : 10, page ? 14 : 10), [seed, H, page])
  return (
    <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid slice" aria-hidden="true"
      className={cn('pointer-events-none absolute inset-0 size-full', className)}>
      <clipPath id={id}>
        <rect width={W} height={H} className="origin-left transition-transform duration-700 ease-out"
          style={{ transform: `scaleX(${progress})` }} />
      </clipPath>
      <g fill="none" strokeWidth="1" className="stroke-contour">
        {paths.map((d, i) => <path key={i} d={d} vectorEffect="non-scaling-stroke" />)}
      </g>
      {progress > 0 && (
        <g fill="none" strokeWidth="1.25" className="stroke-primary" opacity="0.55" clipPath={`url(#${id})`}>
          {paths.map((d, i) => <path key={i} d={d} vectorEffect="non-scaling-stroke" />)}
        </g>
      )}
    </svg>
  )
}
