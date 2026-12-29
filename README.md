<div align="center">
<img width="1200" height="475" alt="GHBanner" src="https://ai.google.dev/static/site-assets/images/share-ais-513315318.png" />
</div>

# Run and deploy your AI Studio app

This contains everything you need to run your app locally.

View your app in AI Studio: https://ai.studio/apps/d2117a0a-19b2-4a17-9b9e-ca90b6d1ab91

## Run Locally

**Prerequisites:**  Node.js


1. Install dependencies:
   `npm install`
2. Add `VITE_GOOGLE_MAPS_API_KEY=<your Google Maps API key>` to the root `.env` file.
3. Add `GEMINI_API_KEY=<your Gemini API key>` to `.env` if using server-side Gemini features.
4. Run the app:
   `npm run dev`

The Maps key is used by the browser, so it is included in the built app. In Google Cloud Console, enable billing and the Maps JavaScript API and Places API, then restrict the key to those APIs and your website referrers (for local development, include `localhost`). Keep local SDK/API keys in `.env`; never commit it. Only `.env.example` belongs in source control.

## Vercel environment variables

In the Vercel project, open **Settings → Environment Variables** and add `VITE_GOOGLE_MAPS_API_KEY` with your Google Maps API key. The Vite build also accepts an existing `GOOGLE_MAPS_API_KEY` and exposes only that Maps key to the browser bundle. Apply the variable to the environments you deploy (Production and, if needed, Preview/Development), then create a new deployment so Vite can include the variable in the build. Updating a variable does not change deployments that have already been built.

## Firebase setup

- Enable **Email/Password** and **Google** providers in Firebase Authentication. Configure the authorized domains and email verification template for the deployed app.
- Enable Firebase Storage and deploy [`storage.rules`](./storage.rules). Avatar uploads are limited to verified users and JPG, PNG, or WebP images up to 5 MB; avatar reads are public because profile photos are shown as public profile images.
- Keep Gemini and other server credentials in local/deployment secrets, never in source control.

New email/password accounts receive a verification email and cannot submit community reports until the email is verified. Users can edit their display name and upload a profile photo from the account button.
