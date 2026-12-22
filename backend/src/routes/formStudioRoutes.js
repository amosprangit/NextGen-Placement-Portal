const express = require('express');
const rateLimit = require('express-rate-limit');
const c = require('../controllers/formStudioController');
const { protect, authorize } = require('../middleware/auth');
const { ROLES } = require('../config/constants');

const router = express.Router();

// ---- PUBLIC (cannot carry the admin's JWT; protected by their own one-time/signed checks) ----
const publicLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 60, standardHeaders: true, legacyHeaders: false });
// Google redirects the admin's browser here after consent. Only a `state` issued to a logged-in admin works.
router.get('/google/callback', publicLimiter, c.googleCallback);
// Yes / No links inside the reminder email. Protected by an HMAC token tied to (form, email).
router.get('/rsvp', publicLimiter, c.rsvpRespond);

// ---- EVERYTHING BELOW: admin (placement cell) only ----
router.use(protect, authorize(ROLES.ADMIN));

router.get('/status', c.getStatus);
router.get('/google/auth-url', c.getAuthUrl);
router.delete('/google', c.disconnectGoogle);
router.post('/google/diagnose', c.diagnose);

router.get('/settings', c.getSettings);
router.put('/settings', c.updateSettings);

router.get('/forms', c.listForms);
router.post('/forms/analyze', c.analyzeJd);
router.post('/forms/import', c.importForm);
router.post('/forms', c.createForm);
router.get('/forms/:id', c.getForm);
router.delete('/forms/:id', c.removeForm);
router.post('/forms/:id/check', c.checkNow);
router.post('/forms/:id/toggle', c.toggleAuto);
router.post('/forms/:id/test-email', c.testEmail);
router.post('/forms/:id/grant-editors', c.grantEditorsNow);
router.put('/forms/:id/reminder', c.saveReminder);
router.post('/forms/:id/reminders/send', c.sendRemindersNow);
router.get('/forms/:id/jobs/:kind', c.jobStatus);

module.exports = router;
