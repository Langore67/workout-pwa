import { useEffect, useState } from "react";
import {
  emptyCanonicalGoalConfiguration,
  getCanonicalGoalConfiguration,
  resolveCanonicalCoachingContext,
  setCanonicalGoalConfiguration,
  type CanonicalGoalConfiguration,
  type GoalConfiguration,
  type GoalLifecycle,
} from "../../profile/coachingContext";

const lifecycleOptions: Array<{ value: GoalLifecycle; label: string }> = [
  { value: "unconfigured", label: "Unconfigured" },
  { value: "active", label: "Active" },
  { value: "achieved", label: "Achieved" },
  { value: "retired", label: "Retired" },
];

function statusLabel(value: GoalLifecycle) {
  return lifecycleOptions.find(option => option.value === value)?.label ?? value;
}

export function CanonicalCoachingContextCard() {
  const [configuration, setConfiguration] = useState<CanonicalGoalConfiguration>(emptyCanonicalGoalConfiguration());
  const [mesocycleLabel, setMesocycleLabel] = useState("No active mesocycle covers today");
  const [legacyNote, setLegacyNote] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");

  async function refresh() {
    const context = await resolveCanonicalCoachingContext();
    setConfiguration(context.configuration);
    setMesocycleLabel(context.activeMesocycleObjective.value
      ? `${context.activeMesocycleObjective.value} — ${context.activeMesocycleObjective.provenance?.name}`
      : "No active mesocycle covers today");
    const legacyCount = Object.keys(context.legacyEvidence.individualGoals).length;
    setLegacyNote(context.configurationSource === "missing" && (legacyCount || context.legacyEvidence.primaryObjective)
      ? "Existing legacy Profile values remain available to current consumers. They are not automatically activated here; review and save each dimension explicitly."
      : context.configurationSource === "invalid" ? "Saved canonical configuration could not be read. Legacy values were not applied." : "");
    setLoading(false);
  }

  useEffect(() => {
    let cancelled = false;
    void Promise.all([getCanonicalGoalConfiguration(), resolveCanonicalCoachingContext()]).then(([stored, context]) => {
      if (cancelled) return;
      setConfiguration(stored.configuration);
      setMesocycleLabel(context.activeMesocycleObjective.value
        ? `${context.activeMesocycleObjective.value} — ${context.activeMesocycleObjective.provenance?.name}`
        : "No active mesocycle covers today");
      const legacyCount = Object.keys(context.legacyEvidence.individualGoals).length;
      setLegacyNote(stored.source === "missing" && (legacyCount || context.legacyEvidence.primaryObjective)
        ? "Existing legacy Profile values remain available to current consumers. They are not automatically activated here; review and save each dimension explicitly."
        : stored.source === "invalid" ? "Saved canonical configuration could not be read. Legacy values were not applied." : "");
    }).finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, []);

  function setGoal<T extends string | number>(key: "primaryObjective" | "bodyCompositionStrategy", field: keyof GoalConfiguration<T>, value: T | GoalLifecycle | undefined) {
    setConfiguration(current => ({ ...current, [key]: { ...current[key], [field]: value } }));
  }

  function setIndividualGoal(key: keyof CanonicalGoalConfiguration["individualGoals"], field: "lifecycle" | "value", value: string) {
    setConfiguration(current => {
      const previous = current.individualGoals[key];
      const parsed = value === "" ? undefined : Number(value);
      return { ...current, individualGoals: { ...current.individualGoals, [key]: {
        ...previous,
        [field]: field === "value" ? (parsed !== undefined && Number.isFinite(parsed) ? parsed : undefined) : value,
      } } };
    });
  }

  async function save() {
    setSaving(true); setMessage("");
    try {
      const saved = await setCanonicalGoalConfiguration(configuration);
      setConfiguration(saved);
      setMessage("Canonical coaching context saved.");
      await refresh();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not save coaching context.");
    } finally { setSaving(false); }
  }

  const textGoal = (label: string, key: "primaryObjective" | "bodyCompositionStrategy") => {
    const goal = configuration[key];
    return <label style={{ display: "grid", gap: 5 }}>
      <span>{label}</span>
      <input aria-label={label} className="input" value={goal.value ?? ""} onChange={event => setGoal(key, "value", event.target.value)} placeholder="Enter independently" />
      <select aria-label={`${label} lifecycle`} className="input" value={goal.lifecycle} onChange={event => setGoal(key, "lifecycle", event.target.value as GoalLifecycle)}>
        {lifecycleOptions.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
      </select>
    </label>;
  };

  const individualGoal = (label: string, key: keyof CanonicalGoalConfiguration["individualGoals"], unit: string) => {
    const goal = configuration.individualGoals[key];
    return <div key={key} style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr) minmax(95px,.65fr)", gap: 8, alignItems: "end", marginTop: 10 }}>
      <label style={{ display: "grid", gap: 5 }}><span>{label} {unit && `(${unit})`}</span><input aria-label={label} className="input" inputMode="decimal" value={goal.value ?? ""} onChange={event => setIndividualGoal(key, "value", event.target.value)} /></label>
      <label style={{ display: "grid", gap: 5 }}><span>Lifecycle</span><select aria-label={`${label} lifecycle`} className="input" value={goal.lifecycle} onChange={event => setIndividualGoal(key, "lifecycle", event.target.value)}>{lifecycleOptions.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}</select></label>
    </div>;
  };

  if (loading) return <div className="card" aria-label="Canonical coaching context">Loading canonical coaching context…</div>;
  return <div className="card" style={{ padding: 14, marginBottom: 12 }} aria-label="Canonical coaching context">
    <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 10, letterSpacing: .4 }}>CANONICAL COACHING CONTEXT</div>
    <p className="muted" style={{ marginTop: 0 }}>These dimensions are stored independently. Saving a lifecycle does not infer or change another goal.</p>
    <div style={{ display: "grid", gap: 12 }}>
      {textGoal("Primary training objective", "primaryObjective")}
      <div><strong>Active mesocycle objective</strong><div>{mesocycleLabel}</div><small className="muted">Resolved from an active mesocycle covering today; not editable here.</small></div>
      {textGoal("Body-composition strategy", "bodyCompositionStrategy")}
    </div>
    <div style={{ marginTop: 14 }}><strong>Individual body goals</strong>
      {individualGoal("Target weight", "targetWeightLb", "lb")}
      {individualGoal("Target body fat", "targetBodyFatPct", "%")}
      {individualGoal("Target waist", "targetWaistIn", "in")}
      {individualGoal("Target visceral fat", "targetVisceralFatEstimate", "")}
    </div>
    {legacyNote && <p className="muted" role="note">{legacyNote}</p>}
    <button className="btn primary" style={{ marginTop: 14 }} disabled={saving} onClick={() => void save()}>{saving ? "Saving…" : "Save canonical context"}</button>
    {message && <div role="status" style={{ marginTop: 8 }}>{message}</div>}
    <div className="muted" style={{ marginTop: 8, fontSize: 12 }}>Lifecycle: {statusLabel(configuration.primaryObjective.lifecycle)} primary objective; {statusLabel(configuration.bodyCompositionStrategy.lifecycle)} body-composition strategy.</div>
  </div>;
}
