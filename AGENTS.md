# Risk-based development governance

Unless the user explicitly directs otherwise, apply the pathway and safeguards
below. These govern development activities, not application runtime behavior.

## Classification

- Identify the governance pathway for every development slice. A user-assigned
  pathway takes precedence, while material risks must still be identified.
- If unspecified, recommend a pathway based on the consequences of failure, not
  file count, code size or estimated effort.
- If implementation reveals materially higher risk, stop before expanding scope
  and request reclassification. Do not silently add High Risk requirements to a
  Lightweight or Standard slice; identify the specific risk that justifies them.

## Lightweight

Presentation, help text, labels, styling and minor usability changes without
changes to persistence, analytical semantics or data contracts.

- State a brief objective and acceptance criteria.
- Run focused tests appropriate to the change and verify the build when applicable.
  Do not run broad regressions unless a specific dependency warrants them.
- Cloudflare Preview and physical acceptance are optional.
- Provide a concise completion summary. No separate implementation report,
  acceptance ledger or closure report is required.
- Follow the normal PR, CI and production deployment workflow below.

## Standard

New functionality, charts, dashboards, navigation and workflow enhancements that
do not materially alter data integrity or analytical semantics.

- Define scope and acceptance criteria.
- Run focused automated tests, affected-area regressions and build verification.
- Use Cloudflare Preview acceptance when appropriate.
- Provide a concise implementation summary and update the roadmap where applicable.
  No separate acceptance ledger or closure report is mandatory.
- Follow the normal PR, CI and production deployment workflow, including a focused
  production smoke test.

## High Risk

Schema, migrations, persistence, import contracts, historical corrections, exercise
identity, analytical calculations, PR eligibility, security and other changes with
material data-integrity consequences.

- Define explicit architecture, scope and acceptance criteria.
- Run focused and broader risk-based regressions; reconcile historical evidence
  where applicable. Verify atomicity, rollback and compatibility where applicable.
- Require Cloudflare Preview and physical acceptance for affected user-facing
  workflows, unless the user explicitly accepts an alternative.
- Document verification evidence and an acceptance ledger. Produce closure
  documentation proportionate to the change.
- Obtain explicit production authorization and perform risk-based production smoke
  testing through the PR/deployment workflow below.

## Environment strategy

- Use the local laptop for development, automated regressions and build verification.
- Prefer Cloudflare Preview for physical iPhone and PWA acceptance, using stable
  feature-branch preview URLs. Verify environment flags and production data isolation;
  use synthetic acceptance data by default and consider preview access restrictions.
  Never publish private workout data in deployed assets.
- Use Cloudflare Production for normal daily use and post-deployment smoke tests.
- Do not establish laptop-hosted HTTPS servers, custom certificates or firewall
  modifications for routine physical acceptance when Cloudflare Preview suffices.

## Lean PR and deployment workflow

## Capability-based delivery

- A functional capability may span multiple roadmap slices. Slices are
  implementation checkpoints and do not require separate PRs, release reviews,
  or production deployments unless the user or material risk requires them.
- Commit and push at logical, recoverable boundaries while continuing the
  authorized capability. Do not stop for approval at each internal checkpoint.
- Run focused regressions throughout development. Perform integrated automated
  acceptance once the capability is complete, and reuse accepted verification for
  behavior that did not change.
- Reserve physical-device acceptance for behavior that browser automation cannot
  adequately establish; prefer isolated Cloudflare Preview contexts.
- Avoid duplicate reports, repeated tests, and redundant approval gates. Keep the
  final review and explicit merge/production authorization intact.
- For High Risk work, preserve historical data and privacy, validate migrations,
  transaction rollback and backup compatibility, and document the minimum safe
  rollback build where schemas or persisted contracts change.

After implementation acceptance, within the user's authorized scope:

1. Review the exact intended files for privacy, portability and whitespace.
2. Explicitly stage approved paths, commit and push the feature branch.
3. Create the PR if one does not already exist; review its contents.
4. Verify required CI checks.
5. Merge following user authorization. Never bypass branch protection or push
   directly to main. A merge may automatically trigger production deployment;
   ensure that deployment is within the authorization before merging.
6. Confirm Cloudflare production deployment and perform pathway-appropriate smoke
   testing. A successful build or preview alone does not prove production is current.
7. Synchronize local main and verify a clean working tree.

- Do not repeat passed tests unless relevant code or conditions changed. Reuse
  existing verification evidence; do not generate redundant reports or acceptance
  artifacts. Do not initiate unrelated cleanup, refactoring or investigation.
- Bound deployment monitoring to five minutes unless another bound is agreed.
  If already stalled, report promptly with the commit, deployment reference and
  recommended recovery action. Do not repeatedly attempt authentication, browser
  automation or infrastructure recovery.
- Never alter production configuration, capability activation or production data
  without explicit authorization. A feature checkpoint alone does not authorize
  merge, production deployment or capability activation.

## Standing safeguards for every pathway

- Preserve data integrity, existing work and historical evidence. Keep Git
  checkpoints recoverable; do not discard unrelated or private work.
- Commit each accepted slice before beginning the next, and push accepted feature
  checkpoints. Do not leave substantial accepted work uncommitted at session end.
- Review the exact candidate inventory before staging and staged contents before
  committing, including sensitive-data exclusions and whitespace. Never use
  indiscriminate staging when unrelated or private artifacts are present.
- Keep private fixtures, backups, credentials, certificates, private keys, personal
  workout data and personal verification evidence in Git-ignored locations.
- When documentation or evidence is produced, make it repository-safe by default.
  Preserve private originals separately and unchanged; exclude sensitive details.
  This safeguard does not require additional reports under leaner pathways.
- Use portable paths, configurable test inputs/outputs and temporary directories.
  Explicitly gate tests that depend on private fixtures or local audits.
- Report results and verification limits accurately. Skipped, interrupted, failed
  or unrun checks must not be described as passes.

## Backlog governance

- Read `docs/BACKLOG.md` when beginning an initiative and reference applicable IDs
  in PR descriptions.
- Before closing a development slice, capture newly identified defects, enhancement
  requests, and deferred work in the backlog.
- Never silently delete or recycle backlog entries. Do not mark work Released solely
  because a PR merged; record deployment and acceptance evidence separately.
- Do not independently reprioritize owner-approved work.
- Record unexecuted tests as unexecuted, never passed.
