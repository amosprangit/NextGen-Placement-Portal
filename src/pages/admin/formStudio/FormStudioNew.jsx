import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { formStudioApi } from '../../../lib/formStudioApi'
import { Card, Button, Input, Textarea, ErrorBanner } from '../../../components/ui/primitives'
import { Notice, PageHeader, CardHeader } from '../../../components/formStudio/shared'

const list = (v) => (Array.isArray(v) ? v.join(', ') : v || '')
const toEditable = (jd) => ({
  ...jd,
  minCgpa: jd.minCgpa ?? '',
  maxBacklogs: jd.maxBacklogs ?? '',
  batches: list(jd.batches),
  branches: list(jd.branches),
  skills: list(jd.skills),
  selectionProcess: list(jd.selectionProcess),
  extraQuestions: (jd.extraQuestions || []).map((q) => `${q.title}${q.required ? '*' : ''}`).join('\n'),
})

function Step({ n, label, state }) {
  const cls =
    state === 'on' ? 'border-violet bg-white text-ink'
    : state === 'done' ? 'border-forest/30 bg-forest/5 text-forest'
    : 'border-border bg-white text-slate'
  return (
    <div className={`flex items-center gap-2 rounded-full border px-4 py-1.5 font-body text-sm ${cls}`}>
      <span className="grid h-5 w-5 place-items-center rounded-full bg-bg font-mono text-[11px]">{state === 'done' ? '✓' : n}</span>
      {label}
    </div>
  )
}

export default function FormStudioNew() {
  const navigate = useNavigate()
  const [step, setStep] = useState(1)
  const [jdText, setJdText] = useState('')
  const [jd, setJd] = useState(null)
  const [engine, setEngine] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const set = (k) => (e) => setJd((p) => ({ ...p, [k]: e.target.value }))

  const loadFile = (e) => {
    const f = e.target.files?.[0]
    if (!f) return
    const r = new FileReader()
    r.onload = (ev) => setJdText(String(ev.target.result || ''))
    r.readAsText(f)
  }

  const analyse = async (e) => {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      const res = await formStudioApi.analyze(jdText)
      setJd(toEditable(res.jd))
      setEngine(res.engine)
      setStep(2)
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  const create = async (e) => {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      const res = await formStudioApi.createForm(jd)
      navigate(`/admin/form-studio/${res.data.form.id}`, { state: { warnings: res.data.warnings, created: true } })
    } catch (err) {
      setError(err.message)
      setBusy(false)
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title={step === 1 ? 'New form from Job Description' : 'Review and customise'}
        actions={<Link to="/admin/form-studio"><Button variant="ghost">← All forms</Button></Link>}
      />
      <div className="flex flex-wrap gap-3">
        <Step n={1} label="Paste JD" state={step === 1 ? 'on' : 'done'} />
        <Step n={2} label="Review and create" state={step === 2 ? 'on' : 'idle'} />
      </div>
      <ErrorBanner message={error} />

      {step === 1 && (
        <Card>
          <form onSubmit={analyse} className="space-y-4 px-6 py-6">
            <Textarea
              label="Job Description (“Label: value” lines work best)"
              value={jdText}
              onChange={(e) => setJdText(e.target.value)}
              className="min-h-[300px]"
              required
              placeholder={'Company: ...\nRole: ...\nLocation: ...\nPackage: ...\nEligibility: 7.0 CGPA, no backlogs\nBatch: 2026\nBranches: CSE, CSA\nSkills: Python, SQL\nSelection Process: Online Test, Interview\nLast Date: ...'}
            />
            <div className="flex flex-wrap items-center gap-3">
              <Button type="submit" disabled={busy}>{busy ? 'Analysing…' : 'Analyse JD'}</Button>
              <label className="inline-flex cursor-pointer items-center rounded-full border border-border bg-white px-5 py-2.5 font-body text-sm font-semibold text-ink hover:border-violet/40">
                Load from .txt file
                <input type="file" accept=".txt,.md" hidden onChange={loadFile} />
              </label>
            </div>
            <p className="font-body text-xs text-slate">
              Add an Anthropic API key in Form Studio settings for smarter reading of free-form JDs. Without one, the built-in parser is used.
            </p>
          </form>
        </Card>
      )}

      {step === 2 && jd && (
        <form onSubmit={create} className="space-y-6">
          <Notice tone="info">
            Read by the {engine}. These details drive the form questions, the WhatsApp message and the emails — correct anything it missed.
          </Notice>
          <Card>
            <div className="grid gap-4 px-6 py-6 md:grid-cols-2">
              <Input label="Company" value={jd.company} onChange={set('company')} />
              <Input label="Role" value={jd.role} onChange={set('role')} />
              <Input label="Location" value={jd.location} onChange={set('location')} />
              <Input label="Job type" value={jd.jobType} onChange={set('jobType')} />
              <Input label="Package / CTC / Stipend" value={jd.package} onChange={set('package')} />
              <Input label="Last date to register" value={jd.deadline} onChange={set('deadline')} />
              <Input label="Minimum CGPA" type="number" step="0.01" value={jd.minCgpa} onChange={set('minCgpa')} />
              <Input label="Max active backlogs (blank = not asked)" type="number" value={jd.maxBacklogs} onChange={set('maxBacklogs')} />
              <Input label="Eligible batches (comma separated)" value={jd.batches} onChange={set('batches')} />
              <Input label="Eligible branches (blank = default list)" value={jd.branches} onChange={set('branches')} />
              <div className="md:col-span-2">
                <Input label="Skills (become a checklist in the form)" value={jd.skills} onChange={set('skills')} />
              </div>
              <div className="md:col-span-2">
                <Input label="Selection process (comma separated rounds)" value={jd.selectionProcess} onChange={set('selectionProcess')} />
              </div>
              <div className="md:col-span-2">
                <Textarea label="Short summary (shown in the form and WhatsApp)" value={jd.summary} onChange={set('summary')} className="min-h-[70px]" />
              </div>
            </div>
          </Card>
          <Card>
            <CardHeader title="Optional extras" />
            <div className="space-y-4 px-6 py-5">
              <Textarea
                label="Extra questions (one per line; end a line with * to make it required)"
                value={jd.extraQuestions}
                onChange={set('extraQuestions')}
                placeholder={'Preferred interview slot\nDo you have a laptop?*'}
                className="min-h-[90px]"
              />
              <Textarea
                label="Custom note in the confirmation email"
                value={jd.emailNote}
                onChange={set('emailNote')}
                placeholder="e.g. The online test link will be shared on 28 Oct."
                className="min-h-[70px]"
              />
            </div>
          </Card>
          <div className="flex gap-3">
            <Button type="submit" disabled={busy}>{busy ? 'Creating on Google…' : 'Create and publish form'}</Button>
            <Button type="button" variant="outline" onClick={() => setStep(1)} disabled={busy}>Back</Button>
          </div>
        </form>
      )}
    </div>
  )
}
