import React from 'react';
import { createRoot } from 'react-dom/client';
import '../../src/styles.css';
import { CoachSnapshotCard } from '../../src/components/coachDashboard/CoachSnapshotCard';
import { ProgrammingIntelligenceCard } from '../../src/components/coachDashboard/ProgrammingIntelligenceCard';
import { TrainingExposureCard } from '../../src/components/coachDashboard/TrainingExposureCard';
import { WeeklyVolumeCard } from '../../src/components/coachDashboard/WeeklyVolumeCard';
import { GoalsCard } from '../../src/components/coachDashboard/GoalsCard';

const root = createRoot(document.getElementById('review')!);
(window as any).__mountVolumeReview = (model: any, exposure: any, before = false) => root.render(
  <main style={{ maxWidth: 1100, margin: '16px auto', padding: 12, display: 'grid', gap: 12 }}>
    <CoachSnapshotCard snapshot={model.snapshot} actions={model.actions} />
    <TrainingExposureCard model={exposure} />
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(240px,1fr))', gap: 10, alignItems: 'start' }}>
      <ProgrammingIntelligenceCard programming={model.programming} />
      {before ? <WeeklyVolumeCard weeklyVolume={model.weeklyVolume} /> : null}
      <GoalsCard goals={model.goals} />
    </div>
  </main>
);
