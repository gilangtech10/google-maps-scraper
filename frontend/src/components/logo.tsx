/** Contour rings around a marker. Deliberately our own mark, not a Google pin. */
export function Logo({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden="true">
      <g fill="none" strokeWidth="1.9" className="stroke-success">
        <path d="M3.500 19.500C3.500 10.500 9 4 17.500 4S29 9.500 29 16 24 28 15.500 28 3.500 25.500 3.500 19.500Z" opacity=".4" />
        <path d="M8.500 18.800c0-5.600 3.300-10 8.500-10s7.300 3.300 7.300 7.500-3.300 7.500-8.500 7.500-7.300-1.700-7.300-5Z" opacity=".8" />
      </g>
      <circle cx="16.800" cy="16" r="3.600" className="fill-primary" />
    </svg>
  )
}
