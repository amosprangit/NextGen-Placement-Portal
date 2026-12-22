const asyncHandler = require('express-async-handler');
const FormStudioForm = require('../models/FormStudioForm');
const FormStudioSettings = require('../models/FormStudioSettings');
const FormStudioRsvp = require('../models/FormStudioRsvp');
const { sendResponse, ApiError } = require('../utils/apiResponse');

const google = require('../services/formStudio/google');
const { loadSettings, getAnthropicKey } = require('../services/formStudio/settings');
const { encrypt } = require('../services/formStudio/crypto');
const { parseJd, normalizeJd } = require('../services/formStudio/jdParser');
const { createFormFull, editorEmails, grantEditors } = require('../services/formStudio/formBuilder');
const { buildWhatsappMessage, whatsappShareUrl } = require('../services/formStudio/messages');
const { fetchResponses } = require('../services/formStudio/responses');
const { buildConfirmationEmail, sendViaGmail } = require('../services/formStudio/mailer');
const { describeError, classifySendError } = require('../services/formStudio/errors');
const { runChecks, getWatcherStatus } = require('../services/formStudio/watcher');
const { sendReminders } = require('../services/formStudio/reminders');
const { rsvpStore } = require('../services/formStudio/store');
const rsvp = require('../services/formStudio/rsvp');
const { startJob, getJob } = require('../services/formStudio/lock');
const { EMAIL_RE, MAX_STRIKES, getAlwaysEditors } = require('../services/formStudio/constants');

// ------------------------------------------------------------------ helpers

const requireClients = async () => {
  const clients = await google.getClients();
  if (!clients) throw new ApiError(409, 'Google is not connected. Connect a Google account first.');
  return clients;
};

/** Turn a Google API failure into a clear API error for the admin. */
const googleFailure = (err, prefix) => {
  const info = describeError(err);
  const { hint } = classifySendError(info);
  return new ApiError(502, `${prefix}: ${hint}`);
};

const lines = (v) =>
  (Array.isArray(v) ? v : String(v || '').split('\n')).map((s) => String(s).trim()).filter(Boolean);

const findForm = async (id) => {
  const form = await FormStudioForm.findById(id);
  if (!form) throw new ApiError(404, 'Form not found');
  return form;
};

const jobView = (job) =>
  job
    ? { running: job.running, startedAt: job.startedAt, finishedAt: job.finishedAt, progress: job.progress, result: job.result, error: job.error }
    : { running: false, idle: true };

const formSummary = (f) => ({
  id: f._id,
  googleFormId: f.googleFormId,
  title: f.title,
  jd: f.jd,
  editUrl: f.editUrl,
  responseUrl: f.responseUrl,
  autoEmail: f.autoEmail,
  emailsSent: f.emailsSent,
  lastError: f.lastError || '',
  editors: f.editors || [],
  shares: (f.shares || []).map((x) => ({ email: x.email, access: x.access })),
  reminder: f.reminder || { when: '', venue: '', note: '' },
  baselinePending: !!f.baselinePending,
  createdAt: f.createdAt,
});

// ------------------------------------------------------------------ status + Google connection

const getStatus = asyncHandler(async (req, res) => {
  const settings = await loadSettings();
  sendResponse(res, 200, {
    data: {
      oauthConfigured: google.isConfigured(),
      google: await google.getConnectionInfo(),
      watcher: { ...getWatcherStatus(), sendEmails: settings.sendEmails },
    },
  });
});

const getAuthUrl = asyncHandler(async (req, res) => {
  try {
    const url = await google.createAuthUrl(req.user._id);
    sendResponse(res, 200, { data: { url } });
  } catch (err) {
    throw new ApiError(400, err.message);
  }
});

/** PUBLIC: Google redirects the admin's browser here. Only a `state` we issued to an admin is accepted. */
const googleCallback = async (req, res) => {
  const back = (qs) => res.redirect(`/admin/form-studio?${qs}`);
  const fail = (reason) => back(`google=error&reason=${encodeURIComponent(String(reason).slice(0, 220))}`);
  try {
    const { code, state, error } = req.query;
    if (error) return fail(`Google sign-in failed: ${error}. Make sure your Gmail is added under "Test users" in Google Cloud.`);
    if (!code || !state) return fail('Missing sign-in details. Please try connecting again.');
    await google.completeSignIn({ code: String(code), state: String(state) });
    return back('google=connected');
  } catch (err) {
    return fail(err.message);
  }
};

