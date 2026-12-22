# Form Studio – setup & what changed

## What was fixed
Backend: installed Google packages; added `models/FormStudioOAuthState.js`; moved routes to `routes/formStudioRoutes.js`
and mounted at `/api/form-studio`; email watcher now starts with the server; added `npm run import-form-studio`;
generated `FORM_STUDIO_ENC_KEY`; added Editor / Commenter / Viewer sharing (`shares` stored per form).
Frontend: moved the 4 Form Studio screens to `src/pages/admin/formStudio/`; created
`src/components/formStudio/shared.jsx`; added routes in `App.jsx`, a "Form Studio" sidebar link, and a "Share this form" panel.

## You still must do (cannot be done in code)
1. Google Cloud Console: enable Forms API, Drive API, Gmail API.
2. Create OAuth client (Web application). Authorised redirect URI must equal GOOGLE_REDIRECT_URI:
   prod  https://next-gen-placement-portal.vercel.app/api/form-studio/google/callback
   local http://localhost:5173/api/form-studio/google/callback
3. OAuth consent screen -> add your Gmail under "Test users".
4. Put GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in backend/.env.
5. Optional: set FORM_STUDIO_ALWAYS_EDITORS (default adds two hard-coded emails from constants.js to every form).

## Run
    cd backend && npm install && npm run dev
    cd ..      && npm install && npm run dev
Log in as admin -> Form Studio -> Connect Google (tick ALL permission boxes) -> run Diagnose -> New form from JD.
