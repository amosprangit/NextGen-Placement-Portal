const mongoose = require('mongoose');
const { DEFAULT_SETTINGS } = require('../services/formStudio/constants');

/** Singleton settings document (branding, form defaults, email behaviour). */
const schema = new mongoose.Schema(
  {
    key: { type: String, default: 'singleton', unique: true },
    organisation: { type: String, default: DEFAULT_SETTINGS.organisation, trim: true },
    senderName: { type: String, default: DEFAULT_SETTINGS.senderName, trim: true },
    contactLine: { type: String, default: DEFAULT_SETTINGS.contactLine, trim: true },
    colleges: { type: [String], default: DEFAULT_SETTINGS.colleges },
    defaultBranches: { type: [String], default: DEFAULT_SETTINGS.defaultBranches },
    courses: { type: [String], default: DEFAULT_SETTINGS.courses },
    collaborators: { type: [String], default: [] },
    responderAccess: { type: String, enum: ['ANYONE', 'NONE'], default: 'ANYONE' },
    sendEmails: { type: Boolean, default: true },
    pollSeconds: { type: Number, default: DEFAULT_SETTINGS.pollSeconds, min: 20 },
    claudeModel: { type: String, default: DEFAULT_SETTINGS.claudeModel },
    anthropicKeyEnc: { type: String, default: '', select: false },
  },
  { timestamps: true }
);

module.exports = mongoose.model('FormStudioSettings', schema);
