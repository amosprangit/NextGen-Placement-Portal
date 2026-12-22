const mongoose = require('mongoose');

/** One row per (form, student email): when they were reminded and what they answered. */
const schema = new mongoose.Schema(
  {
    form: { type: mongoose.Schema.Types.ObjectId, ref: 'FormStudioForm', required: true, index: true },
    email: { type: String, required: true, lowercase: true, trim: true },
    name: { type: String, default: '' },
    remindedAt: Date,
    answer: { type: String, enum: ['', 'yes', 'no'], default: '' },
    answeredAt: Date,
  },
  { timestamps: true }
);
schema.index({ form: 1, email: 1 }, { unique: true });

module.exports = mongoose.model('FormStudioRsvp', schema);
