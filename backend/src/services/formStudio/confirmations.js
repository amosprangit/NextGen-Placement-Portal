const { EMAIL_RE, MAX_STRIKES } = require('./constants');
const { describeError, classifySendError } = require('./errors');
const { buildConfirmationEmail } = require('./mailer');

const GLOBAL_KINDS = new Set(['setup', 'auth', 'account', 'rate']);

/**
 * Email every registrant who hasn't been confirmed yet.
 *  - Problems that affect ALL emails (API off, bad sign-in, quota) stop the run with a clear message
 *    and do NOT use up any student's retries.
 *  - Only a problem with one student's address counts as a strike (MAX_STRIKES = skipped).
 *  - Progress is saved after every email, so a crash can never cause duplicate emails.
 * `deps` = { fetchResponses(googleFormId), sendMail(mailOptions), store, log(msg) }  (injected so it is testable)
 */
const checkAndSend = async ({ form, settings, senderEmail, retryFailed = false, deps }) => {
  const { fetchResponses, sendMail, store, log = () => {} } = deps;
  const result = { sent: 0, errors: [], fatal: false, baselined: 0 };

  // Imported forms: mark everyone who already registered as "confirmed elsewhere" – send nothing.
  if (form.baselinePending) {
    const rows = await fetchResponses(form.googleFormId);
    await store.addBaseline(form._id, rows.map((r) => r.rid));
    result.baselined = rows.length;
    log(`[${form.googleFormId}] baseline: ${rows.length} existing registrations marked as already confirmed`);
    return result;
  }

  const sentSet = new Set(form.sentResponseIds || []);
  const strikes = new Map((form.failures || []).map((f) => [f.rid, f.strikes]));
  if (retryFailed) {
    await store.clearFailures(form._id);
    strikes.clear();
  }
  const invalid = [];
  let lastError = '';

  const rows = await fetchResponses(form.googleFormId);
  for (const row of rows) {
    if (sentSet.has(row.rid) || (strikes.get(row.rid) || 0) >= MAX_STRIKES) continue;

    if (!EMAIL_RE.test(row.email || '')) {
      invalid.push({ rid: row.rid, label: row.name || row.rid.slice(0, 8) });
      result.errors.push(`Response from '${row.name || row.rid.slice(0, 8)}' has no valid email - skipped.`);
      continue;
    }

    try {
      await sendMail(buildConfirmationEmail({
        jd: form.jd, to: row.email, name: row.name, answers: row.answers, submitted: row.submitted, settings, senderEmail,
      }));
    } catch (err) {
      const info = describeError(err);
      const { kind, hint } = classifySendError(info);
      log(`[${form.googleFormId}] ${row.email}: HTTP ${info.status} ${info.reason} - ${info.message} -> ${kind}`);
      if (GLOBAL_KINDS.has(kind)) {
        lastError = hint;
        result.errors.push(hint);
        result.fatal = true;
        result.kind = kind;
        break; // same problem for every student: stop, keep everyone's retries
      }
      if (kind === 'transient') {
        result.errors.push(hint);
        continue;
      }
      await store.strike(form._id, row.rid, `${row.email}: ${hint}`);
      strikes.set(row.rid, (strikes.get(row.rid) || 0) + 1);
      result.errors.push(`${row.email}: ${hint}`);
      continue;
    }

    sentSet.add(row.rid);
    await store.markSent(form._id, row.rid);
    result.sent += 1;
    log(`[${form.googleFormId}] sent to ${row.email}`);
  }

  await store.setInvalid(form._id, invalid);
  if (!lastError && result.errors.length) lastError = result.errors[result.errors.length - 1];
  await store.setLastError(form._id, lastError);
  return result;
};

module.exports = { checkAndSend, GLOBAL_KINDS };
