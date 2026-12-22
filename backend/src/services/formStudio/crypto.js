const crypto = require('crypto');

/**
 * AES-256-GCM encryption for secrets stored in MongoDB (Google refresh token,
 * Anthropic API key). The key comes from FORM_STUDIO_ENC_KEY (64 hex chars).
 * If it is not set we derive one from JWT_SECRET so the feature still works,
 * but note: rotating JWT_SECRET would then require reconnecting Google.
 */
let warned = false;

const getKey = () => {
  const raw = process.env.FORM_STUDIO_ENC_KEY;
  if (raw && /^[0-9a-fA-F]{64}$/.test(raw)) return Buffer.from(raw, 'hex');
  if (process.env.JWT_SECRET) {
    if (!warned) {
      console.warn('[formStudio] FORM_STUDIO_ENC_KEY not set — deriving the encryption key from JWT_SECRET.');
      warned = true;
    }
    return crypto.createHash('sha256').update(`form-studio:${process.env.JWT_SECRET}`).digest();
  }
  throw new Error('Set FORM_STUDIO_ENC_KEY (64 hex characters) in the backend .env');
};

const encrypt = (plain) => {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getKey(), iv);
  const data = Buffer.concat([cipher.update(String(plain), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return ['v1', iv.toString('base64'), tag.toString('base64'), data.toString('base64')].join(':');
};

const decrypt = (payload) => {
  const [v, iv, tag, data] = String(payload || '').split(':');
  if (v !== 'v1' || !iv || !tag || !data) throw new Error('Unreadable encrypted value');
  const decipher = crypto.createDecipheriv('aes-256-gcm', getKey(), Buffer.from(iv, 'base64'));
  decipher.setAuthTag(Buffer.from(tag, 'base64'));
  return Buffer.concat([decipher.update(Buffer.from(data, 'base64')), decipher.final()]).toString('utf8');
};

module.exports = { encrypt, decrypt };
