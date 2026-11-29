import React, { useId, useRef, useState } from 'react';
import { legacyClassificationCount, trainingExposureDistribution, type TrainingExposureCardModel } from '../../lib/coachDashboard/trainingExposureCardModel';
import type { ExposureCountDifference, ExposureComparisonBoundary } from '../../domain/training/trainingExposureComparisons';
import type { TrainingExposureWindowKind } from '../../domain/training/trainingExposureContext';
import { getMovementTaxonomyFamily } from '../../domain/training/movementTaxonomyContract';
import { CoachDashboardCard } from './shared/CoachDashboardCard';
import { CoachDetailsPanel, openCoachDetailsPanel } from './shared/CoachDetailsPanel';
import InformationButton from '../information/InformationButton';
import './TrainingExposureCard.css';

const periods: Array<[TrainingExposureWindowKind, string]> = [['week_to_date', 'Week to date'], ['previous_complete_week', 'Previous full week'], ['rolling_14_days', 'Rolling 14 days'], ['rolling_28_days', 'Rolling 28 days'], ['rolling_90_days', 'Rolling 90 days'], ['all_history', 'All history']];
const patterns = ['horizontal_push', 'horizontal_pull', 'vertical_push', 'vertical_pull', 'squat', 'hinge', 'lunge', 'carry', 'glute_extension', 'core', 'rotation', 'anti_rotation'] as const;
const families = ['push', 'pull', 'squat', 'hinge', 'lunge', 'carry'] as const;
const label = (value: string) => value === 'anti_rotation' ? 'Anti-rotation' : value.replaceAll('_', ' ').replace(/^./, c => c.toUpperCase());
const signed = (n: number) => n > 0 ? `+${n}` : n < 0 ? `−${Math.abs(n)}` : '0';

function Change({ count, hidden = false }: { count: ExposureCountDifference; hidden?: boolean }) {
  if (hidden) return null;
  return <span className="exposure-change">{count.difference === null ? 'Comparison unavailable' : `${signed(count.difference)} vs previous`}</span>;
}

