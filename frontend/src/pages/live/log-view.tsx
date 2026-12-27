import { useEffect, useRef } from 'react'
import { cn } from '@/lib/utils'
import { useLive } from '@/store/live'

export function LogView() {
  const logs = useLive((s) => s.logs)
  const box = useRef<HTMLDivElement>(null)
  const pinned = useRef(true)
  useEffect(() => {
    if (pinned.current && box.current) box.current.scrollTop = box.current.scrollHeight
  }, [logs])
  return (
    <div ref={box} role="log" tabIndex={0} aria-label="Log"
      onScroll={(e) => {
        const el = e.currentTarget
        pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24
      }}
      className="selectable h-full overflow-y-auto px-5 py-3 font-mono text-xs leading-5 outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset">
      {logs.length === 0 && <span className="text-muted-foreground">No messages yet.</span>}
      {logs.map((line, i) => (
        <div key={i} className={cn('break-words whitespace-pre-wrap', /\[error\]|FAILED/.test(line) ? 'text-destructive'
          : /\[(limit|rate)\]/.test(line) ? 'text-warning' : 'text-muted-foreground')}>
          {line}
        </div>
      ))}
    </div>
  )
}
