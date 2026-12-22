const { buildFormTitle, buildFormDescription } = require('./messages');
const { getAlwaysEditors } = require('./constants');

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const editorEmails = (settings) => {
  const seen = new Map();
  for (const e of [...getAlwaysEditors(), ...(settings.collaborators || [])]) {
    const t = String(e || '').trim();
    if (t && !seen.has(t.toLowerCase())) seen.set(t.toLowerCase(), t);
  }
  return [...seen.values()];
};

/** The questions every registration form gets (unchanged from the original Form Studio). */
const buildQuestions = (jd, settings) => {
  const branches = jd.branches?.length ? jd.branches : settings.defaultBranches;
  const q = [
    { title: 'Student Name', type: 'text', required: true, description: 'Enter your full name.' },
    { title: 'ERP Number', type: 'text', required: true },
    { title: 'Enrollment Number', type: 'text', required: true },
    { title: 'Email Address (College Email)', type: 'text', required: true, description: 'Your confirmation email will be sent here.' },
    { title: 'Phone Number', type: 'text', required: true },
    { title: 'College/University', type: 'multiple_choice', required: true, options: settings.colleges },
    { title: 'Department', type: 'dropdown', required: true, options: branches },
    { title: 'Course', type: 'dropdown', required: true, options: settings.courses },
    { title: 'Semester', type: 'multiple_choice', required: true, options: ['1', '2', '3', '4', '5', '6', '7', '8'] },
  ];
  if (jd.batches?.length) q.push({ title: 'Passing-out Batch', type: 'multiple_choice', required: true, options: jd.batches });
  if (jd.skills?.length) {
    q.push({
      title: `Skills relevant to ${jd.role}`, type: 'checkbox', required: true,
      options: [...jd.skills, 'None of the above'], description: 'Select all that apply.',
    });
  }
  if (jd.selectionProcess?.length) {
    q.push({ title: 'Selection process (for your information)', type: 'info', description: jd.selectionProcess.join(' → ') });
  }
  q.push({ title: 'Upload Resume', type: 'text', required: true });
  for (const extra of jd.extraQuestions || []) q.push({ title: extra.title, type: 'text', required: !!extra.required });
  q.push({
    title: 'Declaration', type: 'checkbox', required: true,
    options: ['I confirm that all the information provided is correct and I meet the eligibility criteria for this drive.'],
  });
  return q;
};

const buildItem = (question, index) => {
  const item = { title: question.title };
  if (question.description) item.description = question.description;
  if (question.type === 'info') {
    item.textItem = {};
    return { createItem: { item, location: { index } } };
  }
  const body = { required: !!question.required };
  if (question.type === 'text') body.textQuestion = { paragraph: false };
  else if (question.type === 'paragraph') body.textQuestion = { paragraph: true };
  else if (['multiple_choice', 'checkbox', 'dropdown'].includes(question.type)) {
    const type = { multiple_choice: 'RADIO', checkbox: 'CHECKBOX', dropdown: 'DROP_DOWN' }[question.type];
    body.choiceQuestion = { type, options: question.options.map((o) => ({ value: String(o) })) };
  } else throw new Error(`Unsupported question type: ${question.type}`);
  item.questionItem = { question: body };
  return { createItem: { item, location: { index } } };
};

const grantEditors = async (driveClient, formId, emails, sleep = wait, role = 'writer') => {
  const granted = [];
  const warnings = [];
  for (const email of emails) {
    let lastErr = null;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        await driveClient.permissions.create({
          fileId: formId, sendNotificationEmail: true, fields: 'id',
          requestBody: { type: 'user', role, emailAddress: email },
        });
        granted.push(email);
        lastErr = null;
        break;
      } catch (err) {
        lastErr = err;
        await sleep(1500 * (attempt + 1)); // a brand-new file can take a moment to become shareable
      }
    }
    if (lastErr) warnings.push(`Could not share with ${email}: ${String(lastErr.message).slice(0, 160)}`);
  }
  return { granted, warnings };
};

const createFormFull = async ({ clients, jd, settings, sleep }) => {
  const warnings = [];
  const title = buildFormTitle(jd);
  const { data: created } = await clients.forms.forms.create({ requestBody: { info: { title, documentTitle: title } } });
  const formId = created.formId;

  const requests = [{ updateFormInfo: { info: { description: buildFormDescription(jd) }, updateMask: 'description' } }];
  buildQuestions(jd, settings).forEach((q, i) => requests.push(buildItem(q, i)));
  await clients.forms.forms.batchUpdate({ formId, requestBody: { requests } });

  try {
    await clients.forms.forms.setPublishSettings({
      formId,
      requestBody: { publishSettings: { publishState: { isPublished: true, isAcceptingResponses: true } }, updateMask: 'publishState' },
    });
  } catch (err) {
    warnings.push(`Form created but auto-publish failed - publish it manually from the Google Form editor. (${String(err.message).slice(0, 150)})`);
  }

  const { granted, warnings: editorWarnings } = await grantEditors(clients.drive, formId, editorEmails(settings), sleep);
  warnings.push(...editorWarnings);

  if ((settings.responderAccess || 'ANYONE').toUpperCase() === 'ANYONE') {
    try {
      await clients.drive.permissions.create({
        fileId: formId, sendNotificationEmail: false, fields: 'id',
        requestBody: { type: 'anyone', role: 'reader', view: 'published' },
      });
    } catch (err) {
      warnings.push(`Could not enable 'anyone with link' responses: ${String(err.message).slice(0, 120)}`);
    }
  }

  const { data: form } = await clients.forms.forms.get({ formId });
  return {
    googleFormId: formId,
    editUrl: `https://docs.google.com/forms/d/${formId}/edit`,
    responseUrl: form.responderUri || `https://docs.google.com/forms/d/${formId}/viewform`,
    title,
    editors: granted,
    warnings,
  };
};

module.exports = { editorEmails, buildQuestions, buildItem, grantEditors, createFormFull };
