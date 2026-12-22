import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { formStudioApi } from '../../../lib/formStudioApi'
import { Card, Badge, Button, Input, Textarea, Select, PageLoader, ErrorBanner } from '../../../components/ui/primitives'
import { Notice, PageHeader, CardHeader } from '../../../components/formStudio/shared'

const lines = (a) => (a || []).join('\n')

export default function FormStudioSettings() {
  const [s, setS] = useState(null)
  const [f, setF] = useState(null)
  const [apiKey, setApiKey] = useState('')
  const [clearKey, setClearKey] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [ok, setOk] = useState('')

  const hydrate = (data) => {
    setS(data)
    setF({
      ...data,
      colleges: lines(data.colleges),
      defaultBranches: lines(data.defaultBranches),
      courses: lines(data.courses),
      collaborators: lines(data.collaborators),
    })
  }

  useEffect(() => {
    formStudioApi.getSettings().then(hydrate).catch((e) => setError(e.message))
  }, [])

  const set = (k) => (e) => setF((p) => ({ ...p, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }))

  const save = async (e) => {
    e.preventDefault()
    setSaving(true)
    setError('')
    setOk('')
    try {
      const res = await formStudioApi.saveSettings({ ...f, anthropicApiKey: apiKey, clearAnthropicKey: clearKey })
      hydrate(res.data)
      setApiKey('')
      setClearKey(false)
      setOk(res.message)
    } catch (err) {
      setError(err.message)
    } finally {
      setSaving(false)
    }
  }

  if (!f) return error ? <ErrorBanner message={error} /> : <PageLoader label="Loading settings…" />

  return (
    <form onSubmit={save} className="space-y-6">
      <PageHeader
        title="Form Studio settings"
        sub="Branding, form defaults and email behaviour."
        actions={<Link to="/admin/form-studio"><Button variant="ghost" type="button">← All forms</Button></Link>}
      />
      <ErrorBanner message={error} />
      {ok && <Notice tone="success">{ok}</Notice>}

      <Card>
        <CardHeader title="Branding" sub="Used in emails and WhatsApp messages" />
        <div className="grid gap-4 px-6 py-5 md:grid-cols-2">
          <div className="md:col-span-2"><Input label="Organisation" value={f.organisation} onChange={set('organisation')} /></div>
          <Input label="Sender / cell name" value={f.senderName} onChange={set('senderName')} />
          <Input label="Contact line in email" value={f.contactLine} onChange={set('contactLine')} />
        </div>
      </Card>

      <Card>
        <CardHeader title="Form defaults" />
        <div className="space-y-4 px-6 py-5">
          <div className="grid gap-4 md:grid-cols-3">
            <Textarea label="Colleges (one per line)" value={f.colleges} onChange={set('colleges')} className="min-h-[120px]" />
            <Textarea label="Default branches (one per line)" value={f.defaultBranches} onChange={set('defaultBranches')} className="min-h-[120px]" />
            <Textarea label="Courses (one per line)" value={f.courses} onChange={set('courses')} className="min-h-[120px]" />
          </div>
          <div>
            <p className="mb-1 font-body text-sm font-semibold text-ink">Always added as editor on every new form</p>
            <div className="flex flex-wrap gap-2">{s.alwaysEditors.map((e) => <Badge key={e} tone="brand">{e}</Badge>)}</div>
            <p className="mt-1 font-body text-xs text-slate">Set by the server (FORM_STUDIO_ALWAYS_EDITORS).</p>
          </div>
          <Textarea label="Extra editors (emails, one per line)" value={f.collaborators} onChange={set('collaborators')} className="min-h-[70px]" />
          <Select label="Who can respond" value={f.responderAccess} onChange={set('responderAccess')}>
            <option value="ANYONE">Anyone with the link</option>
            <option value="NONE">Restricted (set manually in Google Forms)</option>
          </Select>
        </div>
      </Card>

      <Card>
        <CardHeader title="Confirmation emails" />
        <div className="space-y-4 px-6 py-5">
          <label className="flex items-center gap-2 font-body text-sm text-ink">
            <input type="checkbox" className="accent-violet" checked={!!f.sendEmails} onChange={set('sendEmails')} />
            Send confirmation emails automatically
          </label>
          <div className="max-w-xs">
            <Input label="Check for new registrations every (seconds, minimum 20)" type="number" min="20" value={f.pollSeconds} onChange={set('pollSeconds')} />
          </div>
        </div>
      </Card>

      <Card>
        <CardHeader title="Smarter JD reading" sub="Optional" right={s.hasAnthropicKey ? <Badge tone="success">Key saved</Badge> : null} />
        <div className="space-y-4 px-6 py-5">
          <Input
            label="Anthropic API key"
            type="password"
            autoComplete="off"
            value={apiKey}
            onChange={(e) => setApiKey(e.target.value)}
            placeholder={s.hasAnthropicKey ? 'Leave blank to keep the saved key' : 'sk-ant-…'}
            hint="Stored encrypted in the database. API usage is billed by Anthropic; Form Studio works without it."
          />
          {s.hasAnthropicKey && (
            <label className="flex items-center gap-2 font-body text-sm text-slate">
              <input type="checkbox" className="accent-violet" checked={clearKey} onChange={(e) => setClearKey(e.target.checked)} />
              Remove saved key
            </label>
          )}
          <Input label="Claude model" value={f.claudeModel} onChange={set('claudeModel')} />
        </div>
      </Card>

      <Button type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save settings'}</Button>
    </form>
  )
}
