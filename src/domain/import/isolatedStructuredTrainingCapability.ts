/** The existing V2 capability, shared by recording, import and handoff. This is
 * not a new toggle. Absent Vite build metadata (e.g. pure Node tests) fails closed. */
export const V2_ISOLATED_IMPORT_ENABLED = import.meta.env?.DEV === true && import.meta.env?.VITE_E2E === '1';
