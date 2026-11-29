import React from 'react';
import { createRoot } from 'react-dom/client';
import '../../src/styles.css';
import { TrainingExposureCard } from '../../src/components/coachDashboard/TrainingExposureCard';
import { buildTrainingExposureCardModel } from '../../src/lib/coachDashboard/trainingExposureCardModel';
import { buildTrainingExposureContext } from '../../src/domain/training/trainingExposureContext';

const root = createRoot(document.getElementById('root')!);
(window as any).__mountExposure = (props: any) => root.render(<main className="container"><h1 style={{ fontSize: 20 }}>Coach Dashboard</h1><TrainingExposureCard {...props} /></main>);
(window as any).__buildExposure = (args: any) => {
  const before = buildTrainingExposureContext(args);
  const model = buildTrainingExposureCardModel(args);
  (window as any).__exposureModel = model;
  (window as any).__mountExposure({ model });
  return { model, before, unchanged: JSON.stringify(before) === JSON.stringify(buildTrainingExposureContext(args)) };
};
