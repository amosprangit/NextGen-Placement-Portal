/**
 * One-time import of the OLD Python Form Studio data into MongoDB.
 *
 *   cd backend
 *   npm run import-form-studio -- ../path/to/old/data            # folder containing forms.json (+ settings.json)
 *   npm run import-form-studio -- ../old/data --no-baseline      # see note below
 *
 * Forms are marked "baselinePending" by default: on the first check, everybody who has ALREADY
 * registered is recorded as "confirmed" WITHOUT being emailed again (they were emailed by the old
 * app / Apps Script). Use --no-baseline only if nobody was ever emailed for those forms.
 */
require('dotenv').config();
const fs = require('fs');
const path = require('path');

const camelJd = (jd = {}) => ({
  company: jd.company, role: jd.role, location: jd.location, jobType: jd.job_type,
  package: jd.package, deadline: jd.deadline, summary: jd.summary,
  minCgpa: jd.min_cgpa, maxBacklogs: jd.max_backlogs,
  batches: jd.batches, branches: jd.branches, skills: jd.skills,
  selectionProcess: jd.selection_process, emailNote: jd.email_note, extraQuestions: jd.extra_questions,
});

/** Pure function (unit-tested): old forms.json record -> FormStudioForm fields. */
const transformLegacyForm = (googleFormId, rec, { baseline = true } = {}) => {
  const { normalizeJd } = require('../services/formStudio/jdParser');
  return {
    googleFormId,
    title: rec.title,
    jd: normalizeJd(camelJd(rec.jd)),
    editUrl: rec.edit_url,
    responseUrl: rec.response_url,
    autoEmail: rec.auto_email !== false,
    sentResponseIds: rec.sent_response_ids || [],
    emailsSent: rec.emails_sent || 0,
    editors: rec.editors || [],
    baselinePending: baseline,
    ...(rec.created ? { createdAt: new Date(rec.created) } : {}),
  };
};

const transformLegacySettings = (s = {}) => ({
  organisation: s.organisation, senderName: s.sender_name, contactLine: s.contact_line,
  colleges: s.colleges, defaultBranches: s.default_branches, courses: s.courses,
  collaborators: s.collaborators, responderAccess: s.responder_access,
  sendEmails: s.send_emails, pollSeconds: s.poll_seconds, claudeModel: s.claude_model,
});

const main = async () => {
  const args = process.argv.slice(2);
  const baseline = !args.includes('--no-baseline');
  const dir = path.resolve(args.find((a) => !a.startsWith('--')) || '.');
  const formsFile = fs.statSync(dir).isDirectory() ? path.join(dir, 'forms.json') : dir;
  const settingsFile = path.join(path.dirname(formsFile), 'settings.json');
  if (!fs.existsSync(formsFile)) throw new Error(`forms.json not found at ${formsFile}`);

  const mongoose = require('mongoose');
  const connectDB = require('../config/db');
  const FormStudioForm = require('../models/FormStudioForm');
  const FormStudioSettings = require('../models/FormStudioSettings');
  const { encrypt } = require('../services/formStudio/crypto');
  await connectDB();

  const legacy = JSON.parse(fs.readFileSync(formsFile, 'utf8'));
  let added = 0;
  let skipped = 0;
  for (const [gid, rec] of Object.entries(legacy)) {
    if (await FormStudioForm.exists({ googleFormId: gid })) { skipped += 1; continue; }
    await FormStudioForm.create(transformLegacyForm(gid, rec, { baseline }));
    added += 1;
  }
  console.log(`Forms: ${added} imported, ${skipped} already present.`);

  if (fs.existsSync(settingsFile)) {
    const old = JSON.parse(fs.readFileSync(settingsFile, 'utf8'));
    const update = Object.fromEntries(Object.entries(transformLegacySettings(old)).filter(([, v]) => v !== undefined));
    if (old.anthropic_api_key) update.anthropicKeyEnc = encrypt(old.anthropic_api_key);
    await FormStudioSettings.findOneAndUpdate({ key: 'singleton' }, { $set: update }, { upsert: true, setDefaultsOnInsert: true });
    console.log('Settings imported.');
  }
  await mongoose.disconnect();
};

if (require.main === module) main().catch((e) => { console.error(e.message); process.exit(1); });

module.exports = { transformLegacyForm, transformLegacySettings };
