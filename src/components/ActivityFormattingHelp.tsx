import React, { useState } from 'react';
import { getV2WorkoutFormattingPrompt } from '../domain/coaching/isolatedWorkoutReturnInstructions';
import { IRONFORGE_FORMATTING_HELP_PROMPT } from '../domain/import/ironForgeFormattingHelp';
import { CARDIO_FORMATTING_INSTRUCTIONS } from '../domain/import/cardioFormattingInstructions';
import { V2_ISOLATED_IMPORT_ENABLED } from '../domain/import/isolatedStructuredTrainingCapability';
import { copyTextToClipboard } from '../lib/clipboard/copyTextToClipboard';

const contracts = [
  { id: 'v2', title: 'Strength Workout V2', text: getV2WorkoutFormattingPrompt() },
  { id: 'cardio', title: 'Cardio Activity', text: CARDIO_FORMATTING_INSTRUCTIONS },
  { id: 'v1', title: 'Legacy Workout V1', text: IRONFORGE_FORMATTING_HELP_PROMPT },
] as const;

export function ActivityFormattingHelp() {
  const [copying, setCopying] = useState<string>();
  const [feedback, setFeedback] = useState<Record<string, 'copied' | 'error' | undefined>>({});
  async function copy(contract: typeof contracts[number]) {
    setCopying(contract.id); setFeedback(values => ({ ...values, [contract.id]: undefined }));
    try {
      const result = await copyTextToClipboard(contract.text);
      setFeedback(values => ({ ...values, [contract.id]: result.ok ? 'copied' : 'error' }));
    } catch { setFeedback(values => ({ ...values, [contract.id]: 'error' })); }
    finally { setCopying(undefined); }
  }
  return <details data-testid="activity-formatting-help" style={{ margin: '12px 0', border: '1px solid var(--border)', borderRadius: 14, padding: 12, minWidth: 0 }}>
    <summary style={{ fontWeight: 700 }}>Need help formatting an activity?</summary>
    <p className="muted">Copy the appropriate instructions into your coach conversation. Use confirmed completed results and your latest corrections.</p>
    {contracts.map(contract => <section key={contract.id} aria-label={`${contract.title} formatting help`}>
      <h4>{contract.title}</h4>
      {contract.id === 'v2' && !V2_ISOLATED_IMPORT_ENABLED && <p className="muted">V2 import is unavailable in this build. The instructions remain available; use a supported V1 return to import here.</p>}
      {contract.id === 'v1' && <p className="muted">Retains legacy compatibility instructions. Use Cardio Activity instructions for dedicated cardio imports.</p>}
      <button type="button" className="btn" aria-label={`${contract.title} — Copy Formatting Instructions`} disabled={!!copying} onClick={() => void copy(contract)}>{copying === contract.id ? 'Copying…' : 'Copy Formatting Instructions'}</button>
      {feedback[contract.id] === 'copied' && <p role="status">{contract.title} instructions copied.</p>}
      {feedback[contract.id] === 'error' && <p role="alert">Copy failed. Expand the complete {contract.title} instructions and copy them manually.</p>}
      <details><summary>View complete {contract.title} instructions</summary>
        <textarea aria-label={`${contract.title} formatting instructions`} readOnly value={contract.text} rows={10} style={{ fontSize: 16 }} />
      </details>
    </section>)}
  </details>;
}
