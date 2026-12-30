// src/dbBackup.ts
// Dexie IndexedDB Backup/Restore (JSON) for IronForge / WorkOut App
// Hardened version:
// - exports all tables
// - includes backup metadata
// - validates payload before destructive restore
// - restores in explicit order
// - uses bulkPut for safer idempotent restore

import { db, type AppMeta } from "./db";
import { addAppLog } from "./appLog";
import { assertTrainingIntentRecords } from './domain/sets/persistedTrainingIntent';
import {
  COACHING_CONTEXT_META_KEY,
  emptyCanonicalGoalConfiguration,
  normalizeCanonicalGoalConfiguration,
} from "./profile/coachingContext";

type BackupMeta = {
  app: string;
  backupVersion: number;
  exportedAt: string;
  dbName: string;
  tableNames: string[];
};

type BackupPayload = {
  meta: BackupMeta;
  tables: Record<string, any[]>;
};

const BACKUP_APP_NAME = "WorkOut App";
const BACKUP_VERSION = 3;

// Keep this aligned with your real Dexie DB name from db.ts
const DB_NAME = "workout_mvp_db";

// Explicit restore order: parent-ish tables first, dependent tables later
const PREFERRED_RESTORE_ORDER = [
  "folders",
  "exercises",
  "exerciseVariants",
  "tracks",
  "templates",
  "mesocycles",
  "mesocycleRevisions",
  "mesocycleWorkoutDefinitions",
  "templateItems",
  "sessions",
  "mesocycleOccurrences",
  "sessionItems",
  "sets",
  "walks",
  "trackPrs",
  "fitnessTestResults",
] as const;

export function buildFullBackupFilename(d = new Date()) {
  const pad = (n: number) => String(n).padStart(2, "0");
  return (
    d.getFullYear() +
    "-" +
    pad(d.getMonth() + 1) +
    "-" +
    pad(d.getDate()) +
    "_" +
    pad(d.getHours()) +
    pad(d.getMinutes()) +
    pad(d.getSeconds()) +
    "_workoutapp.json"
  );
}

function downloadText(filename: string, text: string) {
  const blob = new Blob([text], { type: "application/json;charset=utf-8" });
  const url = URL.createObjectURL(blob);

  try {
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
  } finally {
    URL.revokeObjectURL(url);
  }
}

function getAllLiveTableNames(): string[] {
  return db.tables.map((t) => t.name);
}

function validateBackupPayload(payload: any): asserts payload is BackupPayload {
  if (!payload || typeof payload !== "object") {
    throw new Error("Backup file is not a valid object.");
  }

  if (!payload.meta || typeof payload.meta !== "object") {
    throw new Error("Backup JSON missing meta.");
  }

  if (payload.meta.app !== BACKUP_APP_NAME) {
    throw new Error(
      `Backup app mismatch. Expected "${BACKUP_APP_NAME}", got "${payload.meta.app ?? "unknown"}".`
    );
  }

  if (!payload.tables || typeof payload.tables !== "object") {
    throw new Error("Backup JSON missing tables.");
  }

  const coreTables = ["exercises", "tracks", "sessions", "sets"];
  const hasAnyCoreTable = coreTables.some((name) => Array.isArray(payload.tables[name]));

  if (!hasAnyCoreTable) {
    throw new Error("Backup JSON does not contain expected core tables.");
  }
  const planningTables = ["mesocycles", "mesocycleRevisions", "mesocycleWorkoutDefinitions", "mesocycleOccurrences"];
  const hasPlanningData = planningTables.some(name => Object.prototype.hasOwnProperty.call(payload.tables, name));
  if (hasPlanningData && planningTables.some(name => !Array.isArray(payload.tables[name]))) throw new Error("Backup contains an incomplete mesocycle table set.");
  if (hasPlanningData) {
    const plans = payload.tables.mesocycles as any[], revisions = payload.tables.mesocycleRevisions as any[];
    const definitions = payload.tables.mesocycleWorkoutDefinitions as any[], occurrences = payload.tables.mesocycleOccurrences as any[];
    const planIds = new Set(plans.map(row => row.id)), revisionIds = new Set(revisions.map(row => row.id)), definitionIds = new Set(definitions.map(row => row.id)), occurrenceIds = new Set(occurrences.map(row => row.id));
    if (planIds.size !== plans.length || revisionIds.size !== revisions.length || definitionIds.size !== definitions.length || occurrenceIds.size !== occurrences.length) throw new Error("Backup contains duplicate mesocycle identities.");
    if (plans.some(row => !revisionIds.has(row.currentRevisionId)) || revisions.some(row => !planIds.has(row.mesocycleId)) || definitions.some(row => !revisionIds.has(row.revisionId)) || occurrences.some(row => !planIds.has(row.mesocycleId) || !revisionIds.has(row.revisionId) || !definitionIds.has(row.workoutDefinitionId))) throw new Error("Backup contains broken mesocycle relationships.");
    const occurrenceById = new Map(occurrences.map(row => [row.id, row]));
    if ((payload.tables.sessions ?? []).some((row: any) => row.plannedOccurrenceId && (!occurrenceById.has(row.plannedOccurrenceId) || occurrenceById.get(row.plannedOccurrenceId)?.sessionId !== row.id))) throw new Error("Backup contains a session without its matching planned occurrence link.");
  }
  // Validate before clearing any table. Old backups without these optional fields
  // remain untouched; malformed new metadata is rejected, never repaired.
  assertTrainingIntentRecords({
    exercises: payload.tables.exercises ?? [], tracks: payload.tables.tracks ?? [],
    sessions: payload.tables.sessions ?? [], sessionItems: payload.tables.sessionItems ?? [], sets: payload.tables.sets ?? [],
  });
}

