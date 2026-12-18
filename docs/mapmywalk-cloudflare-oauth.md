# MapMyWalk Cloudflare OAuth foundation

This slice keeps the registered callback unchanged: `https://workout-pwa-968.pages.dev/mapmyfitness/callback`. Pages Functions route it to `functions/mapmyfitness/callback.js`; no developer-portal change is required. The authorization and token URLs default to MapMyFitness API v7.2 and remain configurable until the provider account confirms the exact API product endpoint.

## Functions

- `GET /api/mapmywalk/oauth/start` creates a one-time, expiring state and redirects to authorization.
- `GET /mapmyfitness/callback` validates state and the HttpOnly session cookie, exchanges the code server-side, and stores encrypted tokens.
- `GET /api/mapmywalk/oauth/status` returns connection metadata only.
- `GET /api/mapmywalk/activities` is read-only and requires the session cookie; the activity URL is explicit configuration.

## Cloudflare configuration

Set non-secret variables `MAPMYWALK_CLIENT_ID`, exact `MAPMYWALK_CALLBACK_URL`, `MAPMYWALK_AUTHORIZATION_URL`, `MAPMYWALK_TOKEN_URL`, and the verified `MAPMYWALK_ACTIVITIES_URL`. Store `MAPMYWALK_CLIENT_SECRET` and a randomly generated `MAPMYWALK_TOKEN_ENCRYPTION_KEY` as encrypted secrets. Bind two private KV namespaces as `MAPMYWALK_OAUTH_STATE` and `MAPMYWALK_TOKENS`; do not expose either binding to browser code. Use separate namespace IDs and secrets for Preview and Production. Restrict these routes to the authenticated HttpOnly session established by the callback; do not add credentials to URLs, logs, or client storage.

The token record is encrypted with AES-GCM before KV storage. State records expire after ten minutes and are deleted after use. Access tokens refresh server-side near expiry; refresh tokens are rotated when the provider returns a replacement. Provider failures and malformed responses return generic errors.

## Manual steps

1. Create Preview and Production KV namespaces and bind them under the names above.
2. Add the variables/secrets separately in each Cloudflare Pages environment.
3. Set the verified read-only activities endpoint before enabling `/activities`.
4. Confirm the existing callback remains registered exactly as shown above.
5. Run the mocked test suite and a Preview-only authorization smoke test; do not place tokens in issue comments or fixtures.

No database, cardio import, historical record, or production setting is changed by this slice.