const disconnectGoogle = asyncHandler(async (req, res) => {
  await google.disconnect();
  sendResponse(res, 200, { message: 'Disconnected from Google.' });
});

const diagnose = asyncHandler(async (req, res) => {
  const checks = [];
  const clients = await google.getClients();
  if (!clients) {
    return sendResponse(res, 200, { data: { checks: [{ name: 'Google connection', ok: false, detail: 'Not connected.' }] } });
  }
  checks.push({ name: 'Google connection', ok: true, detail: `Connected as ${clients.email}` });

  try {
    const { data } = await clients.drive.about.get({ fields: 'user(emailAddress)' });
    checks.push({ name: 'Drive access', ok: true, detail: data.user.emailAddress });
  } catch (err) {
    checks.push({ name: 'Drive access', ok: false, detail: classifySendError(describeError(err)).hint });
  }

  try {
    const settings = await loadSettings();
    const sample = normalizeJd({ company: 'Diagnostic', role: 'Test' });
    await sendViaGmail(clients.gmail, buildConfirmationEmail({
      jd: sample, to: clients.email, name: 'Test Student',
      answers: { 'Student Name': 'Test Student', 'ERP Number': '12345' }, submitted: new Date().toLocaleString('en-IN'),
      settings, senderEmail: clients.email,
    }));
    checks.push({ name: 'Gmail sending', ok: true, detail: `A test email was sent to ${clients.email}. Check inbox/spam.` });
  } catch (err) {
    const info = describeError(err);
    checks.push({ name: 'Gmail sending', ok: false, detail: `${classifySendError(info).hint} (Google said: ${info.status} ${info.reason})` });
  }
  sendResponse(res, 200, { data: { checks } });
});

// ------------------------------------------------------------------ settings

const settingsView = async () => {
  const s = await loadSettings();
  const keyDoc = await FormStudioSettings.findOne({ key: 'singleton' }).select('+anthropicKeyEnc').lean();
  return {
    organisation: s.organisation, senderName: s.senderName, contactLine: s.contactLine,
    colleges: s.colleges, defaultBranches: s.defaultBranches, courses: s.courses,
    collaborators: s.collaborators, responderAccess: s.responderAccess,
    sendEmails: s.sendEmails, pollSeconds: s.pollSeconds, claudeModel: s.claudeModel,
    hasAnthropicKey: !!(keyDoc?.anthropicKeyEnc || process.env.ANTHROPIC_API_KEY),
    alwaysEditors: getAlwaysEditors(),
  };
};

const getSettings = asyncHandler(async (req, res) => sendResponse(res, 200, { data: await settingsView() }));

const updateSettings = asyncHandler(async (req, res) => {
  const b = req.body || {};
  const collaborators = lines(b.collaborators);
  const bad = collaborators.filter((e) => !EMAIL_RE.test(e));
  if (bad.length) throw new ApiError(400, `Not valid email addresses: ${bad.join(', ')}`);

  const update = {
    organisation: String(b.organisation ?? '').trim(),
    senderName: String(b.senderName ?? '').trim() || 'Training & Placement Cell',
    contactLine: String(b.contactLine ?? '').trim(),
    colleges: lines(b.colleges),
    defaultBranches: lines(b.defaultBranches),
    courses: lines(b.courses),
    collaborators,
    responderAccess: String(b.responderAccess).toUpperCase() === 'NONE' ? 'NONE' : 'ANYONE',
    sendEmails: !!b.sendEmails,
    pollSeconds: Math.max(20, parseInt(b.pollSeconds, 10) || 60),
    claudeModel: String(b.claudeModel || '').trim() || 'claude-sonnet-5-5',
  };
  if (!update.colleges.length || !update.defaultBranches.length || !update.courses.length) {
    throw new ApiError(400, 'Colleges, default branches and courses cannot be empty.');
  }
  if (b.clearAnthropicKey) update.anthropicKeyEnc = '';
  else if (typeof b.anthropicApiKey === 'string' && b.anthropicApiKey.trim()) update.anthropicKeyEnc = encrypt(b.anthropicApiKey.trim());

  await FormStudioSettings.findOneAndUpdate({ key: 'singleton' }, { $set: update }, { upsert: true, setDefaultsOnInsert: true });
  sendResponse(res, 200, { message: 'Settings saved.', data: await settingsView() });
});

