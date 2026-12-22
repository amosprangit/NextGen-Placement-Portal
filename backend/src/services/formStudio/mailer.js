const MailComposer = require('nodemailer/lib/mail-composer');

// Portal colour scheme (same tokens as tailwind.config.js)
const C = {
  ink: '#12172B', slate: '#5B6472', border: '#E7E6F3', bg: '#F6F5FC',
  blue: '#4F6EF7', violet: '#8B5CF6', magenta: '#E0399A', forest: '#1F9D55', danger: '#E11D48',
};
const GRADIENT = `background:${C.blue};background-image:linear-gradient(90deg,${C.blue} 0%,${C.violet} 55%,${C.magenta} 100%)`;

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const shortRole = (role) => {
  const r = String(role || '').replace(/\s+/g, ' ').trim().replace(/^[ ,]+|[ ,]+$/g, '');
  return r.length <= 60 ? r : `${r.slice(0, 57).replace(/[ ,]+$/, '')}...`;
};

const shell = ({ settings, heading, body, footer }) => `
<div style="font-family:'Segoe UI',Arial,sans-serif;font-size:14px;color:${C.ink};max-width:620px;margin:0 auto;border:1px solid ${C.border};border-radius:14px;overflow:hidden;background:#fff">
  <div style="${GRADIENT};color:#fff;padding:20px 26px">
    <div style="font-size:12px;opacity:.85;letter-spacing:.04em">${esc(settings.senderName)}</div>
    <div style="font-size:21px;font-weight:600;margin-top:3px">${esc(heading)}</div>
  </div>
  <div style="padding:24px 26px;line-height:1.6">${body}</div>
  <div style="background:${C.bg};color:${C.slate};font-size:12px;padding:13px 26px">${esc(footer)}</div>
</div>`;

const signature = (settings) =>
  `<p>${esc(settings.contactLine)}</p><p>Best wishes,<br><b>${esc(settings.senderName)}</b>` +
  `${settings.organisation ? `<br>${esc(settings.organisation)}` : ''}</p>`;

/** Confirmation email sent right after a student registers. */
const buildConfirmationEmail = ({ jd, to, name, answers, submitted, settings, senderEmail }) => {
  const skip = ['declaration', 'why are you'];
  const rows = Object.entries(answers || {})
    .filter(([k, v]) => v && !skip.some((s) => k.toLowerCase().startsWith(s)))
    .map(([k, v]) =>
      `<tr><td style="padding:7px 16px 7px 0;color:${C.slate};vertical-align:top;border-bottom:1px solid ${C.border}">${esc(k)}</td>` +
      `<td style="padding:7px 0;border-bottom:1px solid ${C.border}"><b>${esc(v)}</b></td></tr>`)
    .join('');
  const note = jd.emailNote
    ? `<p style="background:${C.bg};border-left:3px solid ${C.violet};border-radius:6px;padding:10px 12px">${esc(jd.emailNote)}</p>` : '';
  const when = submitted ? ` on ${esc(submitted)}` : '';
  const html = shell({
    settings,
    heading: 'Registration confirmed',
    footer: 'This is an automated confirmation. Registration does not guarantee shortlisting.',
    body: `<p>Dear ${esc(name || 'Student')},</p>
      <p>Thank you for registering for the campus drive of <b>${esc(jd.company)}</b> for the role of <b>${esc(jd.role)}</b>.
      Your registration has been <b style="color:${C.forest}">successfully received</b>${when}.</p>
      <p style="margin-bottom:4px"><b>Your submitted details</b></p>
      <table style="border-collapse:collapse;width:100%">${rows}</table>${note}
      <p><b>What next?</b><br>Eligible candidates will be shortlisted and informed about the next steps through the
      Placement Cell and official student groups. Please keep checking your college email and WhatsApp groups.</p>
      ${signature(settings)}`,
  });
  const text = `Dear ${name || 'Student'},\n\nYour registration for ${jd.company} (${jd.role}) has been received.\n\n` +
    `Regards,\n${settings.senderName}\n${settings.organisation || ''}`;
  return {
    from: senderEmail ? { name: settings.senderName, address: senderEmail } : undefined,
    to,
    subject: `Registration Confirmed - ${jd.company} (${shortRole(jd.role)})`,
    text,
    html,
  };
};

/** Reminder email with Yes / No buttons. `yesUrl` / `noUrl` are signed links to the portal API. */
const buildReminderEmail = ({ jd, to, name, reminder, yesUrl, noUrl, settings, senderEmail }) => {
  const btn = (href, bg, label) =>
    `<a href="${esc(href)}" style="display:inline-block;background:${bg};color:#fff;text-decoration:none;font-weight:600;padding:12px 26px;border-radius:999px;margin:0 10px 10px 0">${esc(label)}</a>`;
  const detail = (label, value) => value
    ? `<tr><td style="padding:5px 16px 5px 0;color:${C.slate}">${label}</td><td><b>${esc(value)}</b></td></tr>` : '';
  const details = detail('When', reminder.when) + detail('Venue', reminder.venue);
  const html = shell({
    settings,
    heading: 'Please confirm your attendance',
    footer: 'You can change your answer later by clicking the other button in this email.',
    body: `<p>Dear ${esc(name || 'Student')},</p>
      <p>This is a reminder about the campus drive: <b>${esc(jd.company)}</b> — ${esc(jd.role)}.</p>
      ${details ? `<table style="border-collapse:collapse">${details}</table>` : ''}
      ${reminder.note ? `<p style="background:${C.bg};border-left:3px solid ${C.violet};border-radius:6px;padding:10px 12px">${esc(reminder.note)}</p>` : ''}
      <p><b>Will you be attending?</b> Please click one button:</p>
      <p>${btn(yesUrl, C.forest, 'Yes, I will attend')}${btn(noUrl, C.danger, 'No, I cannot attend')}</p>
      ${signature(settings)}`,
  });
  const text = `Dear ${name || 'Student'},\n\nReminder: ${jd.company} - ${jd.role}.\n` +
    `${reminder.when ? `When: ${reminder.when}\n` : ''}${reminder.venue ? `Venue: ${reminder.venue}\n` : ''}` +
    `\nWill you attend?\nYES: ${yesUrl}\nNO: ${noUrl}\n\n${settings.senderName}`;
  return {
    from: senderEmail ? { name: settings.senderName, address: senderEmail } : undefined,
    to,
    subject: `Reminder: please confirm your attendance - ${jd.company} (${shortRole(jd.role)})`,
    text,
    html,
  };
};

/** MIME-encode a message the way Gmail's API wants it (base64url "raw"). */
const toRaw = (mailOptions) =>
  new Promise((resolve, reject) => {
    new MailComposer(mailOptions).compile().build((err, buf) => {
      if (err) return reject(err);
      resolve(buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''));
    });
  });

const sendViaGmail = async (gmail, mailOptions) => {
  const raw = await toRaw(mailOptions);
  await gmail.users.messages.send({ userId: 'me', requestBody: { raw } });
};

module.exports = { buildConfirmationEmail, buildReminderEmail, toRaw, sendViaGmail, esc, C };
