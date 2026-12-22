import { useCallback, useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { formStudioApi } from '../../../lib/formStudioApi'
import { formatDate } from '../../../lib/format'
import { Card, Badge, Button, Input, PageLoader, EmptyState, ErrorBanner } from '../../../components/ui/primitives'
import { Notice, PageHeader, CardHeader } from '../../../components/formStudio/shared'

export default function FormStudioHome() {
  const [params, setParams] = useSearchParams()
  const [status, setStatus] = useState(null)
  const [forms, setForms] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState('')
  const [checks, setChecks] = useState(null)
  const [showImport, setShowImport] = useState(false)
  const [importRef, setImportRef] = useState('')
  const [baseline, setBaseline] = useState(true)
  const [flash, setFlash] = useState(null)

  const load = useCallback(async () => {
    setError('')
    try {
      const [s, f] = await Promise.all([formStudioApi.status(), formStudioApi.listForms()])
      setStatus(s)
      setForms(f)
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    load()
  }, [load])

  // Google sends the admin back here with ?google=connected or ?google=error&reason=...
  useEffect(() => {
    const g = params.get('google')
    if (!g) return
    setFlash(
      g === 'connected'
        ? { tone: 'success', text: 'Google account connected. You can now create forms and send emails.' }
        : { tone: 'error', text: params.get('reason') || 'Google sign-in failed.' }
    )
    setParams({}, { replace: true })
  }, [params, setParams])

  const connect = async () => {
    setBusy('connect')
    setError('')
    try {
      const { url } = await formStudioApi.authUrl()
      window.location.assign(url)
    } catch (err) {
      setError(err.message)
      setBusy('')
    }
  }

  const diagnose = async () => {
    setBusy('diagnose')
    setChecks(null)
    try {
      setChecks((await formStudioApi.diagnose()).checks)
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy('')
    }
  }

  const runImport = async (e) => {
    e.preventDefault()
    setBusy('import')
    setError('')
    try {
      const res = await formStudioApi.importForm(importRef, baseline)
      setFlash({ tone: 'success', text: res.message })
      setImportRef('')
      setShowImport(false)
      await load()
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy('')
    }
  }

  if (loading) return <PageLoader label="Loading Form Studio…" />
  const g = status?.google
  const w = status?.watcher

  return (
    <div className="space-y-6">
      <PageHeader
        title="Placement forms"
        sub="Create a Google registration form from a Job Description, share it on WhatsApp, confirm registrations by email and track who is attending."
        actions={
          <>
            <Link to="/admin/form-studio/settings"><Button variant="outline">Settings</Button></Link>
            <Button variant="outline" onClick={() => setShowImport((v) => !v)}>Import existing form</Button>
            <Link to="/admin/form-studio/new"><Button>New form from JD</Button></Link>
          </>
        }
      />

      <ErrorBanner message={error} />
      {flash && <Notice tone={flash.tone}>{flash.text}</Notice>}

      <Card>
        <CardHeader
          title="Google account"
          sub="Forms are created, and emails are sent, from this account."
          right={g?.connected ? <Badge tone="success">Connected</Badge> : <Badge tone="warning">Not connected</Badge>}
        />
        <div className="space-y-4 px-6 py-5">
          {!status?.oauthConfigured && (
            <Notice tone="error" title="Google OAuth is not configured on the server.">
              Add GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET and GOOGLE_REDIRECT_URI to the backend .env, then restart it.
            </Notice>
          )}
          {g?.connected ? (
            <p className="font-body text-sm text-slate">
              Signed in as <b className="text-ink">{g.email}</b>.{' '}
              {!w?.sendEmails
                ? 'Automatic confirmation emails are switched off in Settings.'
                : w?.lastCheck
                  ? `Automatic confirmation emails are on · last check ${new Date(w.lastCheck).toLocaleTimeString()}.`
                  : 'Automatic confirmation emails are on · first check starts shortly.'}
            </p>
          ) : (
            <p className="font-body text-sm text-slate">
              Connect the Google account that should own the forms and send the emails. On Google's screen,
              <b className="text-ink"> tick every permission checkbox</b>.
            </p>
          )}
          {g?.lastError && <Notice tone="warning" title="Sign-in problem:">{g.lastError}</Notice>}
          {g?.connected && w?.lastError && <Notice tone="warning" title="Confirmation emails:">{w.lastError}</Notice>}

          <div className="flex flex-wrap gap-3">
            <Button onClick={connect} disabled={busy === 'connect' || !status?.oauthConfigured}>
              {g?.connected ? 'Reconnect Google account' : 'Connect Google account'}
            </Button>
            {g?.connected && (
              <Button variant="outline" onClick={diagnose} disabled={busy === 'diagnose'}>
                {busy === 'diagnose' ? 'Testing…' : 'Diagnose (sends a test email to you)'}
              </Button>
            )}
          </div>

          {checks && (
            <ul className="space-y-2">
              {checks.map((c) => (
                <li key={c.name}>
                  <Notice tone={c.ok ? 'success' : 'error'} title={`${c.name}:`}>{c.detail}</Notice>
                </li>
              ))}
            </ul>
          )}
        </div>
      </Card>

      {showImport && (
        <Card>
          <CardHeader title="Import an existing Google Form" sub="For forms created earlier (for example by the old Form Studio)." />
          <form onSubmit={runImport} className="space-y-4 px-6 py-5">
            <Input
              label="Google Form edit link or form ID"
              value={importRef}
              onChange={(e) => setImportRef(e.target.value)}
              placeholder="https://docs.google.com/forms/d/…/edit"
              required
            />
            <label className="flex items-start gap-2 font-body text-sm text-slate">
              <input type="checkbox" className="mt-1 accent-violet" checked={baseline} onChange={(e) => setBaseline(e.target.checked)} />
              <span>
                Students who have <b className="text-ink">already registered were already confirmed</b> — do not email them again
                (recommended). Only new registrations will get an email.
              </span>
            </label>
            <div className="flex gap-3">
              <Button type="submit" disabled={busy === 'import'}>{busy === 'import' ? 'Importing…' : 'Import form'}</Button>
              <Button type="button" variant="ghost" onClick={() => setShowImport(false)}>Cancel</Button>
            </div>
          </form>
        </Card>
      )}

      {forms.length === 0 ? (
        <EmptyState
          title="No forms yet"
          body="Select “New form from JD” and paste a Job Description to create your first registration form."
        />
      ) : (
        <Card className="divide-y divide-border">
          {forms.map((f) => (
            <Link
              key={f.id}
              to={`/admin/form-studio/${f.id}`}
              className="flex flex-wrap items-center gap-4 px-6 py-4 transition hover:bg-bg"
            >
              <div className="min-w-0 flex-1">
                <p className="truncate font-display text-base font-semibold text-ink">{f.jd?.company} — {f.jd?.role}</p>
                <p className="font-body text-xs text-slate">
                  Created {formatDate(f.createdAt)}{f.jd?.location ? ` · ${f.jd.location}` : ''}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                {(f.attendance.yes + f.attendance.no + f.attendance.waiting) > 0 && (
                  <>
                    <Badge tone="success">{f.attendance.yes} yes</Badge>
                    <Badge tone="danger">{f.attendance.no} no</Badge>
                    <Badge tone="warning">{f.attendance.waiting} waiting</Badge>
                  </>
                )}
                <div className="text-right">
                  <p className="font-display text-lg font-semibold leading-none text-ink">{f.emailsSent}</p>
                  <p className="font-body text-[11px] text-slate">emails sent</p>
                </div>
                <Badge tone={f.autoEmail ? 'success' : 'neutral'}>Auto-email {f.autoEmail ? 'on' : 'off'}</Badge>
              </div>
            </Link>
          ))}
        </Card>
      )}
    </div>
  )
}
