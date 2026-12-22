const mongoose = require('mongoose');

/** Short-lived record linking a Google sign-in attempt to the admin who started it (PKCE verifier + CSRF state). */
const schema = new mongoose.Schema({
  state: { type: String, required: true, unique: true },
  codeVerifier: { type: String, required: true },
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  createdAt: { type: Date, default: Date.now, expires: 600 }, // auto-deleted after 10 minutes
});

module.exports = mongoose.model('FormStudioOAuthState', schema);