// ------------------------------------------------------------------ forms

const listForms = asyncHandler(async (req, res) => {
  const forms = await FormStudioForm.find().sort({ createdAt: -1 }).lean();
  const agg = await FormStudioRsvp.aggregate([
    {
      $group: {
        _id: '$form',
        yes: { $sum: { $cond: [{ $eq: ['$answer', 'yes'] }, 1, 0] } },
        no: { $sum: { $cond: [{ $eq: ['$answer', 'no'] }, 1, 0] } },
        waiting: { $sum: { $cond: [{ $and: [{ $eq: ['$answer', ''] }, { $ifNull: ['$remindedAt', false] }] }, 1, 0] } },
      },
    },
  ]);
  const byForm = new Map(agg.map((a) => [String(a._id), a]));
  sendResponse(res, 200, {
    data: forms.map((f) => ({ ...formSummary(f), attendance: { yes: byForm.get(String(f._id))?.yes || 0, no: byForm.get(String(f._id))?.no || 0, waiting: byForm.get(String(f._id))?.waiting || 0 } })),
  });
});

const analyzeJd = asyncHandler(async (req, res) => {
  const text = String(req.body?.jdText || '').trim();
  if (text.length < 20) throw new ApiError(400, 'Please paste the Job Description first.');
  const settings = await loadSettings();
  const { jd, engine } = await parseJd(text, { apiKey: await getAnthropicKey(), model: settings.claudeModel });
  sendResponse(res, 200, { data: { jd, engine } });
});

const createForm = asyncHandler(async (req, res) => {
  const jd = normalizeJd(req.body?.jd || {});
  const settings = await loadSettings();
  const clients = await requireClients();

  let result;
  try {
    result = await createFormFull({ clients, jd, settings });
  } catch (err) {
    throw googleFailure(err, 'Google could not create the form');
  }
  const form = await FormStudioForm.create({
    googleFormId: result.googleFormId, title: result.title, jd,
    editUrl: result.editUrl, responseUrl: result.responseUrl,
    editors: result.editors, createdBy: req.user._id,
  });
  sendResponse(res, 201, { message: 'Form created and published.', data: { form: formSummary(form), warnings: result.warnings } });
});

const FORM_ID_RE = /\/forms\/d\/(?:e\/)?([A-Za-z0-9_-]{20,})/;

const importForm = asyncHandler(async (req, res) => {
  const ref = String(req.body?.formRef || '').trim();
  const googleFormId = (FORM_ID_RE.exec(ref) || [])[1] || (/^[A-Za-z0-9_-]{20,}$/.test(ref) ? ref : '');
  if (!googleFormId) throw new ApiError(400, 'Paste the Google Form edit link or its form ID.');
  if (await FormStudioForm.exists({ googleFormId })) throw new ApiError(409, 'This form is already in Form Studio.');

  const clients = await requireClients();
  let gform;
  try {
    ({ data: gform } = await clients.forms.forms.get({ formId: googleFormId }));
  } catch (err) {
    throw googleFailure(err, 'Could not open that form with the connected Google account (is it an editor?)');
  }
  const title = gform.info?.title || gform.info?.documentTitle || 'Imported form';
  const m = /^Placement Registration - (.+?) \((.+)\)\s*$/.exec(title);
  const jd = normalizeJd({ company: m ? m[1] : title, role: m ? m[2] : '' });

  const form = await FormStudioForm.create({
    googleFormId, title, jd,
    editUrl: `https://docs.google.com/forms/d/${googleFormId}/edit`,
    responseUrl: gform.responderUri || `https://docs.google.com/forms/d/${googleFormId}/viewform`,
    baselinePending: req.body?.markExistingAsSent !== false, // default: don't re-email people already confirmed
    createdBy: req.user._id,
  });
  sendResponse(res, 201, { message: 'Form imported.', data: { form: formSummary(form) } });
});

