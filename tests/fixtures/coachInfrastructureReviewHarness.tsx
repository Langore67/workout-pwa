import React from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import '../../src/styles.css';
import { CoachSnapshotCard } from '../../src/components/coachDashboard/CoachSnapshotCard';
import { BodyCard } from '../../src/components/coachDashboard/BodyCard';
import { PerformanceCard } from '../../src/components/coachDashboard/PerformanceCard';
import { GoalsCard } from '../../src/components/coachDashboard/GoalsCard';
import { LearningsCard } from '../../src/components/coachDashboard/LearningsCard';
import { CardioCard } from '../../src/components/coachDashboard/CardioCard';
import { ProgrammingIntelligenceCard } from '../../src/components/coachDashboard/ProgrammingIntelligenceCard';
import { TrainingExposureCard } from '../../src/components/coachDashboard/TrainingExposureCard';
import PerformanceDashboardPage from '../../src/pages/PerformanceDashboardPage';

const root = createRoot(document.getElementById('review')!);
(window as any).__mountInfrastructureDashboard = (m: any, exposure: any) => root.render(
  <main style={{ maxWidth: 1100, margin: '16px auto', padding: 12, display: 'grid', gap: 12 }}>
    <CoachSnapshotCard snapshot={m.snapshot} actions={m.actions} />
    <TrainingExposureCard model={exposure} />
    <div className="grid two">
      <BodyCard body={m.body} /><PerformanceCard performance={m.performance} />
      <ProgrammingIntelligenceCard programming={m.programming} /><GoalsCard goals={m.goals} />
      <LearningsCard learnings={m.learnings} /><CardioCard cardio={m.cardio} />
    </div>
  </main>
);
(window as any).__mountInfrastructurePerformance = () => {
  Date.now = () => Date.parse('2026-11-27T13:51:00Z');
  root.render(<BrowserRouter><PerformanceDashboardPage /></BrowserRouter>);
};
