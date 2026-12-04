import React, { useMemo } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, type Session } from '../db';
import type { PRHit } from '../prs';
import { formatNum } from '../utils';
import { getCompletionResult, prMetricLabels, presentationReason } from '../domain/coaching/completionPresentation';
import type { PRType } from '../prs';

export default function SessionCompletePage() {
  const { sessionId } = useParams();
  const nav = useNavigate();

  const session = useLiveQuery(() => sessionId ? db.sessions.get(sessionId) : Promise.resolve(undefined), [sessionId]);
  const sets = useLiveQuery(() => sessionId ? db.sets.where('sessionId').equals(sessionId).toArray() : Promise.resolve([]), [sessionId]);

  const prs: PRHit[] = useMemo(() => {
    try {
      if (!session?.prsJson) return [];
      const parsed = JSON.parse(session.prsJson);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }, [session?.prsJson]);

  if (!sessionId) return <div className="card"><p className="muted">Missing session id.</p></div>;
  if (!session) return <div className="card"><p className="muted">Loading…</p></div>;

  const completedAt = (session as unknown as Session).endedAt;
  if (!completedAt) return <div className="card"><p className="muted">This session has not completed.</p><button className="btn" onClick={() => nav(`/gym/${sessionId}`)}>Return to session</button></div>;
  const evaluation = getCompletionResult(sessionId, completedAt);
  const structuredTracks = [...new Set(evaluation?.candidates.filter(c => c.structured).map(c => c.trackId))];
  const durationMin = session.endedAt ? Math.max(1, Math.round((session.endedAt - session.startedAt) / 60000)) : undefined;
  const workingCount = (sets ?? []).filter(s => s.setType === 'working').length;
  const warmupCount = (sets ?? []).filter(s => s.setType === 'warmup').length;

  return (
    <div className="grid" data-testid="session-complete-page">
      <div className="card">
        <h2 data-testid="session-complete-ready">Session complete</h2>
        <p className="muted">Quiet summary. No mid-session noise.</p>
        <hr />

        <div className="kv"><span>Template</span><span><b>{session.templateName ?? 'Ad-hoc'}</b></span></div>
        <div className="kv"><span>Started</span><span>{new Date(session.startedAt).toLocaleString()}</span></div>
        {session.endedAt && <div className="kv"><span>Duration</span><span>{durationMin} min</span></div>}
        <div className="kv"><span>Sets</span><span>{warmupCount} warm-up • {workingCount} working</span></div>

        <hr />
      {evaluation && structuredTracks.length > 0 && <details style={{ marginTop: 12 }} data-testid="completion-checks">
        <summary style={{ minHeight: 44, cursor: 'pointer' }}>PR check details</summary>
        {structuredTracks.map(trackId => {
          const candidates = evaluation.candidates.filter(c => c.trackId === trackId);
          const ids = new Set(candidates.map(c => c.setId));
          const checks = evaluation.comparisons.filter(c => ids.has(c.setId));
          const award = prs.find(p => p.trackId === trackId);
          const excluded = [...new Set(candidates.filter(c => !c.eligible).flatMap(c => c.reasons))];
          const limitations = [...new Set(checks.filter(c => !c.compatible).flatMap(c => c.reasons))];
          return <div key={trackId} style={{ marginTop: 12, overflowWrap: 'anywhere' }}>
            <CompletionTrackName trackId={trackId} />
            {(['weight', 'volume', 'e1rm'] as PRType[]).map(metric => {
              const metricChecks = checks.filter(c => c.metric === metric);
              if (!metricChecks.length) return null;
              const outcome = evaluation.metricOutcomes?.find(row => row.trackId === trackId && row.metric === metric)?.status;
              return <div key={metric}>{prMetricLabels[metric]}: {award?.hits.includes(metric) ? 'Award committed' : outcome === 'evaluated' ? 'Checked; no improvement' : outcome === 'unscored' ? 'Not scored' : 'Check unavailable'}</div>;
            })}
            {limitations.map(reason => <p className="muted" key={reason}>{presentationReason(reason)}</p>)}
            {excluded.map(reason => <p className="muted" key={reason}>{presentationReason(reason)}</p>)}
            {checks.some(c => c.compatible && c.reasons.includes('execution_standard_equivalence_unverified')) && <p className="muted">Execution equivalence is unknown; these supported checks do not verify matching execution.</p>}
          </div>;
        })}
      </details>}
        <div className="row">
          <button className="btn primary" onClick={() => nav('/')}>Done</button>
          <button className="btn" onClick={() => nav('/history')}>View history</button>
          <button className="btn" onClick={() => nav('/export')}>Export</button>
        </div>
      </div>

      {prs.length > 0 && (
        <div className="card" data-testid="committed-pr-awards">
          <h2>Committed PR awards</h2>
          <p className="muted">Saved awards from this session.</p>
          <hr />

          {prs.map(p => (
            <div key={p.trackId} style={{marginBottom:12}}>
              <div style={{display:'flex', flexWrap:'wrap', justifyContent:'space-between', gap:12, alignItems:'baseline'}}>
                <div><b>{p.trackName}</b></div>
                <div className="badge green">{p.hits.map(metric => prMetricLabels[metric]).join(' + ')}</div>
              </div>

              <div className="muted" style={{marginTop:6}}>
                {p.hits.includes('volume') && p.volume && <div>Volume: {formatNum(p.volume.weight,0)} × {formatNum(p.volume.reps,0)} = {formatNum(p.volume.value,0)}</div>}
                {p.hits.includes('weight') && p.weight && <div>Load: {formatNum(p.weight.weight,0)} × {formatNum(p.weight.reps,0)}</div>}
                {p.hits.includes('e1rm') && p.e1rm && <div>Estimated 1RM (cap 12): ~{formatNum(p.e1rm.value,0)} from {formatNum(p.e1rm.weight,0)} × {formatNum(p.e1rm.reps,0)}</div>}
              </div>

              <hr />
            </div>
          ))}
        </div>
      )}

    </div>
  );
}

function CompletionTrackName({ trackId }: { trackId: string }) {
  const track = useLiveQuery(() => db.tracks.get(trackId), [trackId]);
  return <strong>{track?.displayName ?? 'Recorded exercise'}</strong>;
}