const getForm = asyncHandler(async (req, res) => {
  const form = await findForm(req.params.id);
  const settings = await loadSettings();

  let rows = [];
  let rowsError = '';
  try {
    const clients = await requireClients();
    rows = await fetchResponses(clients.forms, form.googleFormId);
  } catch (err) {
    rowsError = err instanceof ApiError ? err.message : classifySendError(describeError(err)).hint;
  }

  const rsvps = new Map((await FormStudioRsvp.find({ form: form._id }).lean()).map((r) => [r.email, r]));
  const sent = new Set(form.sentResponseIds);
  const invalid = new Set((form.invalid || []).map((i) => i.rid));
  const strikes = new Map((form.failures || []).map((f) => [f.rid, f]));

  const counts = { registrations: rows.length, emailsSent: form.emailsSent, pending: 0, invalid: 0, failed: 0, yes: 0, no: 0, waiting: 0, notReminded: 0 };
  const outRows = rows.map((r) => {
    let confirmation = 'pending';
    const f = strikes.get(r.rid);
    if (sent.has(r.rid)) confirmation = 'sent';
    else if (invalid.has(r.rid)) { confirmation = 'invalid'; counts.invalid += 1; }
    else if (f && f.strikes >= MAX_STRIKES) { confirmation = 'failed'; counts.failed += 1; }
    else counts.pending += 1;

    const x = rsvps.get((r.email || '').toLowerCase());
    let attending = { state: 'none', at: null };
    if (x?.answer === 'yes' || x?.answer === 'no') { attending = { state: x.answer, at: x.answeredAt }; counts[x.answer] += 1; }
    else if (x?.remindedAt) { attending = { state: 'waiting', at: x.remindedAt }; counts.waiting += 1; }
    else counts.notReminded += 1;

    return { rid: r.rid, name: r.name, email: r.email, submitted: r.submitted, submittedAt: r.submittedAt,
      confirmation, failReason: f?.reason || '', attending };
  });

  const message = buildWhatsappMessage(form.jd, form.responseUrl, settings);
  sendResponse(res, 200, {
    data: {
      form: formSummary(form), rows: outRows, counts, rowsError,
      message, waUrl: whatsappShareUrl(message), editorList: editorEmails(settings),
    },
  });
});

const checkNow = asyncHandler(async (req, res) => {
  const form = await findForm(req.params.id);
  await requireClients();
  const job = startJob(`check:${form._id}`, () => runChecks({ only: form._id, retryFailed: true }));
  sendResponse(res, 202, { data: jobView(job) });
});

const sendRemindersNow = asyncHandler(async (req, res) => {
  const form = await findForm(req.params.id);
  const mode = req.body?.mode === 'unanswered' ? 'unanswered' : 'all';
  const clients = await requireClients();
  const settings = await loadSettings();

  const job = startJob(`remind:${form._id}`, async (j) => {
    const fresh = (await FormStudioForm.findById(form._id).lean()) || form.toObject();
    return sendReminders({
      form: fresh, settings, senderEmail: clients.email, mode,
      deps: {
        fetchResponses: (id) => fetchResponses(clients.forms, id),
        sendMail: (m) => sendViaGmail(clients.gmail, m),
        rsvpStore,
        links: (formId, email) => ({ yes: rsvp.link(formId, email, 'yes'), no: rsvp.link(formId, email, 'no') }),
        log: (m) => console.log(`[formStudio] ${m}`),
      },
      onProgress: (p) => { j.progress = p; },
    });
  });
  sendResponse(res, 202, { data: jobView(job) });
});

const jobStatus = asyncHandler(async (req, res) => {
  const kind = req.params.kind === 'remind' ? 'remind' : 'check';
  sendResponse(res, 200, { data: jobView(getJob(`${kind}:${req.params.id}`)) });
});

const toggleAuto = asyncHandler(async (req, res) => {
  const form = await findForm(req.params.id);
  form.autoEmail = !form.autoEmail;
  await form.save();
  sendResponse(res, 200, { message: `Automatic confirmation emails are now ${form.autoEmail ? 'ON' : 'OFF'}.`, data: { autoEmail: form.autoEmail } });
});

const testEmail = asyncHandler(async (req, res) => {
  const form = await findForm(req.params.id);
  const clients = await requireClients();
  const settings = await loadSettings();
  try {
    await sendViaGmail(clients.gmail, buildConfirmationEmail({
      jd: form.jd, to: clients.email, name: 'Test Student',
      answers: { 'Student Name': 'Test Student', 'ERP Number': '12345', 'Current CGPA': '8.5' },
      submitted: new Date().toLocaleString('en-IN'), settings, senderEmail: clients.email,
    }));
  } catch (err) {
    throw googleFailure(err, 'Test email failed');
  }
  sendResponse(res, 200, { message: `Test confirmation email sent to ${clients.email}. Check your inbox.`, data: { to: clients.email } });
});

