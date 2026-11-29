import React from 'react';
import { createRoot } from 'react-dom/client';
import '../../src/styles.css';
import { CoachSnapshotCard } from '../../src/components/coachDashboard/CoachSnapshotCard';
import { ProgrammingIntelligenceCard } from '../../src/components/coachDashboard/ProgrammingIntelligenceCard';
import type { CoachDashboardModel } from '../../src/lib/coachDashboard/coachDashboardTypes';

const root = createRoot(document.getElementById('review')!);
(window as any).__mountCoachRetirement = (model: CoachDashboardModel) => root.render(
  <main style={{ maxWidth: 900, margin: '16px auto', padding: 12, display: 'grid', gap: 12 }}>
    <CoachSnapshotCard snapshot={model.snapshot} actions={model.actions} />
    <ProgrammingIntelligenceCard programming={model.programming} />
  </main>
);
