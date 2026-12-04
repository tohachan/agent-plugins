export default {
  testDir: import.meta.dirname,
  testMatch: 'catalog.spec.mjs',
  workers: 1,
  timeout: 15000,
  expect: { timeout: 1500 },
  updateSnapshots: 'none',
  snapshotPathTemplate: '{testDir}/approved/{arg}{ext}',
};
