const crypto = require('crypto');
const { OAuth2Client, CodeChallengeMethod } = require('google-auth-library');
const { forms } = require('@googleapis/forms');
const { drive } = require('@googleapis/drive');
const { gmail } = require('@googleapis/gmail');
const FormStudioGoogle = require('../../models/FormStudioGoogle');
const FormStudioOAuthState = require('../../models/FormStudioOAuthState');
const { encrypt, decrypt } = require('./crypto');
const { SCOPES } = require('./constants');

const oauthConfig = () => ({
  clientId: process.env.GOOGLE_CLIENT_ID,
  clientSecret: process.env.GOOGLE_CLIENT_SECRET,
  redirectUri: process.env.GOOGLE_REDIRECT_URI,
});

const isConfigured = () => Object.values(oauthConfig()).every(Boolean);

const newClient = () => {
  const { clientId, clientSecret, redirectUri } = oauthConfig();
  return new OAuth2Client(clientId, clientSecret, redirectUri);
};

/** Step 1: the admin clicks "Connect Google" -> we hand back Google's consent URL. */
const createAuthUrl = async (userId) => {
  if (!isConfigured()) {
    throw new Error('Google OAuth is not configured. Set GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET and GOOGLE_REDIRECT_URI in the backend .env');
  }
  const client = newClient();
  const state = crypto.randomBytes(24).toString('hex');
  const { codeVerifier, codeChallenge } = await client.generateCodeVerifierAsync();
  await FormStudioOAuthState.create({ state, codeVerifier, user: userId });
  return client.generateAuthUrl({
    access_type: 'offline',
    prompt: 'select_account consent',
    include_granted_scopes: true,
    scope: SCOPES,
    state,
    code_challenge: codeChallenge,
    code_challenge_method: CodeChallengeMethod.S256,
  });
};

const fetchAccountEmail = async (auth) => {
  const { data } = await drive({ version: 'v3', auth }).about.get({ fields: 'user(emailAddress)' });
  return data?.user?.emailAddress || '';
};

/** Step 2: Google redirects back with ?code&state. Only a state we issued to an admin is accepted. */
const completeSignIn = async ({ code, state }) => {
  const saved = await FormStudioOAuthState.findOneAndDelete({ state });
  if (!saved) throw new Error('Sign-in session expired. Please click "Connect Google account" again.');

  const client = newClient();
  const { tokens } = await client.getToken({ code, codeVerifier: saved.codeVerifier });

  const granted = String(tokens.scope || '').split(' ');
  if (SCOPES.some((s) => !granted.includes(s))) {
    throw new Error('Some permissions were not granted. Connect again and TICK ALL the permission checkboxes (Forms, Drive, Gmail).');
  }
  if (!tokens.refresh_token) {
    throw new Error('Google did not return a long-lived sign-in. Remove the app at myaccount.google.com/permissions and connect again.');
  }
  client.setCredentials(tokens);
  const email = await fetchAccountEmail(client);

  await FormStudioGoogle.findOneAndUpdate(
    { key: 'singleton' },
    { email, tokensEnc: encrypt(JSON.stringify(tokens)), scopes: granted, connectedBy: saved.user, connectedAt: new Date(), lastError: '' },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  );
  return { email };
};

/** Connection info for the UI (never includes tokens). */
const getConnectionInfo = async () => {
  const c = await FormStudioGoogle.findOne({ key: 'singleton' }).lean();
  return c ? { connected: true, email: c.email, connectedAt: c.connectedAt, lastError: c.lastError || '' } : { connected: false };
};

const markError = async (message) => {
  await FormStudioGoogle.updateOne({ key: 'singleton' }, { $set: { lastError: message || '' } });
};

/** Authorised Forms/Drive/Gmail clients for the connected account, or null if not connected. */
const getClients = async () => {
  const conn = await FormStudioGoogle.findOne({ key: 'singleton' }).select('+tokensEnc');
  if (!conn || !conn.tokensEnc) return null;

  let current = JSON.parse(decrypt(conn.tokensEnc));
  const auth = newClient();
  auth.setCredentials(current);
  // Google refreshes the access token on its own; persist the new one so we keep working after restarts.
  auth.on('tokens', (t) => {
    current = { ...current, ...t };
    FormStudioGoogle.updateOne({ key: 'singleton' }, { $set: { tokensEnc: encrypt(JSON.stringify(current)), lastError: '' } })
      .catch((e) => console.error('[formStudio] could not persist refreshed token:', e.message));
  });

  return {
    auth,
    email: conn.email,
    forms: forms({ version: 'v1', auth }),
    drive: drive({ version: 'v3', auth }),
    gmail: gmail({ version: 'v1', auth }),
  };
};

const disconnect = async () => {
  const conn = await FormStudioGoogle.findOne({ key: 'singleton' }).select('+tokensEnc');
  if (conn?.tokensEnc) {
    try {
      const t = JSON.parse(decrypt(conn.tokensEnc));
      await newClient().revokeToken(t.refresh_token || t.access_token);
    } catch { /* best effort */ }
  }
  await FormStudioGoogle.deleteOne({ key: 'singleton' });
};

module.exports = { isConfigured, createAuthUrl, completeSignIn, getConnectionInfo, getClients, markError, disconnect };
