/** Single capability shared by recording, import, completion and handoff.
 * Keep the established export name for existing callers. Production opt-in is
 * build-time only; absent Vite metadata and missing settings fail closed.
 * A production setting cannot enable ordinary development or E2E seeding. */
export const V2_ISOLATED_IMPORT_ENABLED = import.meta.env?.DEV === true
  ? import.meta.env?.VITE_E2E === '1'
  : import.meta.env?.PROD === true && import.meta.env?.VITE_STRUCTURED_TRAINING_ENABLED === '1';
