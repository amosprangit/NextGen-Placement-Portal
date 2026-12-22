const FormStudioForm = require('../../models/FormStudioForm');
const { getClients, markError } = require('./google');
const { fetchResponses } = require('./responses');
const { sendViaGmail } = require('./mailer');
const { describeError, classifySendError } = require('./errors');
const { checkAndSend, GLOBAL_KINDS } = require('./confirmations');
const { formStore } = require('./store');
const { loadSettings } = require('./settings');
const { runExclusive } = require('./lock');

const status = { started: false, lastCheck: null, lastError: '', lastSent: 0 };
const log = (msg) => console.log(`[formStudio] ${msg}`);

/** Check forms and email new registrants. `only` = one form _id (manual "check now"). */
const runChecks = async ({ only = null, retryFailed = false, onProgress } = {}) => {
  const clients = await getClients();
  if (!clients) throw new Error('Google is not connected. Connect a Google account in Form Studio first.');
  const settings = await loadSettings();
  const forms = await FormStudioForm.find(only ? { _id: only } : { autoEmail: true }).select('_id').lean();

  const total = { sent: 0, errors: [] };
  for (const { _id } of forms) {
    let fatal = false;
    await runExclusive(`form:${_id}`, async () => {
      const form = await FormStudioForm.findById(_id).lean(); // read inside the lock = latest data
      if (!form) return;
      try {
        const res = await checkAndSend({
          form, settings, senderEmail: clients.email, retryFailed,
          deps: { fetchResponses: (id) => fetchResponses(clients.forms, id), sendMail: (m) => sendViaGmail(clients.gmail, m), store: formStore, log },
        });
        total.sent += res.sent;
        total.errors.push(...res.errors);
        fatal = res.fatal;
        if (res.fatal && res.kind === 'auth') await markError(res.errors[res.errors.length - 1]);
        if (onProgress) onProgress({ form: String(_id), sent: total.sent });
      } catch (err) {
        const { hint, kind } = classifySendError(describeError(err));
        await formStore.setLastError(_id, hint);
        total.errors.push(hint);
        if (GLOBAL_KINDS.has(kind)) fatal = true;
        if (kind === 'auth') await markError(hint);
      }
    });
    if (fatal) break;
  }
  return total;
};

const tick = async () => {
  try {
    const settings = await loadSettings();
    const clients = await getClients();
    if (!clients) {
      status.lastError = '';
    } else if (settings.sendEmails) {
      const { sent, errors } = await runChecks();
      status.lastSent += sent;
      status.lastError = errors.length ? errors[errors.length - 1] : '';
    } else {
      status.lastError = '';
    }
    status.lastCheck = new Date().toISOString();
    return Math.max(20, Number(settings.pollSeconds) || 60);
  } catch (err) {
    status.lastError = String(err.message || err).slice(0, 300);
    return 60;
  }
};

/** Start the background poller (called once from server.js after MongoDB is connected). */
const startWatcher = () => {
  if (status.started) return;
  status.started = true;
  const loop = async () => {
    const waitSeconds = await tick();
    setTimeout(loop, waitSeconds * 1000).unref();
  };
  setTimeout(loop, 10 * 1000).unref(); // small delay so the API is up first
  log('automatic confirmation emails: watcher started');
};

const getWatcherStatus = () => ({ ...status });

module.exports = { startWatcher, runChecks, getWatcherStatus };