function buildRestoreOrder(payloadTableNames: string[]): string[] {
  const liveTableNames = getAllLiveTableNames();

  const preferred = PREFERRED_RESTORE_ORDER.filter(
    (name) => liveTableNames.includes(name) && payloadTableNames.includes(name)
  );

  const remaining = liveTableNames.filter(
    (name) => !preferred.includes(name as any) && payloadTableNames.includes(name)
  );

  return [...preferred, ...remaining];
}

export async function backupDbToDownload() {
  const tables: Record<string, any[]> = {};
  await db.transaction("r", db.tables, async () => {
    for (const t of db.tables) tables[t.name] = await (t as any).toArray();
  });

  const payload: BackupPayload = {
    meta: {
      app: BACKUP_APP_NAME,
      backupVersion: BACKUP_VERSION,
      exportedAt: new Date().toISOString(),
      dbName: DB_NAME,
      tableNames: Object.keys(tables),
    },
    tables,
  };

  const filename = buildFullBackupFilename();
  downloadText(filename, JSON.stringify(payload, null, 2));
  await addAppLog({
      type: "export",
      level: "info",
      message: "Created DB backup",
      detailsJson: JSON.stringify({
        filename,
        tableCount: Object.keys(tables).length,
      }),
  });
  
  return filename;
}

export async function restoreDbFromJsonText(jsonText: string) {
  let payload: BackupPayload;

  try {
    payload = JSON.parse(jsonText);
  } catch {
    throw new Error("Invalid JSON file.");
  }

  validateBackupPayload(payload);

  // A restore of an older backup must not erase a lifecycle tombstone created
  // after that backup. Preserve only achieved/retired goal markers from the
  // currently installed canonical record; all other data follows the backup.
  const currentContextRow = await db.app_meta.get(COACHING_CONTEXT_META_KEY);
  let currentContext: ReturnType<typeof normalizeCanonicalGoalConfiguration>;
  try { currentContext = currentContextRow?.valueJson ? normalizeCanonicalGoalConfiguration(JSON.parse(currentContextRow.valueJson)) : undefined; }
  catch { currentContext = undefined; }
  if (currentContext) {
    const tableRows = Array.isArray(payload.tables.app_meta) ? payload.tables.app_meta as AppMeta[] : [];
    let restoredContext: ReturnType<typeof normalizeCanonicalGoalConfiguration>;
    const restoredRow = tableRows.find(row => row.key === COACHING_CONTEXT_META_KEY);
    try { restoredContext = restoredRow?.valueJson ? normalizeCanonicalGoalConfiguration(JSON.parse(restoredRow.valueJson)) : undefined; }
    catch { restoredContext = undefined; }
    const merged = restoredContext ?? emptyCanonicalGoalConfiguration();
    const preserveTerminal = (current: { lifecycle: string; value?: string | number }, restored: { lifecycle: string; value?: string | number }) => {
      if (current.lifecycle !== "retired" && current.lifecycle !== "achieved") return restored;
      return { lifecycle: current.lifecycle, ...(current.value === undefined ? {} : { value: current.value }) };
    };
    const hasCurrentTerminalLifecycle = [currentContext.primaryObjective, currentContext.bodyCompositionStrategy, ...Object.values(currentContext.individualGoals)].some(goal => goal.lifecycle === "retired" || goal.lifecycle === "achieved");
    if (hasCurrentTerminalLifecycle) {
      const configuration = {
        ...merged,
        primaryObjective: preserveTerminal(currentContext.primaryObjective, merged.primaryObjective),
        bodyCompositionStrategy: preserveTerminal(currentContext.bodyCompositionStrategy, merged.bodyCompositionStrategy),
        individualGoals: {
          targetWeightLb: preserveTerminal(currentContext.individualGoals.targetWeightLb, merged.individualGoals.targetWeightLb),
          targetBodyFatPct: preserveTerminal(currentContext.individualGoals.targetBodyFatPct, merged.individualGoals.targetBodyFatPct),
          targetWaistIn: preserveTerminal(currentContext.individualGoals.targetWaistIn, merged.individualGoals.targetWaistIn),
          targetVisceralFatEstimate: preserveTerminal(currentContext.individualGoals.targetVisceralFatEstimate, merged.individualGoals.targetVisceralFatEstimate),
        },
        updatedAt: Date.now(),
      };
      const preserved = { key: COACHING_CONTEXT_META_KEY, valueJson: JSON.stringify(configuration), updatedAt: configuration.updatedAt };
      const index = tableRows.findIndex(row => row.key === COACHING_CONTEXT_META_KEY);
      if (index >= 0) tableRows[index] = preserved;
      else tableRows.push(preserved);
      payload.tables.app_meta = tableRows;
    }
  }

  const payloadTableNames = Object.keys(payload.tables);
  const restoreOrder = buildRestoreOrder(payloadTableNames);

   await db.transaction("rw", db.tables, async () => {
     // Clear only live tables in the current DB
     for (const t of db.tables) {
       await (t as any).clear();
     }
 
     // Restore in explicit order first
     for (const tableName of restoreOrder) {
       const table = db.table(tableName);
       const rows = payload.tables[tableName];
 
       if (Array.isArray(rows) && rows.length) {
         await (table as any).bulkPut(rows);
       }
     }
   });
 
   await addAppLog({
     type: "restore",
     level: "info",
     message: "Restored DB from backup JSON",
     detailsJson: JSON.stringify({
       tableCount: restoreOrder.length,
       backupVersion: payload.meta?.backupVersion ?? null,
       exportedAt: payload.meta?.exportedAt ?? null,
     }),
   });
 
   return true;
}
