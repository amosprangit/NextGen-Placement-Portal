const mongoose = require('mongoose');

/** One document per Google Form created (or imported) through the Form Studio. */
const failureSchema = new mongoose.Schema(
  { rid: String, strikes: { type: Number, default: 0 }, reason: String },
  { _id: false }
);
const shareSchema = new mongoose.Schema(
  { email: String, access: { type: String, enum: ['editor', 'commenter', 'viewer'] }, at: Date },
  { _id: false }
);
const invalidSchema = new mongoose.Schema({ rid: String, label: String }, { _id: false });

const formStudioFormSchema = new mongoose.Schema(
  {
    googleFormId: { type: String, required: true, unique: true, index: true },
    title: { type: String, required: true },
    jd: { type: mongoose.Schema.Types.Mixed, default: {} },
    editUrl: String,
    responseUrl: String,
    autoEmail: { type: Boolean, default: true },

    // --- confirmation-email bookkeeping ---
    sentResponseIds: { type: [String], default: [] },
    failures: { type: [failureSchema], default: [] },
    invalid: { type: [invalidSchema], default: [] },
    emailsSent: { type: Number, default: 0 },
    lastError: { type: String, default: '' },
    // Imported forms whose existing registrants were already confirmed elsewhere
    // (e.g. by the old Apps Script): on the next check, mark them all as "sent" WITHOUT emailing.
    baselinePending: { type: Boolean, default: false },

    editors: { type: [String], default: [] },
    // Everyone this form was shared with by a placement officer, and at what level.
    shares: { type: [shareSchema], default: [] },

    // --- attendance reminder content (the Yes/No email) ---
    reminder: {
      when: { type: String, default: '' },
      venue: { type: String, default: '' },
      note: { type: String, default: '' },
    },

    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true }
);

module.exports = mongoose.model('FormStudioForm', formStudioFormSchema);
