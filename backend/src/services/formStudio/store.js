const FormStudioForm = require('../../models/FormStudioForm');
const FormStudioRsvp = require('../../models/FormStudioRsvp');

/** Mongo-backed implementation of what confirmations/reminders need. (Tests use an in-memory fake.) */
const formStore = {
  // Real send: remember the response AND count the email.
  markSent: (formId, rid) =>
    FormStudioForm.updateOne({ _id: formId, sentResponseIds: { $ne: rid } },
      { $push: { sentResponseIds: rid }, $inc: { emailsSent: 1 } }),
  // Baseline: remember responses that were already confirmed elsewhere, without counting them as sent here.
  addBaseline: (formId, rids) =>
    FormStudioForm.updateOne({ _id: formId }, { $addToSet: { sentResponseIds: { $each: rids } }, $set: { baselinePending: false } }),
  async strike(formId, rid, reason) {
    const r = await FormStudioForm.updateOne({ _id: formId, 'failures.rid': rid },
      { $inc: { 'failures.$.strikes': 1 }, $set: { 'failures.$.reason': reason } });
    if (!r.matchedCount) await FormStudioForm.updateOne({ _id: formId }, { $push: { failures: { rid, strikes: 1, reason } } });
  },
  clearFailures: (formId) => FormStudioForm.updateOne({ _id: formId }, { $set: { failures: [] } }),
  setInvalid: (formId, list) => FormStudioForm.updateOne({ _id: formId }, { $set: { invalid: list } }),
  setLastError: (formId, text) => FormStudioForm.updateOne({ _id: formId }, { $set: { lastError: text || '' } }),
};

const rsvpStore = {
  forForm: (formId) => FormStudioRsvp.find({ form: formId }).lean(),
  markReminded: (formId, email, name) =>
    FormStudioRsvp.findOneAndUpdate(
      { form: formId, email: String(email).toLowerCase() },
      { $set: { remindedAt: new Date(), ...(name ? { name } : {}) }, $setOnInsert: { form: formId, email: String(email).toLowerCase() } },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    ),
};

module.exports = { formStore, rsvpStore };
