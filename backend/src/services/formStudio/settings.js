const FormStudioSettings = require('../../models/FormStudioSettings');
const { DEFAULT_SETTINGS } = require('./constants');
const { decrypt } = require('./crypto');

const loadSettings = async () => {
  const doc = await FormStudioSettings.findOneAndUpdate(
    { key: 'singleton' },
    { $setOnInsert: { key: 'singleton' } },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  ).lean();
  return { ...DEFAULT_SETTINGS, ...doc };
};

const getAnthropicKey = async () => {
  const doc = await FormStudioSettings.findOne({ key: 'singleton' }).select('+anthropicKeyEnc').lean();
  if (!doc?.anthropicKeyEnc) return process.env.ANTHROPIC_API_KEY || '';
  try { return decrypt(doc.anthropicKeyEnc); } catch { return ''; }
};

module.exports = { loadSettings, getAnthropicKey };
