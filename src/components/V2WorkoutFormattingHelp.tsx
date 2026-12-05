import React, { useState } from 'react';
import { getV2WorkoutFormattingPrompt } from '../domain/coaching/isolatedWorkoutReturnInstructions';
import { copyTextToClipboard } from '../lib/clipboard/copyTextToClipboard';

export function V2WorkoutFormattingHelp() {
  const prompt = getV2WorkoutFormattingPrompt();
  const [copying, setCopying] = useState(false);
  const [feedback, setFeedback] = useState<'copied' | 'error'>();

  async function copy() {
    setCopying(true);
    setFeedback(undefined);
    try {
      const result = await copyTextToClipboard(prompt);
      setFeedback(result.ok ? 'copied' : 'error');
    } catch {
      setFeedback('error');
    } finally {
      setCopying(false);
    }
  }

  return <details data-testid="v2-formatting-help" style={{ margin: '12px 0', border: '1px solid var(--border)', borderRadius: 14, padding: 12, minWidth: 0 }}>
    <summary style={{ cursor: 'pointer', fontWeight: 700, minHeight: 44 }}>Need help formatting a workout?</summary>
    <div style={{ display: 'grid', gap: 10, marginTop: 10, minWidth: 0 }}>
      <p className="muted" style={{ margin: 0 }}>Paste these instructions into your Gym Coach conversation to format confirmed completed results, including your latest corrections.</p>
      <button className="btn primary" type="button" disabled={copying} onClick={() => void copy()} style={{ minHeight: 44, whiteSpace: 'normal' }}>
        {copying ? 'Copying…' : 'Copy V2 formatting instructions'}
      </button>
      {feedback === 'copied' && <div role="status">V2 formatting instructions copied.</div>}
      {feedback === 'error' && <div role="alert">Copy failed. Expand the complete instructions below and copy them manually.</div>}
      <details>
        <summary style={{ cursor: 'pointer', minHeight: 44 }}>View complete V2 instructions</summary>
        <textarea aria-label="V2 formatting instructions" readOnly value={prompt} rows={12} style={{ width: '100%', minWidth: 0, marginTop: 8, fontSize: 16, resize: 'vertical' }} />
      </details>
    </div>
  </details>;
}
