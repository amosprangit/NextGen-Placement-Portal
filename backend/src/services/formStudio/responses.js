const { EMAIL_FIND_RE } = require('./constants');

const answerText = (answer) =>
  (answer?.textAnswers?.answers || []).map((v) => v.value || '').join(', ');

const extractEmail = (text) => {
  const m = EMAIL_FIND_RE.exec(text || '');
  return m ? m[0].replace(/^\.+|\.+$/g, '') : '';
};

const formatIst = (iso) => {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('en-IN', {
    day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true, timeZone: 'Asia/Kolkata',
  });
};

/** Every response of a Google Form as { rid, name, email, submitted, submittedAt, answers }. */
const fetchResponses = async (formsClient, formId) => {
  const { data: form } = await formsClient.forms.get({ formId });
  const qmap = {};
  for (const item of form.items || []) {
    const qid = item.questionItem?.question?.questionId;
    if (qid) qmap[qid] = item.title || '';
  }
  const entries = Object.entries(qmap);
  const emailQid =
    (entries.find(([, t]) => t.toLowerCase().startsWith('email')) ||
     entries.find(([, t]) => t.toLowerCase().includes('email')) || [])[0];
  const nameQid = (entries.find(([, t]) => t.toLowerCase().startsWith('student name')) || [])[0];

  const rows = [];
  let pageToken;
  do {
    const { data } = await formsClient.forms.responses.list({ formId, pageToken });
    for (const r of data.responses || []) {
      const raw = r.answers || {};
      const email = extractEmail((emailQid && raw[emailQid] ? answerText(raw[emailQid]).trim() : '') || r.respondentEmail || '');
      const name = nameQid && raw[nameQid] ? answerText(raw[nameQid]).trim() : '';
      const answers = {};
      for (const [q, a] of Object.entries(raw)) if (qmap[q]) answers[qmap[q]] = answerText(a);
      rows.push({
        rid: r.responseId,
        name,
        email,
        submitted: formatIst(r.lastSubmittedTime),
        submittedAt: r.lastSubmittedTime || null,
        answers,
      });
    }
    pageToken = data.nextPageToken;
  } while (pageToken);
  return rows;
};

module.exports = { fetchResponses, extractEmail, answerText };
