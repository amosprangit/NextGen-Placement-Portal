import { useCallback, useEffect, useRef, useState } from 'react'
import { formStudioApi } from '../../lib/formStudioApi'

const NOTICE_TONES = {
  success: 'border-forest/30 bg-forest/5 text-forest',
  warning: 'border-amber/30 bg-amber/5 text-amber',
  error: 'border-rose-200 bg-rose-50 text-rose-700',
  info: 'border-violet/30 bg-violet/5 text-violet',
}

/** Inline message box in the portal's palette (the portal's ErrorBanner is red-only). */
export function Notice({ tone = 'info', title, children }) {
  if (!children && !title) return null
  return (
    <div className={`rounded-lg border px-4 py-3 font-body text-sm ${NOTICE_TONES[tone]}`}>
      {title && <b className="mr-1">{title}</b>}
      {children}
    </div>
  )
}

export function PageHeader({ eyebrow = 'Form Studio', title, sub, actions }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div>
        <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-magenta">{eyebrow}</p>
        <h1 className="mt-1 font-display text-3xl font-semibold text-ink">{title}</h1>
        {sub && <p className="mt-1 font-body text-sm text-slate">{sub}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-3">{actions}</div>}
    </div>
  )
}

export function CardHeader({ title, sub, right }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-6 py-4">
      <div>
        <h2 className="font-display text-lg font-semibold text-ink">{title}</h2>
        {sub && <p className="font-body text-xs text-slate">{sub}</p>}
      </div>
      {right}
    </div>
  )
}

export function useCopy() {
  const [copied, setCopied] = useState('')
  const copy = async (key, text) => {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(key)
      setTimeout(() => setCopied(''), 1500)
    } catch {
      window.prompt('Copy this text:', text)
    }
  }
  return { copied, copy }
}

/**
 * Follow a background job (sending many emails) until it finishes.
 *   const { job, track } = useJobTracker(id, 'remind', (finishedJob) => reload())
 *   track(await formStudioApi.sendReminders(id, 'all'))
 */
export function useJobTracker(formId, kind, onDone) {
  const [job, setJob] = useState(null)
  const timer = useRef(null)
  const alive = useRef(true)
  const doneRef = useRef(onDone)
  doneRef.current = onDone

  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
      clearTimeout(timer.current)
    }
  }, [])

  const poll = useCallback(async () => {
    try {
      const j = await formStudioApi.jobStatus(formId, kind)
      if (!alive.current) return
      setJob(j)
      if (j.running) timer.current = setTimeout(poll, 1500)
      else if (j.finishedAt) doneRef.current?.(j)
    } catch {
      if (alive.current) timer.current = setTimeout(poll, 3000)
    }
  }, [formId, kind])

  const track = useCallback(
    (started) => {
      setJob(started)
      clearTimeout(timer.current)
      timer.current = setTimeout(poll, 1000)
    },
    [poll]
  )

  return { job, track }
}

export const toneForAttending = { yes: 'success', no: 'danger', waiting: 'warning', none: 'neutral' }
