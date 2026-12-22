const crypto = require('crypto');
const FormStudioRsvp = require('../../models/FormStudioRsvp');
const { esc, C } = require('./mailer');

const secret = () =>
  process.env.FORM_STUDIO_RSVP_SECRET || process.env.FORM_STUDIO_ENC_KEY || process.env.JWT_SECRET || '';

/** Base URL students' browsers can reach (the Vercel domain, which proxies /api to the backend). */
const publicBase = () => {
  const fromEnv = process.env.PUBLIC_API_URL || (process.env.CLIENT_URL || '').split(',')[0] || 'http://localhost:5000';
  return fromEnv.trim().replace(/\/$/, '');
};

const sign = (formId, email) =>
  crypto.createHmac('sha256', secret()).update(`${formId}|${String(email).toLowerCase()}`).digest('base64url').slice(0, 24);

const verify = (formId, email, token) => {
  if (!secret() || !token) return false;
  const a = Buffer.from(sign(formId, email));
  const b = Buffer.from(String(token));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
};

const link = (formId, email, answer) => {
  const q = new URLSearchParams({ a: answer, f: String(formId), e: String(email).toLowerCase(), t: sign(formId, email) });
  return `${publicBase()}/api/form-studio/rsvp?${q.toString()}`;
};

const recordAnswer = async ({ formId, email, answer }) => {
  await FormStudioRsvp.findOneAndUpdate(
    { form: formId, email: String(email).toLowerCase() },
    { $set: { answer, answeredAt: new Date() }, $setOnInsert: { form: formId, email: String(email).toLowerCase() } },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  );
};

/** Small standalone page shown after a student clicks Yes / No in their email (portal colours). */
const renderPage = ({ title, heading, message, tone = 'ok', switchUrl, switchLabel }) => {
  const accent = tone === 'ok' ? C.forest : tone === 'no' ? C.danger : C.slate;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title>
<link href="https://fonts.googleapis.com/css2?family=Fraunces:wght@500;600&family=Source+Sans+3:wght@400;600&display=swap" rel="stylesheet">
<style>
body{margin:0;background:${C.bg};color:${C.ink};font-family:'Source Sans 3','Segoe UI',Arial,sans-serif;display:grid;min-height:100vh;place-items:center;padding:20px}
.card{background:#fff;border:1px solid ${C.border};border-radius:20px;max-width:480px;width:100%;overflow:hidden}
.bar{height:6px;background:linear-gradient(90deg,${C.blue},${C.violet} 55%,${C.magenta})}
.in{padding:30px}
h1{font-family:Fraunces,Georgia,serif;font-size:24px;margin:0 0 10px;color:${accent}}
p{line-height:1.6;margin:0 0 12px;color:${C.slate}}
a{color:${C.violet};font-weight:600}
.s{font-size:12px;margin-top:18px}
</style></head><body><div class="card"><div class="bar"></div><div class="in">
<h1>${esc(heading)}</h1><p>${esc(message)}</p>
${switchUrl ? `<p>Changed your mind? <a href="${esc(switchUrl)}">${esc(switchLabel)}</a></p>` : ''}
<p class="s">NextGen CareerConnect · Placement Cell</p></div></div></body></html>`;
};

module.exports = { sign, verify, link, recordAnswer, renderPage, publicBase };
