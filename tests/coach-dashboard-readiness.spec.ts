import { test, expect } from '@playwright/test';
import { awaitCoachDashboardMetrics } from '../src/lib/coachDashboard/awaitCoachDashboardMetrics';

test('slow metrics retain the original complete result and report progress once', async () => {
  let resolve!: (value: object) => void;
  const complete = { historicalRows: Array.from({ length: 6000 }, (_, id) => ({ id })), tail: 'complete' };
  let notices = 0;
  const result = awaitCoachDashboardMetrics(new Promise<object>(r => { resolve = r; }), 1, () => notices++);
  await expect.poll(() => notices).toBe(1);
  resolve(complete);
  expect(await result).toBe(complete);
  expect(notices).toBe(1);
});

test('genuine metrics failure propagates after a slow notice', async () => {
  let reject!: (error: Error) => void;
  let notices = 0;
  const failure = new Error('database read failed');
  const result = awaitCoachDashboardMetrics(new Promise((_, r) => { reject = r; }), 1, () => notices++);
  await expect.poll(() => notices).toBe(1);
  const assertion = expect(result).rejects.toBe(failure);
  reject(failure);
  await assertion;
});

test('settled reads clear the pending slow notice', async () => {
  let notices = 0;
  expect(await awaitCoachDashboardMetrics(Promise.resolve('complete'), 10, () => notices++)).toBe('complete');
  await new Promise(r => setTimeout(r, 30));
  expect(notices).toBe(0);
  const failure = new Error('read failed');
  await expect(awaitCoachDashboardMetrics(Promise.reject(failure), 10, () => notices++)).rejects.toBe(failure);
  await new Promise(r => setTimeout(r, 30));
  expect(notices).toBe(0);
});