// Access levels the placement officer can share a form with (mapped to Google Drive roles).
const ACCESS_ROLES = { editor: 'writer', commenter: 'commenter', viewer: 'reader' };

const grantEditorsNow = asyncHandler(async (req, res) => {
  const form = await findForm(req.params.id);
  const clients = await requireClients();
  const settings = await loadSettings();

  const access = Object.prototype.hasOwnProperty.call(ACCESS_ROLES, req.body?.access) ? req.body.access : 'editor';
  const custom = lines(req.body?.emails);
  const bad = custom.filter((e) => !EMAIL_RE.test(e));
  if (bad.length) throw new ApiError(400, `Not valid email addresses: ${bad.join(', ')}`);
  const targets = custom.length ? custom : editorEmails(settings);

  const { granted, warnings } = await grantEditors(clients.drive, form.googleFormId, targets, undefined, ACCESS_ROLES[access]);
  if (granted.length) {
    form.shares = [
      ...(form.shares || []).filter((x) => !granted.includes(x.email)),
      ...granted.map((email) => ({ email, access, at: new Date() })),
    ];
    if (access === 'editor') form.editors = [...new Set([...(form.editors || []), ...granted])].sort();
    await form.save();
  }
  sendResponse(res, 200, {
    message: granted.length ? `${access} access given to: ${granted.join(', ')}` : 'No access was added.',
    data: { editors: form.editors, shares: form.shares || [], warnings },
  });
});

const saveReminder = asyncHandler(async (req, res) => {
  const form = await findForm(req.params.id);
  const b = req.body || {};
  form.reminder = { when: String(b.when || '').trim().slice(0, 200), venue: String(b.venue || '').trim().slice(0, 200), note: String(b.note || '').trim().slice(0, 500) };
  await form.save();
  sendResponse(res, 200, { message: 'Reminder details saved.', data: { reminder: form.reminder } });
});

const removeForm = asyncHandler(async (req, res) => {
  const form = await findForm(req.params.id);
  await FormStudioRsvp.deleteMany({ form: form._id });
  await form.deleteOne();
  sendResponse(res, 200, { message: 'Removed from Form Studio. The Google Form itself was not deleted.' });
});

// ------------------------------------------------------------------ PUBLIC: Yes / No link in the reminder email

const rsvpRespond = async (req, res) => {
  const page = (status, opts) => res.status(status).type('html').send(rsvp.renderPage(opts));
  try {
    const { a, f, e, t } = req.query;
    if (!['yes', 'no'].includes(a) || !f || !e || !t || !rsvp.verify(String(f), String(e), String(t))) {
      return page(400, { title: 'Invalid link', heading: 'This link is not valid', message: 'Please use the buttons in your latest reminder email.', tone: 'neutral' });
    }
    if (!(await FormStudioForm.exists({ _id: String(f) }))) {
      return page(404, { title: 'Not found', heading: 'This drive is no longer available', message: 'Please contact the Placement Cell.', tone: 'neutral' });
    }
    await rsvp.recordAnswer({ formId: String(f), email: String(e), answer: a });
    const other = a === 'yes' ? 'no' : 'yes';
    return page(200, {
      title: 'Response recorded',
      heading: a === 'yes' ? 'Thank you! You are marked as attending.' : 'Noted. You are marked as not attending.',
      message: a === 'yes' ? 'Please arrive on time and carry your resume and college ID card.' : 'Thank you for letting the Placement Cell know.',
      tone: a === 'yes' ? 'ok' : 'no',
      switchUrl: rsvp.link(String(f), String(e), other),
      switchLabel: `Click here to answer "${other === 'yes' ? 'Yes' : 'No'}" instead`,
    });
  } catch (err) {
    return page(500, { title: 'Something went wrong', heading: 'We could not save your answer', message: 'Please try the button again in a minute.', tone: 'neutral' });
  }
};

module.exports = {
  getStatus, getAuthUrl, googleCallback, disconnectGoogle, diagnose,
  getSettings, updateSettings,
  listForms, analyzeJd, createForm, importForm, getForm,
  checkNow, sendRemindersNow, jobStatus, toggleAuto, testEmail, grantEditorsNow, saveReminder, removeForm,
  rsvpRespond,
};
