# Development workflow guardrails

Unless the user explicitly directs otherwise:

- Commit each accepted implementation slice before beginning the next slice.
- Push accepted checkpoints to the remote feature branch. Do not leave substantial
  accepted implementation work uncommitted at the end of a development session.
- Before staging, review the exact candidate list for sensitive data and portability.
  Stage approved paths explicitly; do not use indiscriminate staging when unrelated
  or private artifacts are present.
- Keep private fixtures, personal backups, credentials, certificates, private keys
  and personal verification evidence in Git-ignored locations.
- Produce repository-safe verification documentation by default. Preserve private
  originals separately and exclude personal or sensitive details from public reports.
- Use portable test configuration, configurable input/output paths and temporary
  directories. Explicitly gate tests that depend on private fixtures or local audits.
- Before each commit, inspect the staged contents and verify whitespace and
  sensitive-data exclusions. Report verification failures and outstanding checks
  accurately; do not describe skipped or unrun checks as passes.
- Feature-branch checkpoints do not authorize a PR, merge to main, production
  deployment or capability activation. Obtain separate explicit authorization.
