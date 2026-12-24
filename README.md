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
2. Set the `GEMINI_API_KEY` in [.env.local](.env.local) to your Gemini API key
3. Run the app:
   `npm run dev`

## Firebase setup

- Enable **Email/Password** and **Google** providers in Firebase Authentication. Configure the authorized domains and email verification template for the deployed app.
- Enable Firebase Storage and deploy [`storage.rules`](./storage.rules). Avatar uploads are limited to verified users and JPG, PNG, or WebP images up to 5 MB; avatar reads are public because profile photos are shown as public profile images.
- Keep Gemini and other server credentials in local/deployment secrets, never in source control.

New email/password accounts receive a verification email and cannot submit community reports until the email is verified. Users can edit their display name and upload a profile photo from the account button.
