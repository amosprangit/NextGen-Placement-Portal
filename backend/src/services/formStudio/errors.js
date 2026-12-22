const NETWORK_CODES = new Set(['ECONNRESET', 'ETIMEDOUT', 'ENOTFOUND', 'EAI_AGAIN', 'ECONNREFUSED', 'EPIPE']);

const projectRef = () => {
  if (process.env.GOOGLE_PROJECT_ID) return process.env.GOOGLE_PROJECT_ID;
  return String(process.env.GOOGLE_CLIENT_ID || '').split('-')[0]; // project number is the id prefix
};

/** Pull (status, reason, message) out of a googleapis / gaxios error. */
const describeError = (err) => {
  const status = Number(err?.response?.status) || (Number(err?.code) > 0 ? Number(err.code) : 0);
  const data = err?.response?.data;
  let reason = '';
  let message = '';
  if (data && typeof data === 'object') {
    const e = data.error;
    if (typeof e === 'string') {
      // OAuth token endpoint style: { error: 'invalid_grant', error_description: '...' }
      reason = e;
      message = data.error_description || '';
    } else if (e && typeof e === 'object') {
      message = e.message || '';
      reason = e.errors?.[0]?.reason || e.status || '';
      for (const d of e.details || []) if (d.reason) reason = d.reason;
    }
  }
  if (!message) message = String(err?.message || err || '').slice(0, 300);
  return { status, reason, message, code: typeof err?.code === 'string' ? err.code : '' };
};

/**
 * kind: setup / auth / account / rate -> affects EVERY email: stop the run, no strikes
 *       transient                    -> retry next cycle, no strike
 *       recipient / other            -> this one student's address: strike
 */
const classifySendError = ({ status, reason, message, code }) => {
  const t = `${reason} ${message}`.toLowerCase();
  const pid = projectRef();

  if (['service_disabled', 'accessnotconfigured', 'has not been used', 'api is disabled', 'not been enabled']
    .some((x) => t.includes(x))) {
    return {
      kind: 'setup',
      hint:
        'A Google API is switched OFF in your Google Cloud project. Enable the Gmail API, Forms API and Drive API at ' +
        `https://console.cloud.google.com/apis/library?project=${pid} then click "Check and send now".`,
    };
  }
  if (status === 401 || t.includes('invalid_grant') || t.includes('invalid credentials') ||
      t.includes('expired or revoked')) {
    return { kind: 'auth', hint: 'Google sign-in is no longer valid. Open Form Studio settings, disconnect and connect Google again.' };
  }
  if (status === 403 && (t.includes('insufficient') || t.includes('scope'))) {
    return { kind: 'auth', hint: 'Gmail "send" permission was not granted. Disconnect, connect again and tick ALL permission boxes.' };
  }
  if (status === 429 || ['ratelimit', 'rate limit', 'quota', 'dailylimit', 'sending limit'].some((x) => t.includes(x))) {
    return {
      kind: 'rate',
      hint: 'Gmail sending limit reached (about 500 emails/day on a normal Gmail, 2000 on Workspace). The remaining emails go out automatically once the limit resets.',
    };
  }
  if (status === 403) {
    return {
      kind: 'account',
      hint: `Google refused to send from this account (${reason || 'forbidden'}: ${message.slice(0, 150)}). If this is a college/Workspace account the admin may block Gmail API access — connect a personal Gmail instead.`,
    };
  }
  if (status === 400 && t.includes('precondition')) {
    return { kind: 'account', hint: 'Gmail refused the request (failedPrecondition). This account cannot send via the Gmail API.' };
  }
  if (status >= 500 || (status === 0 && NETWORK_CODES.has(code))) {
    return { kind: 'transient', hint: `Google/network had a temporary problem (${status || code}); will retry automatically.` };
  }
  if (status === 400) return { kind: 'recipient', hint: `Gmail rejected this message/address: ${message.slice(0, 150)}` };
  return { kind: 'other', hint: `${status || code} ${reason}: ${message.slice(0, 150)}`.trim() };
};

module.exports = { describeError, classifySendError };
