# IF-B043 Slice 2B - Session Evidence Diagnostics

**Status:** Implemented and locally verified with synthetic data. Preview, owner, and actual-workout acceptance remain pending. IF-B043 remains partial.

## User-facing workflow

On a completed workout, open its normal Session Detail page and expand **Session Evidence Diagnostics**. The section is collapsed initially. Choose **Generate Evidence Report** to run the existing `reconcileTrainingEvidenceForSession` service for that session only. The summary labels each population: persisted sets, warmups, working sets, Training Exposure qualifying sets, structured working rows, other structured rows, legacy/unspecified-intent rows, rows excluded from at least one consumer, and unresolved/ambiguous context. These counts intentionally describe different populations and are not forced to match.

Choose **Copy Evidence Reconciliation** to copy the detailed JSON. No diagnostic runs on page load; no evidence is transmitted or written to app logs. The component only reads the selected session's sets, session items, relevant tracks/exercises, and linked occurrence/revision context. It does not alter session data. Results are cleared when the selected session changes, and stale asynchronous results are discarded.

Detailed output reuses the Slice 2A contract, retaining canonical names and IDs, set identity, laterality, recorded measurements, training intent/provenance, eligibility versus contribution distinctions, reasons, unresolved context, and conservative timestamp provenance. Unknown stored timestamps remain unknown; session-inherited values are not described as set execution time. No history, timestamp, or intent is inferred or repaired.

## Production boundary and privacy

The feature is available only through normal Session Detail. It does not expose general developer diagnostics, maintenance operations, arbitrary database access, or a new API. `/dev` remains guarded by `import.meta.env.DEV` and redirects in the built production application. Report generation and copying are local, explicit actions. Clipboard failure reports an error without changing the session.

## Timestamp contract limitation

Slice 2A found that persisted set timestamps do not record whether they came from a user's observed action, source-provided import data, or import sequencing. Reliable forward-looking provenance therefore requires a reviewed import/persistence contract change. This slice does not change that contract, stored timestamps, schema, or historical records.

## Verification

- Focused synthetic Playwright spec: **6/6 passed** across desktop Chromium, iPhone emulation, and actual iPhone WebKit (2 scenarios per project). It covers a 24-working-set fixture (19 structured working rows, five legacy working sets, and two separately accounted warmups), invalid structured warmup context, left/right evidence, readable identities, copied report scope, and changing sessions.
- Database invariance: the spec snapshots every IndexedDB table before report generation and compares it after report generation and copy; serialized contents were identical in each browser scenario.
- Independent QA: **2/2 Chromium and 2/2 actual iPhone WebKit passed**. QA independently reviewed selected-session scope, stale-result invalidation, copied JSON, names/laterality, timestamp handling, and all-table database equality.
- Built production output: **1/1 Chromium check passed** against the local production preview; `/dev` redirected to `/` and did not show developer diagnostics.
- `npm run build` passed. Existing Vite warnings remain for mixed static/dynamic imports and the main bundle size; no PWA routing or cache configuration was changed.
- No private workout evidence or production database was accessed. No database writes were made by the feature or acceptance tests beyond synthetic isolated browser fixtures.

## Remaining acceptance

Synthetic Preview review should use a synthetic completed session and verify the collapsed section, Generate, summary populations, explicit copy, and session-change reset on desktop and iPhone. `/dev` is intentionally unavailable in deployed Preview and Production; Preview review must use Session Detail. Owner/Mic acceptance and reconciliation of actual selected workout evidence are still outstanding. Slice 2A's analytical differences and two pre-existing formatter assertion failures remain documented separately. No claim is made that the owner-reported December 30 discrepancy has been diagnosed.
