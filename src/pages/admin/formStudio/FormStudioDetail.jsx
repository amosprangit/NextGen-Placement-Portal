import { useCallback, useEffect, useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { formStudioApi } from '../../../lib/formStudioApi'
import { formatDate } from '../../../lib/format'
import StatCard from '../../../components/StatCard'
import { Card, Badge, Button, Input, Textarea, Select, PageLoader, ErrorBanner, EmptyState } from '../../../components/ui/primitives'
import { Notice, PageHeader, CardHeader, useCopy, useJobTracker, toneForAttending } from '../../../components/formStudio/shared'

const ATTENDING_LABEL = { yes: 'Yes', no: 'No', waiting: 'No reply yet', none: 'Not reminded' }

function ConfirmationPill({ row }) {
  if (row.confirmation === 'sent') return <Badge tone="success">Sent</Badge>
  if (row.confirmation === 'invalid') return <Badge tone="danger">Invalid email</Badge>
  if (row.confirmation === 'failed') return <span title={row.failReason}><Badge tone="danger">Failed</Badge></span>
  return <Badge tone="warning">Pending</Badge>
}

export default function FormStudioDetail() {
  const { id } = useParams()
  const navigate = useNavigate()
  const location = useLocation()
  const { copied, copy } = useCopy()

  const [d, setD] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [msg, setMsg] = useState(location.state?.created ? { tone: 'success', text: 'Form created and published.' } : null)
  const [busy, setBusy] = useState('')
  const [reminder, setReminder] = useState({ when: '', venue: '', note: '' })
  const [shareAccess, setShareAccess] = useState('editor')
  const [shareEmails, setShareEmails] = useState('')
  const warnings = location.state?.warnings || []

  const load = useCallback(async () => {
    try {
      const res = await formStudioApi.getForm(id)
      setD(res)
      setReminder((r) => (r.when || r.venue || r.note ? r : res.form.reminder))
      setError('')
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }, [id])

  useEffect(() => {
    load()
  }, [load])

  const check = useJobTracker(id, 'check', (j) => {
    setMsg(
      j.error ? { tone: 'error', text: j.error }
      : j.result?.errors?.length ? { tone: 'warning', text: `${j.result.sent} email(s) sent. ${j.result.errors[j.result.errors.length - 1]}` }
      : { tone: 'success', text: `Done. ${j.result?.sent ?? 0} email(s) sent.` }
    )
    load()
  })
  const remind = useJobTracker(id, 'remind', (j) => {
    setMsg(
      j.error ? { tone: 'error', text: j.error }
      : j.result?.errors?.length ? { tone: 'warning', text: `${j.result.sent} of ${j.result.total} reminder(s) sent. ${j.result.errors[j.result.errors.length - 1]}` }
      : { tone: 'success', text: `${j.result?.sent ?? 0} reminder email(s) sent.` }
    )
    load()
  })

  const act = async (key, fn, okText) => {
    setBusy(key)
    setError('')
    try {
      const res = await fn()
      setMsg({ tone: 'success', text: okText || res?.message || 'Done.' })
      await load()
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy('')
    }
  }

  const startJob = async (key, fn, tracker) => {
    setBusy(key)
    setError('')
    setMsg(null)
    try {
      tracker.track(await fn())
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy('')
    }
  }

  const remove = async () => {
    if (!window.confirm('Remove from Form Studio? The Google Form itself is not deleted.')) return
    try {
      await formStudioApi.removeForm(id)
      navigate('/admin/form-studio')
    } catch (err) {
      setError(err.message)
    }
  }

  if (loading) return <PageLoader label="Loading form…" />
  if (!d) return <div className="space-y-4"><ErrorBanner message={error || 'Form not found'} /><Link to="/admin/form-studio"><Button variant="outline">← All forms</Button></Link></div>

  const { form, rows, counts } = d
  const checking = check.job?.running
  const reminding = remind.job?.running
  const answered = counts.yes + counts.no

  return (
    <div className="space-y-6">
      <PageHeader
        title={`${form.jd.company} — ${form.jd.role}`}
        sub={`Created ${formatDate(form.createdAt)}${form.jd.location ? ` · ${form.jd.location}` : ''}`}
        actions={
          <>
            <Link to="/admin/form-studio"><Button variant="ghost">← All forms</Button></Link>
            <Button variant="danger" onClick={remove}>Remove from app</Button>
          </>
        }
      />

      <ErrorBanner message={error} />
      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
      {warnings.map((w) => <Notice key={w} tone="warning">{w}</Notice>)}
      {d.rowsError && <Notice tone="warning" title="Could not load registrations:">{d.rowsError}</Notice>}

      <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-6">
        <StatCard label="Registrations" value={counts.registrations} />
        <StatCard label="Emails sent" value={counts.emailsSent} />
        <StatCard label="Waiting for email" value={counts.pending} sub={counts.invalid ? `${counts.invalid} invalid address` : undefined} />
        <StatCard label="Coming (Yes)" value={counts.yes} />
        <StatCard label="Not coming (No)" value={counts.no} />
        <StatCard label="Reminded, no reply" value={counts.waiting} />
      </div>

      <Card>
        <CardHeader title="Student registration link" />
        <div className="space-y-3 px-6 py-5">
          <Input value={form.responseUrl} readOnly onFocus={(e) => e.target.select()} />
          <div className="flex flex-wrap gap-3">
            <Button variant="outline" onClick={() => copy('link', form.responseUrl)}>{copied === 'link' ? 'Copied' : 'Copy link'}</Button>
            <Button as="a" variant="outline" href={form.responseUrl} target="_blank" rel="noopener noreferrer">Open form</Button>
            <Button as="a" variant="outline" href={form.editUrl} target="_blank" rel="noopener noreferrer">Edit in Google Forms</Button>
          </div>
        </div>
      </Card>

      <Card>
        <CardHeader title="WhatsApp message" />
        <div className="space-y-3 px-6 py-5">
          <pre className="max-h-96 overflow-auto whitespace-pre-wrap rounded-xl border border-border bg-bg p-4 font-body text-sm text-ink">{d.message}</pre>
          <div className="flex flex-wrap gap-3">
            <Button onClick={() => copy('msg', d.message)}>{copied === 'msg' ? 'Copied' : 'Copy message'}</Button>
            <Button as="a" href={d.waUrl} target="_blank" rel="noopener noreferrer" className="bg-forest text-white hover:opacity-90">Open in WhatsApp</Button>
          </div>
        </div>
      </Card>

      <Card>
        <CardHeader
          title="Confirmation emails"
          sub="Sent from the connected Google account to the address each student entered. New registrations are picked up automatically."
          right={<Badge tone={form.autoEmail ? 'success' : 'neutral'}>Auto-email {form.autoEmail ? 'on' : 'off'}</Badge>}
        />
        <div className="space-y-4 px-6 py-5">
          {form.baselinePending && (
            <Notice tone="info">
              This form was imported. On the next check, students who already registered are marked as confirmed WITHOUT being emailed;
              only new registrations get an email.
            </Notice>
          )}
          {form.lastError && <Notice tone="warning" title="Last problem:">{form.lastError}</Notice>}
          {checking && <Notice tone="info">Checking and sending…</Notice>}
          <div className="flex flex-wrap gap-3">
            <Button disabled={checking || busy === 'check'} onClick={() => startJob('check', () => formStudioApi.checkNow(id), check)}>
              {checking ? 'Working…' : 'Check and send now'}
            </Button>
            <Button variant="outline" disabled={busy === 'test'} onClick={() => act('test', () => formStudioApi.testEmail(id))}>Send test email to me</Button>
            <Button variant="outline" disabled={busy === 'toggle'} onClick={() => act('toggle', () => formStudioApi.toggleAuto(id))}>
              Turn auto-email {form.autoEmail ? 'off' : 'on'}
            </Button>
          </div>
        </div>
      </Card>

      <Card>
        <CardHeader
          title="Attendance reminder (Yes / No)"
          sub="Emails every registered student with two buttons. Their answer appears in the table below."
          right={answered > 0 ? <Badge tone="brand">{answered} of {counts.registrations} answered</Badge> : null}
        />
        <div className="space-y-4 px-6 py-5">
          <div className="grid gap-4 md:grid-cols-2">
            <Input label="When" value={reminder.when} onChange={(e) => setReminder({ ...reminder, when: e.target.value })} placeholder="15 Dec 2026, 10:00 AM" />
            <Input label="Venue" value={reminder.venue} onChange={(e) => setReminder({ ...reminder, venue: e.target.value })} placeholder="Seminar Hall, VGU Jaipur" />
          </div>
          <Textarea label="Note to students" value={reminder.note} onChange={(e) => setReminder({ ...reminder, note: e.target.value })} className="min-h-[70px]" placeholder="Carry your resume and college ID card." />
          {reminding && (
            <Notice tone="info">
              Sending reminders… {remind.job?.progress?.sent ?? 0} of {remind.job?.progress?.total ?? '…'}
            </Notice>
          )}
          <div className="flex flex-wrap gap-3">
            <Button variant="outline" disabled={busy === 'rsave'} onClick={() => act('rsave', () => formStudioApi.saveReminder(id, reminder))}>Save details</Button>
            <Button
              disabled={reminding || busy === 'rall'}
              onClick={async () => {
                await act('rsave2', () => formStudioApi.saveReminder(id, reminder), 'Details saved. Sending reminders…')
                startJob('rall', () => formStudioApi.sendReminders(id, 'all'), remind)
              }}
            >
              Send reminder to everyone
            </Button>
            <Button variant="outline" disabled={reminding || busy === 'runa'} onClick={() => startJob('runa', () => formStudioApi.sendReminders(id, 'unanswered'), remind)}>
              Remind only those who haven’t replied
            </Button>
          </div>
          <p className="font-body text-xs text-slate">
            “Send reminder to everyone” skips students who were already reminded, so it is safe to click again after new registrations.
          </p>
        </div>
      </Card>

      <Card>
        <CardHeader
          title="Share this form"
          sub="Give other placement officers access to this Google Form. Leave the emails empty to re-share with the default editor list."
        />
        <div className="space-y-4 px-6 py-5">
          <div className="grid gap-4 md:grid-cols-[200px_1fr]">
            <Select label="Access level" value={shareAccess} onChange={(e) => setShareAccess(e.target.value)}>
              <option value="editor">Editor – can edit the form</option>
              <option value="commenter">Commenter – can comment only</option>
              <option value="viewer">Viewer – view only</option>
            </Select>
            <Textarea
              label="Email addresses (one per line)"
              value={shareEmails}
              onChange={(e) => setShareEmails(e.target.value)}
              className="min-h-[70px]"
              placeholder={'officer@college.edu\nfaculty@college.edu'}
            />
          </div>
          <Button
            variant="outline"
            disabled={busy === 'editors'}
            onClick={() =>
              act('editors', async () => {
                const res = await formStudioApi.grantEditors(id, shareAccess, shareEmails)
                setShareEmails('')
                return res
              })
            }
          >
            {shareEmails.trim() ? 'Share with these people' : 'Re-share with default editors'}
          </Button>

          <div>
            <p className="mb-1 font-body text-sm font-semibold text-ink">Who has access</p>
            <div className="flex flex-wrap gap-2">
              {d.editorList.map((e) => <Badge key={`d-${e}`} tone="brand">{e} · default editor</Badge>)}
              {(form.shares || []).map((x) => (
                <Badge key={`${x.email}-${x.access}`} tone={x.access === 'editor' ? 'brand' : x.access === 'commenter' ? 'warning' : 'neutral'}>
                  {x.email} · {x.access}
                </Badge>
              ))}
            </div>
          </div>
        </div>
      </Card>

      <Card>
        <CardHeader title="Registrations" />
        {rows.length === 0 ? (
          <div className="p-6"><EmptyState title="No registrations yet" body="Share the registration link with students." /></div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left font-body text-sm">
              <thead className="bg-bg font-mono text-[10px] uppercase tracking-[0.18em] text-slate">
                <tr>
                  <th className="px-6 py-3">#</th><th className="px-3 py-3">Name</th><th className="px-3 py-3">Email</th>
                  <th className="px-3 py-3">Submitted</th><th className="px-3 py-3">Confirmation</th><th className="px-3 py-3">Attending?</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r, i) => (
                  <tr key={r.rid} className="border-t border-border">
                    <td className="px-6 py-3 text-slate">{i + 1}</td>
                    <td className="px-3 py-3 font-semibold text-ink">{r.name || '—'}</td>
                    <td className="px-3 py-3 text-slate">{r.email || '—'}</td>
                    <td className="whitespace-nowrap px-3 py-3 text-slate">{r.submitted}</td>
                    <td className="px-3 py-3"><ConfirmationPill row={r} /></td>
                    <td className="px-3 py-3">
                      <span title={r.attending.at ? new Date(r.attending.at).toLocaleString() : ''}>
                        <Badge tone={toneForAttending[r.attending.state]}>{ATTENDING_LABEL[r.attending.state]}</Badge>
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  )
}
