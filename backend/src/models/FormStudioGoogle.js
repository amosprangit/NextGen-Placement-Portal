const mongoose = require('mongoose');

/** The single Google account the Form Studio acts as. Tokens are stored encrypted (AES-256-GCM). */
const schema = new mongoose.Schema(
  {
    key: { type: String, default: 'singleton', unique: true },
    email: String,
    tokensEnc: { type: String, select: false },
    scopes: [String],
    connectedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    connectedAt: Date,
    lastError: { type: String, default: '' },
  },
  { timestamps: true }
);

module.exports = mongoose.model('FormStudioGoogle', schema);