export function TrainingExposureCard({ model, loading = false, error, onRetry }: { model: TrainingExposureCardModel | null; loading?: boolean; error?: string | null; onRetry?: () => void }) {
  const [period, setPeriod] = useState<TrainingExposureWindowKind>('rolling_14_days');
  const [view, setView] = useState<'patterns' | 'families'>('patterns');
  const id = useId().replaceAll(':', '');
  const infoId = `exposure-info-${id}`;
  const infoTrigger = useRef<HTMLDivElement>(null);
  const comparison = model?.comparisons.windows[period];
  const current = comparison?.current.observedCounts;
  const previous = comparison?.previous?.observedCounts;
  const allHistory = period === 'all_history';
  const zone = model?.comparisons.timeZone;
  const date = (at: number, exact = false) => new Intl.DateTimeFormat(undefined, { timeZone: zone, ...(exact ? { dateStyle: 'medium' as const, timeStyle: 'long' as const } : { month: 'short' as const, day: 'numeric' as const, year: 'numeric' as const }) }).format(at);
  const range = (b: ExposureComparisonBoundary, exact = false) => `${date(b.startAt, exact)} – ${date(b.endExclusive ? b.endAt - (exact ? 0 : 1) : b.endAt, exact)}`;
  const denominator = current?.qualifyingSets ?? 0;
  const groups = current ? trainingExposureDistribution(current) : [];
  const independent = patterns.filter(pattern => !getMovementTaxonomyFamily(pattern));
  const chartKeys: readonly string[] = view === 'patterns' ? patterns : [...families, ...independent];
  const chartCount = (key: string) => view === 'families' && families.includes(key as typeof families[number]) ? current?.familyRollups[key] ?? 0 : current?.specificPatterns[key] ?? 0;
  const chartChange = (key: string) => view === 'families' && families.includes(key as typeof families[number]) ? comparison?.counts.familyRollups[key] : comparison?.counts.specificPatterns[key];
  const max = Math.max(1, ...chartKeys.map(chartCount));
  const currentBroad = current?.accounting.broad_only ?? 0;
  const previousBroad = previous?.accounting.broad_only ?? 0;
  const previousAvailable = comparison?.previous?.coverage.state === 'available';
  const broadSets = (count: number) => `${count} broad-only ${count === 1 ? 'set' : 'sets'}`;
  const broadLimitation = currentBroad || previousBroad
    ? `${currentBroad ? `Current period contains ${broadSets(currentBroad)}` : ''}${currentBroad && previousBroad ? '; previous period contains ' : previousBroad ? 'Previous period contains ' : ''}${previousBroad ? broadSets(previousBroad) : ''}${previousBroad && !previousAvailable ? ' in recorded history' : ''}, limiting movement-pattern ${allHistory || comparison?.availability !== 'available' ? 'specificity' : 'comparisons'}.${!allHistory && !previousAvailable ? ' Previous-period coverage is unavailable or partial; comparisons are unavailable.' : ''}`
    : null;

  return <CoachDashboardCard testId="coach-dashboard-training-exposure" variant="primary">
    <div className="training-exposure" aria-busy={loading}>
      <div className="exposure-heading"><div><h2>Training Exposure</h2><div className="muted">Completed training · recorded set counts</div></div>
        <div className="exposure-info" ref={infoTrigger}><InformationButton label="Training Exposure information" onClick={() => { const trigger = infoTrigger.current?.querySelector('button'); if (trigger) openCoachDetailsPanel(infoId, trigger); }} /></div>
      </div>
      {!model ? <div role="status" className="exposure-state">{loading ? 'Loading Training Exposure…' : 'Training Exposure is unavailable.'}{error ? <p>{error}</p> : null}{!loading && onRetry ? <button className="btn" onClick={onRetry}>Retry</button> : null}</div> : null}
      {model && comparison && current ? <>
        <label className="exposure-period">Reporting period<select aria-label="Training Exposure period" value={period} onChange={event => setPeriod(event.target.value as TrainingExposureWindowKind)}>{periods.map(([value, text]) => <option key={value} value={value}>{text}</option>)}</select></label>
        <div className="exposure-dates" data-testid="exposure-dates"><div>Current: {range(comparison.current.boundary)}</div><div>{comparison.previous ? `Previous: ${range(comparison.previous.boundary)}` : 'No comparison for all history'}</div></div>
        {error ? <div role="status">Refresh unavailable. Showing the last loaded counts.</div> : null}
        {comparison.current.coverage.state !== 'available' ? <p className="exposure-notice">Recorded counts only; {comparison.current.coverage.state === 'partial_history' ? 'current-period history is partial' : 'current-period history coverage is unavailable'}. Comparisons are unavailable.</p> : comparison.availability === 'insufficient_history' ? <p className="exposure-notice">Previous-period history is partial or unavailable. No change is calculated.</p> : null}
        <div className="exposure-summary">
          {[
            { key: 'sessions', name: 'Strength sessions', value: current.qualifyingStrengthSessions, count: comparison.counts.qualifyingStrengthSessions },
            { key: 'sets', name: current.dropSets || current.failureSets || previous?.dropSets || previous?.failureSets ? 'Qualifying sets' : 'Working sets', value: current.qualifyingSets, count: comparison.counts.qualifyingSets },
            { key: 'controls', name: 'Control sets', value: current.controlSets, count: comparison.counts.controlSets },
          ].map(metric => <div key={metric.key} data-testid={`exposure-summary-${metric.key}`}><span className="exposure-metric-label">{metric.name}</span><strong className="exposure-metric-value">{metric.value}</strong><Change count={metric.count} hidden={allHistory} /></div>)}
        </div>
        {current.dropSets || current.failureSets ? <p className="exposure-note">{current.workingSets} working · {current.dropSets} drop · {current.failureSets} failure sets. All are included in qualifying sets.</p> : null}
        <div className="exposure-distribution">
          <div className="exposure-section-heading">Training distribution <span className="muted">{denominator} total</span></div>
          {denominator ? <div className="exposure-stack" role="img" aria-label={`Distribution of ${denominator} qualifying sets: ${groups.map(group => `${group.count} ${group.name.toLowerCase()}`).join(', ')}. Controls excluded.`}>{groups.map(group => <span key={group.key} className={`exposure-segment exposure-${group.key}`} style={{ width: `${group.count / denominator * 100}%` }} />)}</div> : <div className="exposure-empty">No qualifying strength sets recorded in this period.</div>}
          <div className="exposure-legend">{groups.map(group => <span key={group.key}><i className={`exposure-segment exposure-${group.key}`} />{group.name} <strong>{group.count}</strong></span>)}</div>
        </div>
        <div className="exposure-chart">
          <div className="exposure-chart-heading"><h3>Movement exposure</h3><div role="group" aria-label="Movement exposure view" className="exposure-view"><button type="button" aria-pressed={view === 'patterns'} onClick={() => setView('patterns')}>Patterns</button><button type="button" aria-pressed={view === 'families'} onClick={() => setView('families')}>Families</button></div></div>
          <div className="exposure-bar-head"><span>{view === 'patterns' ? 'Specific movement patterns' : 'Movement families'}</span><span>Sets</span>{!allHistory ? <span>Change</span> : <span />}</div>
          {chartKeys.map(key => <React.Fragment key={key}>
            {view === 'families' && key === independent[0] ? <div className="exposure-independent">Independent patterns</div> : null}
            <div className="exposure-bar-row" data-testid={`exposure-movement-${key}`}><div className="exposure-bar-label-track"><span>{label(key)}</span><div className="exposure-bar-track" aria-hidden="true"><div style={{ width: `${chartCount(key) / max * 100}%` }} /></div></div><strong>{chartCount(key)}</strong>{!allHistory ? <span aria-label={`${label(key)} change`}>{chartChange(key)?.difference == null ? '—' : signed(chartChange(key)!.difference!)}</span> : <span />}</div>
          </React.Fragment>)}
        </div>
        <div className="exposure-separate">
          {[
            ['Accessory sets', current.accessorySets, comparison.counts.accessorySets],
            ['Broad-only sets', current.accounting.broad_only, comparison.counts.accounting.broad_only],
          ].map(([name, value, count]) => <div key={String(name)}><span>{String(name)}</span><strong>{String(value)}</strong><Change count={count as ExposureCountDifference} hidden={allHistory} /></div>)}
        </div>
        <div className="exposure-completeness"><strong>{current.completeness.classified} / {denominator} valid classifications</strong><span>{denominator ? `${Math.round(current.completeness.reviewedPersisted / denominator * 100)}% reviewed taxonomy` : 'Reviewed taxonomy: no qualifying sets'} · {current.completeness.specificPattern} specific-pattern sets</span></div>
        {broadLimitation ? <p className="exposure-notice" data-testid="exposure-broad-limitation">{broadLimitation}</p> : null}
        <details className="exposure-details"><summary>Classification &amp; laterality details</summary>
          <table><caption>Recorded qualifying-set classification coverage</caption><thead><tr><th scope="col">Evidence</th><th scope="col">Current</th><th scope="col">Previous</th></tr></thead><tbody>{[
            ['Valid classification', current.completeness.classified, previous?.completeness.classified],
            ['Specific-pattern classification', current.completeness.specificPattern, previous?.completeness.specificPattern],
            ['Reviewed persisted taxonomy', current.completeness.reviewedPersisted, previous?.completeness.reviewedPersisted],
            ['Legacy metadata / fallback', legacyClassificationCount(current), previous ? legacyClassificationCount(previous) : undefined],
            ['Broad-only evidence', current.accounting.broad_only, previous?.accounting.broad_only],
            ['Accessories', current.accounting.accessory, previous?.accounting.accessory],
            ['Missing', current.accounting.missing, previous?.accounting.missing],
            ['Unmapped', current.accounting.unmapped, previous?.accounting.unmapped],
            ['Invalid', current.accounting.invalid, previous?.accounting.invalid],
            ['Unsupported', current.accounting.unsupported, previous?.accounting.unsupported],
            ['Conflicting', current.accounting.conflicting, previous?.accounting.conflicting],
            ['Unresolved identities', current.accounting.unresolved_identity, previous?.accounting.unresolved_identity],
          ].map(([name, value, old]) => <tr key={String(name)}><th scope="row">{String(name)}</th><td>{value} / {denominator}</td><td>{previous ? comparison.previous?.coverage.state === 'available' ? `${old} / ${previous.qualifyingSets}` : 'Unavailable' : 'No comparison'}</td></tr>)}</tbody></table>
          <p>Current history coverage: {label(comparison.current.coverage.state)}. Previous history coverage: {comparison.previous ? label(comparison.previous.coverage.state) : 'No comparison'}. Counts shown are recorded observations, including where period coverage is partial.</p>
          <p>Broad-only evidence identifies a movement family, not a specific pattern. Valid classification coverage is not the same as specific-pattern comparability. Reviewed persisted taxonomy is distinct from legacy metadata or name-derived fallback evidence.</p>
          <p>Control classification: {current.completeness.controlClassified} / {current.controlSets} current; {previous ? `${previous.completeness.controlClassified} / ${previous.controlSets} previous` : 'no comparison'}. Controls never enter qualifying-set distribution.</p>
          <h4>Performed-set laterality</h4><p>Side-specific qualifying sets: {current.performedSideSets} current{previous ? `; ${previous.performedSideSets} previous` : ''}. Side-specific control sets: {current.controlPerformedSideSets} current{previous ? `; ${previous.controlPerformedSideSets} previous` : ''}. Sets remain counted as performed sides; no bilateral-equivalent conversion.</p>
          <h4>Exercise-level laterality</h4><p>Catalog metadata describes the exercise, not which side was performed. It does not fill historical performed-set laterality. The catalog below is not restricted to this period.</p>
          {model.catalogLaterality.length ? <details><summary>Persisted catalog laterality</summary><ul>{model.catalogLaterality.map(exercise => <li key={exercise.id}>{exercise.name}: {exercise.laterality}</li>)}</ul></details> : <p>No validated persisted exercise-level laterality metadata is available.</p>}
        </details>
      </> : null}
      <CoachDetailsPanel id={infoId} title="Training Exposure information">
        <p>Qualifying sets use the canonical completed-session, exercise-identity and performed-intent rules. Warm-ups and nonqualifying conditioning are excluded; corrective and technique/control work stay separate.</p>
        <p>Strength sessions means qualifying strength sessions. Working sets excludes warm-ups; when drop or failure sets occur, the headline uses qualifying sets to include them accurately. Control sets means corrective/control sets. Training distribution counts qualifying sets only; Unclassified combines missing, unmapped, invalid, unsupported, conflicting classifications and unresolved identities, distinguished in details.</p>
        <p>Changes are absolute set counts. “—” means comparison unavailable; 0 means no change. Positive and negative changes are descriptive, not evaluations.</p>
        <p>Weeks start Monday. Rolling comparisons shift both boundaries by local calendar days, preserving the elapsed part of the final day. Its unused remainder is intentionally excluded. DST may change elapsed hours.</p>
        {comparison ? <><p>Timezone: {zone}</p><p>Current: {range(comparison.current.boundary, true)}. Start inclusive; end {comparison.current.boundary.endExclusive ? 'exclusive' : 'inclusive'}. Elapsed milliseconds: {comparison.current.boundary.elapsedMilliseconds}.</p>{comparison.previous ? <p>Previous: {range(comparison.previous.boundary, true)}. Start inclusive; end {comparison.previous.boundary.endExclusive ? 'exclusive' : 'inclusive'}. Elapsed milliseconds: {comparison.previous.boundary.elapsedMilliseconds}.</p> : <p>All history has no comparison.</p>}</> : null}
        <p>Bars show current recorded set counts, scaled to the largest visible count. Family roll-ups are alternate views, never additive exposure. Accessory and broad-only evidence are separate.</p>
        <p>Valid classification, reviewed provenance and specific-pattern coverage are different measures. Missing historical coverage is not measured zero. Recorded session history does not prove complete workout logging.</p>
      </CoachDetailsPanel>
    </div>
  </CoachDashboardCard>;
}
