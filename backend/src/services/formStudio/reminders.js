const { EMAIL_RE } = require('./constants');
const { describeError, classifySendError } = require('./errors');
const { buildReminderEmail } = require('./mailer');
const { GLOBAL_KINDS } = require('./confirmations');

/**
 * Send the "please confirm your attendance" email (with Yes / No buttons).
 *   mode 'all'        -> everyone who has not been reminded yet
 *   mode 'unanswered' -> reminded before, but still no Yes/No
 * `deps` = { fetchResponses, sendMail, rsvpStore, links(formId,email) -> {yes,no}, log }
 */
const sendReminders = async ({ form, settings, senderEmail, mode, deps, onProgress = () => {} }) => {
  const { fetchResponses, sendMail, rsvpStore, links, log = () => {} } = deps;
  const rows = await fetchResponses(form.googleFormId);
  const existing = new Map((await rsvpStore.forForm(form._id)).map((r) => [r.email, r]));

  const seen = new Set();
  const targets = [];
  for (const row of rows) {
    const email = String(row.email || '').toLowerCase();
    if (!EMAIL_RE.test(email) || seen.has(email)) continue;
    seen.add(email);
    const rec = existing.get(email);
    const include = mode === 'unanswered' ? !!(rec && rec.remindedAt && !rec.answer) : !(rec && rec.remindedAt);
    if (include) targets.push({ email, name: row.name });
  }

  const result = { total: targets.length, sent: 0, errors: [] };
  onProgress({ total: targets.length, sent: 0 });
  for (const t of targets) {
    try {
      const { yes, no } = links(form._id, t.email);
      await sendMail(buildReminderEmail({
        jd: form.jd, to: t.email, name: t.name, reminder: form.reminder || {}, yesUrl: yes, noUrl: no, settings, senderEmail,
      }));
    } catch (err) {
      const info = describeError(err);
      const { kind, hint } = classifySendError(info);
      log(`[reminder ${form.googleFormId}] ${t.email}: ${info.status} ${info.reason} -> ${kind}`);
      result.errors.push(GLOBAL_KINDS.has(kind) ? hint : `${t.email}: ${hint}`);
      if (GLOBAL_KINDS.has(kind)) break;
      continue;
    }
    await rsvpStore.markReminded(form._id, t.email, t.name);
    result.sent += 1;
    onProgress({ total: targets.length, sent: result.sent });
  }
  return result;
};

module.exports = { sendReminders };
