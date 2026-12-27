import { useMutation } from '@tanstack/react-query'
import { PlayIcon } from 'lucide-react'
import { useState } from 'react'
import { useNavigate } from 'react-router'
import { toast } from 'sonner'
import { Confirm } from '@/components/confirm'
import { Button } from '@/components/ui/button'
import { Field, FieldContent, FieldDescription, FieldGroup, FieldLabel, FieldLegend, FieldSet } from '@/components/ui/field'
import { Spinner } from '@/components/ui/spinner'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { showError, useOptions, useSaveSettings, useSettings } from '@/hooks/queries'
import { api } from '@/lib/api'
import { estimate, parseKeywords } from '@/lib/estimate'
import { dec, minutesRange, num, plural } from '@/lib/format'
import { useLive } from '@/store/live'
import { useSelection } from '@/store/selection'

const LARGE_JOB = 30_000

const DEPTH_HINT: Record<string, string> = {
  Quick: 'Stops early. Finds most places.',
  Normal: 'Stops once new queries barely find anything.',
  Thorough: 'Keeps going until nothing new turns up.',
}

export function SetupPanel() {
  const navigate = useNavigate()
  const options = useOptions()
  const settings = useSettings()
  const save = useSaveSettings()
  const { codes, counts, mode, keywords: text, clear, setMode, setKeywords } = useSelection()
  const busy = useLive((s) => s.runner.job_id !== null)
  const [confirming, setConfirming] = useState(false)

  const keywords = mode === 'keyword' ? parseKeywords(text) : []
  const speed = options.data?.speeds.find((s) => s.name === settings.speed)
  const depth = options.data?.depths.find((d) => d.name === settings.depth)
  const est = estimate(codes.size, keywords.length, depth?.max_queries ?? 700, speed?.rate ?? 6)
  const cities = [...counts.keys()].filter((c) => c.split('.').length === 2).length
  const missing = codes.size === 0 ? 'Tick at least one region to start.'
    : mode === 'keyword' && !keywords.length ? 'Type at least one keyword.' : null

  const start = useMutation({
    mutationFn: () => api.createJob({
      villages: [...codes].sort(), keywords, depth: settings.depth, find_emails: settings.find_emails,
      fetch_details: settings.fetch_details,
    }),
    onSuccess: (r) => {
      if (r.outcome === 'queued') toast.success('Added to the queue', { description: 'It starts when the current job is done.' })
      else void navigate('/live')
      clear()
    },
    onError: showError('The scan could not start'),
  })

  return (
    <aside className="flex w-[18.5rem] shrink-0 xl:w-[21rem] flex-col border-l bg-card" aria-label="Scan setup">
      <div className="min-h-0 flex-1 overflow-y-auto p-5">
        <div className="mb-6 flex items-end justify-between">
          <div>
            <div className="text-3xl font-semibold tracking-tight tabular-nums">{num(codes.size)}</div>
            <div className="text-sm text-muted-foreground">
              {codes.size === 1 ? 'village selected' : 'villages selected'}{cities > 1 && ` in ${num(cities)} cities`}
            </div>
          </div>
          {codes.size > 0 && <Button variant="ghost" size="sm" onClick={clear}>Clear</Button>}
        </div>

        <FieldGroup>
          <Field>
            <FieldLabel id="mode-label">What to collect</FieldLabel>
            <ToggleGroup type="single" variant="outline" value={mode} aria-labelledby="mode-label" className="w-full"
              onValueChange={(v) => v && setMode(v as typeof mode)}>
              <ToggleGroupItem value="full_scan" className="flex-1">Full Scan</ToggleGroupItem>
              <ToggleGroupItem value="keyword" className="flex-1">Keywords</ToggleGroupItem>
            </ToggleGroup>
            {mode === 'full_scan' ? (
              <FieldDescription>
                Every kind of place. Starts from 240 categories, adds the ones it discovers, and stops when a village runs dry.
              </FieldDescription>
            ) : (
              <>
                <Textarea aria-label="Keywords" value={text} onChange={(e) => setKeywords(e.target.value)} rows={3}
                  placeholder="katering, toko roti, bengkel motor" />
                <FieldDescription>
                  {keywords.length ? `${plural(keywords.length, 'keyword')} searched in every village.` : 'Separate keywords with commas.'}
                </FieldDescription>
              </>
            )}
          </Field>

          {mode === 'full_scan' && (
            <Field>
              <FieldLabel id="depth-label">Scan depth</FieldLabel>
              <ToggleGroup type="single" variant="outline" value={settings.depth} aria-labelledby="depth-label" className="w-full"
                onValueChange={(v) => v && save({ depth: v })}>
                {options.data?.depths.map((d) => <ToggleGroupItem key={d.name} value={d.name} className="flex-1">{d.name}</ToggleGroupItem>)}
              </ToggleGroup>
              <FieldDescription>{DEPTH_HINT[settings.depth]}</FieldDescription>
            </Field>
          )}

          <Field>
            <FieldLabel id="speed-label">Speed</FieldLabel>
            <ToggleGroup type="single" variant="outline" value={settings.speed} aria-labelledby="speed-label" className="w-full"
              onValueChange={(v) => v && save({ speed: v })}>
              {options.data?.speeds.map((s) => <ToggleGroupItem key={s.name} value={s.name} className="flex-1">{s.name}</ToggleGroupItem>)}
            </ToggleGroup>
            <FieldDescription>
              {speed && `Up to ${num(speed.rate)} requests per second. `}Slows down by itself if Google pushes back.
            </FieldDescription>
          </Field>

          <FieldSet>
            <FieldLegend variant="label">When the scan is done</FieldLegend>
            <Field orientation="horizontal">
              <FieldContent>
                <FieldLabel htmlFor="find-emails">Find emails and socials</FieldLabel>
                <FieldDescription>Visits each place’s website.</FieldDescription>
              </FieldContent>
              <Switch id="find-emails" checked={settings.find_emails} onCheckedChange={(v) => save({ find_emails: v })} />
            </Field>
            <Field orientation="horizontal">
              <FieldContent>
                <FieldLabel htmlFor="fetch-details">Fetch full details</FieldLabel>
                <FieldDescription>Weekly hours, prices, rating breakdown. One request per place.</FieldDescription>
              </FieldContent>
              <Switch id="fetch-details" checked={settings.fetch_details} onCheckedChange={(v) => save({ fetch_details: v })} />
            </Field>
          </FieldSet>
        </FieldGroup>
      </div>

      <div className="flex flex-col gap-3 border-t p-5">
        <p className="text-sm" aria-live="polite">
          {missing ? <span className="text-muted-foreground">{missing}</span> : (
            <>
              <span className="font-medium">{minutesRange(...est.minutes)}</span>
              <span className="text-muted-foreground"> for about {num(est.requests[0])} – {num(est.requests[1])} requests</span>
            </>
          )}
        </p>
        <Button size="lg" disabled={!!missing || start.isPending}
          onClick={() => (est.requests[1] > LARGE_JOB ? setConfirming(true) : start.mutate())}>
          {start.isPending ? <Spinner data-icon="inline-start" /> : <PlayIcon data-icon="inline-start" />}
          {busy ? 'Add to queue' : 'Start scan'}
        </Button>
      </div>
      <Confirm open={confirming} onOpenChange={setConfirming} title="This is a big one"
        description={`It may need up to ${num(est.requests[1])} requests, or about ${dec(est.minutes[1] / 60)} hours. You can stop at any time and resume later from Jobs.`}
        action={busy ? 'Add to queue' : 'Start scan'} onConfirm={() => start.mutate()} />
    </aside>
  )
}
