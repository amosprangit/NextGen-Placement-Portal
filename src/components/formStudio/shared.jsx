import { useCallback, useEffect, useRef, useState } from 'react'
import { formStudioApi } from '../../lib/formStudioApi'

const noticeTones = {
  info: 'border-blue/30 bg-blue/5 text-ink',
  success: 'border-forest/30 bg-forest/5 text-forest',
  warning: 'border-amber/30 bg-amber/5 text-ink',
  error: 'border-rose-200 bg-rose-50 text-rose-700',
}

export function Notice({ tone = 'info', title, children }) {
  return (
    <div className={`rounded-lg border px-4 py-3 font-body text-sm ${noticeTones[tone] || noticeTones.info}`}>
      {title && <b className="mr-1">{title}</b>}
      {children}
    </div>
  )
}

export function PageHeader({ title, sub, actions }) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <h1 className="font-display text-2xl text-ink">{title}</h1>
        {sub && <p className="mt-1 font-body text-sm text-slate">{sub}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  )
}

export function CardHeader({ title, sub, right }) {
  return (
    <div className="flex items-start justify-between gap-3 border-b border-border px-6 py-4">
      <div>
        <h2 className="font-body text-base font-semibold text-ink">{title}</h2>
        {sub && <p className="mt-0.5 font-body text-xs text-slate">{sub}</p>}
      </div>
      {right}
    </div>
  )
}

export const toneForAttending = { yes: 'success', no: 'danger', waiting: 'warning', none: 'neutral' }

export function useCopy() {
  const [copied, setCopied] = useState('')
  const copy = useCallback(async (text, key = 'x') => {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(key)
      setTimeout(() => setCopied(''), 1800)
    } catch {
      /* clipboard blocked by the browser */
    }
  }, [])
  return { copied, copy }
}

/** Polls a background job (check / remind) until it finishes, then calls onDone(job). */
export function useJobTracker(id, kind, onDone) {
  const [job, setJob] = useState(null)
  const [tracking, setTracking] = useState(false)
  const done = useRef(onDone)
  done.current = onDone

  const track = useCallback((initial) => {
    setJob(initial)
    setTracking(true)
  }, [])

  useEffect(() => {
    if (!tracking) return undefined
    let stop = false
    let timer
    const tick = async () => {
      try {
        const j = await formStudioApi.jobStatus(id, kind)
        if (stop) return
        setJob(j)
        if (!j.running) {
          setTracking(false)
          done.current?.(j)
          return
        }
      } catch {
        /* network blip: keep polling */
      }
      timer = setTimeout(tick, 2000)
    }
    timer = setTimeout(tick, 1500)
    return () => {
      stop = true
      clearTimeout(timer)
    }
  }, [tracking, id, kind])

  return { job, track }
}
