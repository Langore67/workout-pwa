# MapMyWalk Cloudflare OAuth foundation

The registered Production callback remains `https://workout-pwa-968.pages.dev/mapmyfitness/callback`. Preview must use a separately registered stable Preview callback; it must never redirect through Production. The verified documented API version is v7.1; the Workout collection is `https://api.mapmyfitness.com/v7.1/workout/`. Do not configure an unverified v7.2 or alternate activity URL.

## Functions

- `GET /api/mapmywalk/oauth/start` creates a one-time, expiring state and redirects to authorization.
- `GET /mapmyfitness/callback` validates state and the HttpOnly session cookie, exchanges the code server-side, and stores encrypted tokens.
- `GET /api/mapmywalk/oauth/status` returns connection metadata only.
- `GET /api/mapmywalk/activities` is read-only and requires the session cookie; the activity URL is explicit configuration.

## Cloudflare configuration

Bind one Durable Object namespace as `MAPMYWALK_COORDINATOR`, with a separate namespace in Preview and Production. Set `MAPMYWALK_CLIENT_ID`, exact environment callback, `MAPMYWALK_AUTHORIZATION_URL`, `MAPMYWALK_TOKEN_URL`, `MAPMYWALK_ACTIVITIES_URL=https://api.mapmyfitness.com/v7.1/workout/`, `MAPMYWALK_ACCESS_ISSUER`, `MAPMYWALK_ACCESS_AUDIENCE`, and `MAPMYWALK_OWNER_EMAIL`. Store `MAPMYWALK_CLIENT_SECRET` and `MAPMYWALK_TOKEN_ENCRYPTION_KEY` as encrypted secrets. Access JWT validation is required for every OAuth, status, activity, callback, and disconnect route.

The Durable Object transaction consumes state once, serializes refresh, and stores encrypted token records. Disconnect deletes the token record. Provider failures, invalid Access JWTs, missing configuration, and cross-environment bindings fail closed.

## Manual steps

1. Create separate Preview and Production Durable Object namespaces and bind each as `MAPMYWALK_COORDINATOR`.
2. Deploy the `MapMyWalkCoordinator` Durable Object class in the Worker/Pages Functions compatibility configuration.
3. Set the variables above separately in Preview and Production.
4. Add the two encrypted secrets separately in each environment.
5. Register a stable Preview callback before any real Preview OAuth; otherwise use mocked OAuth only.
6. Confirm the Production callback remains registered exactly as shown above.
7. Run `node --test tests/mapmywalk-oauth.test.mjs` and a Preview-only smoke test.

## Worker and Pages binding

Deploy `wrangler.toml` with `wrangler deploy --env preview` and `wrangler deploy --env production` only after approval. In the Pages project settings, add a Service Binding named `MAPMYWALK_COORDINATOR` targeting the matching Worker environment. Configure the same binding name in each Pages environment; never point Preview at the Production Worker.

The Durable Object implementation uses explicit `expiresAt` timestamps and validates them on every read. This avoids depending on optional expiration behavior in Durable Object storage. Expired state and refresh locks are deleted during access; expired token records are deleted before returning. Disconnect deletes the token record, and the serialized coordinator methods prevent a concurrent refresh from recreating it after deletion.

Required Access setup: create an Access application for each environment, set the exact Pages hostname as the application domain, require Jeff's identity, and configure the issuer URL, audience/tag, and owner email values in that environment. The callback must receive the `CF_Authorization` cookie so server-side JWT validation can run.

No database, cardio import, historical record, or production setting is changed by this slice.
