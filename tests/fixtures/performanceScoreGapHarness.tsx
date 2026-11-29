import React from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import DashboardChartCard from '../../src/components/performance/DashboardChartCard';
import '../../src/styles.css';

// Exposed only by the test fixture, for the committed baseline component.
export { React as reviewReact };
export { useEffect, useMemo, useState } from 'react';
export { useNavigate } from 'react-router-dom';
export default React;
const root = createRoot(document.getElementById('review')!);
(window as any).__mountPerformancePageReview = async (baseline = false) => {
  Date.now = () => Date.parse('2026-11-27T13:51:00Z');
  const url = baseline ? '/src/pages/__i1d_baseline.js' : '/src/pages/PerformanceDashboardPage.tsx';
  const Component = (await import(/* @vite-ignore */ url)).default;
  root.render(<BrowserRouter><Component /></BrowserRouter>);
};
(window as any).__mountPerformanceReview = async (items: any[], data: any[] = [], baseline = false) => {
  const baselineUrl = '/src/components/performance/__i1d_baseline.js';
  const Component = baseline
    ? (await import(/* @vite-ignore */ baselineUrl)).default
    : DashboardChartCard;
  root.render(<main style={{ maxWidth: 1100, margin: '16px auto', padding: 12 }}>
    <h1>Performance</h1>
    <Component chart={{ id: 'strength', title: 'Strength Signal', subtitle: '28-day movement-pattern scores',
      direction: 'stable', analysisRows: [], interpretation: '', movementBreakdown: items }}
      chartData={data} series={[{ key: 'value', label: 'Strength Signal' }]}
      chartRenderer="visx" chartTestIdBase="i1d-strength" />
  </main>);
};
