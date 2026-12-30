# IF-B042 Slice 1A â€” Canonical goal configuration

## Scope and architecture

Slice 1A establishes configuration and deterministic resolution only. The
canonical record is `profile.coachingContext.v1` in the existing Dexie
`app_meta` table. It has an explicit version and stores primary training
objective, body-composition strategy, and four individual body goals separately.
Each goal has a lifecycle and optional retained value. No database schema change
or migration is required. Full database backups already include `app_meta`, so
the record is preserved by existing backup and restore contracts.

The resolver returns the canonical source state (`canonical`, `missing`, or
`invalid`), legacy values as separately attributed evidence, active mesocycle
objective with plan identity/date provenance, and missing-evidence messages.
It does not infer a body-composition strategy from either training objective.
Only an `active` mesocycle whose status and date range include the resolution
date supplies the mesocycle objective. Draft, completed, retired, upcoming, or
absent plans do not become active context. If overlapping active plans are
present, resolution fails closed and reports the candidate plan identities.

## Lifecycle and precedence

- **Unconfigured:** no current canonical target is asserted. During Slice 1A,
  untouched legacy body-goal values remain visible to existing analytical
  consumers through the compatibility adapter; they are reported separately as
  legacy evidence and are not promoted to an active canonical goal.
- **Active:** requires a value and is the canonical current value.
- **Achieved:** retains its value as historical context and is no longer an
  active target; a value is required to preserve the achieved goal.
- **Retired:** retains its value as historical context and is no longer an
  active target. The legacy compatibility adapter suppresses a retired value;
  a value is required to retire a configured goal, and Profile hydration does
  not restore a Profile default or conflicting legacy value over it.

A present valid canonical record takes precedence for configured dimensions.
Achieved and retired values cannot fall back to `profile.goals.v1` or
`workout_pwa_profile_v1`. A malformed present canonical record fails closed and
does not activate legacy values. A missing canonical record leaves existing
configuration untouched and reports the legacy evidence without automatically
activating, achieving, or retiring it. Lifecycle changes occur only through an
explicit Profile save. Legacy goal rows are not deleted or rewritten by a
canonical read.

## Compatibility and Slice 1B boundary

Existing backups without the new key remain valid. Restoring one yields a
missing/unconfigured canonical context; there is no automatic goal lifecycle
migration. New backups preserve the versioned row through the existing
`app_meta` backup path. Primary objective and body strategy are independently
editable in Profile. The current active mesocycle objective is read-only and
resolved from existing mesocycle records.

During restore, valid current `achieved` and `retired` lifecycle markers are
carried forward over older or conflicting backup goal values. Only those
terminal markers are merged; other configuration and database content continue
to follow the selected backup. A legacy-only restore into a database with no
canonical terminal markers remains compatible and does not automatically
configure the canonical context.

Existing Goal Engine, Strength Signal, Coach Intelligence, Phase Quality, Lean
Preservation, Body Composition, Coach Export, and Dashboard calculations are
not redesigned in this slice. Existing consumers continue using their existing
paths, except the legacy body-goal adapter suppresses explicitly achieved or
retired goals to enforce the lifecycle safeguard. Slice 1B must migrate and
validate all analytical consumers to the canonical context, assess resulting
consumer parity, and verify that no analytical formulas or historical evidence
change unintentionally. This document does not claim those consumers are
already canonical.

## Verification record

Independent QA executed 204/204 tests with no failures or skips across Chromium
and iPhone WebKit. The command covered
`tests/canonical-coaching-context.spec.ts`, `tests/profile-goals.spec.ts`,
`tests/strength-goal-progress.spec.ts`, `tests/profile-strength-goals.spec.ts`,
`tests/phase-quality-model.spec.ts`, `tests/strength-signal-intent.spec.ts`,
and `tests/coach-export-consolidation.spec.ts`. Cases used synthetic values and
included legacy conflicts, terminal lifecycle persistence, Profile reload,
independent dimensions, active/draft/absent mesocycles, and synthetic backup
restore including a pre-retirement backup restored over a terminal marker.
After adding the explicit overlapping-active-mesocycle case, the
canonical-context suite was rerun independently and passed 16/16 tests
(8 Chromium and 8 iPhone WebKit).

`npm run build` passed and generated the service worker/precache manifest. The
build retains existing large-bundle and Browserslist freshness warnings. A
full-repository `npx tsc --noEmit` check remains subject to the existing broad
diagnostic baseline and is not reported as passing. Physical iPhone Preview
acceptance and production acceptance are pending; no production configuration
or data was used or changed.
