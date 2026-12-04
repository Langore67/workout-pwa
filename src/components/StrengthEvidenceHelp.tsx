import React from 'react';

/** Explanatory copy only; freshness and comparison decisions stay canonical. */
export default function StrengthEvidenceHelp() {
  return <details style={{ marginTop: 10 }} data-testid="strength-evidence-help">
    <summary style={{ minHeight: 44, cursor: 'pointer' }}>How to read strength evidence</summary>
    <p className="muted">Strength Signal describes aggregate direction. Changes in exercises, exposure or execution cohorts can move it without establishing a change in comparable exercise performance.</p>
    <p className="muted">Current comparable exercise evidence uses the existing observation window and comparison rules. A historical best describes past performance; it does not establish current capability. Stale evidence remains historical evidence, with its existing freshness status.</p>
    <p className="muted">Unknown execution equivalence does not verify matching execution. Different recorded execution cohorts remain separate. Qualifying productive technique can contribute to Training Exposure while staying outside ordinary strength and PR evidence; practice and control work remain separate.</p>
    <p className="muted">Where a stored PR source cannot be verified or its recorded context requires reconciliation, that check is unavailable. Existing awards remain recorded; no historical outcome is reconstructed here. Benchmarks and goals remain reference points.</p>
  </details>;
}
