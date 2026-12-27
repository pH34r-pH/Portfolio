#!/usr/bin/env node
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { classifyTransferBytes, totalTransferBytes, validateLighthouseValidity, validateFindingMatrix, EXPECTED_ROUTES, EXPECTED_PROFILES, RUNS_PER_ROUTE_PROFILE, WARNING_BYTES } from './lighthouse-transfer-budget.mjs';

assert.equal(WARNING_BYTES, 20_000_000);
assert.deepEqual(EXPECTED_ROUTES, ['/', '/about/', '/atlas/', '/research/']);
assert.deepEqual(EXPECTED_PROFILES, ['mobile', 'desktop']);
assert.equal(RUNS_PER_ROUTE_PROFILE, 3);
const lighthouse = createRequire(import.meta.url)('../lighthouserc.cjs');
assert.deepEqual(lighthouse.ci.collect.url.map(url => new URL(url).pathname), ['/', '/about/', '/atlas/', '/research/']);
assert.equal(lighthouse.ci.collect.numberOfRuns, 3);
assert.deepEqual(lighthouse.ci.assert.assertions['categories:accessibility'], ['error', { minScore: 1 }]);
assert.deepEqual(classifyTransferBytes(0), { severity: 'pass', bytes: 0 });
assert.deepEqual(classifyTransferBytes(10_000_001), { severity: 'pass', bytes: 10_000_001 });
assert.deepEqual(classifyTransferBytes(20_000_000), { severity: 'pass', bytes: 20_000_000 });
assert.deepEqual(classifyTransferBytes(20_000_001), { severity: 'warning', bytes: 20_000_001 });
assert.deepEqual(classifyTransferBytes(100_000_000), { severity: 'warning', bytes: 100_000_000 });

assert.equal(totalTransferBytes({
  audits: { 'resource-summary': { details: { items: [
    { resourceType: 'script', transferSize: 10 },
    { resourceType: 'total', transferSize: 10_000_001 },
  ] } } },
}), 10_000_001);
assert.throws(() => totalTransferBytes({ audits: {} }), /missing resource-summary items/);
assert.throws(() => totalTransferBytes({ audits: { 'resource-summary': { details: { items: [] } } } }), /missing a valid total transferSize/);
assert.throws(() => classifyTransferBytes(-1), /non-negative integer/);
assert.throws(() => classifyTransferBytes(1.5), /non-negative integer/);

const validLhr = { categories: { performance: { score: 0.99 } }, audits: { 'largest-contentful-paint': { numericValue: 1_500 } } };
assert.equal(validateLighthouseValidity(validLhr), null);
assert.match(validateLighthouseValidity({ categories: { performance: { score: null } }, audits: { 'largest-contentful-paint': { numericValue: null } } }), /performance score is unavailable/);
assert.match(validateLighthouseValidity({ ...validLhr, audits: { 'largest-contentful-paint': { numericValue: null } } }), /NO_LCP/);
assert.match(validateLighthouseValidity({ ...validLhr, runtimeError: { code: 'NO_LCP' } }), /runtime error/);

const mobileDir = '/reports/mobile';
const desktopDir = '/reports/desktop';
const profiles = new Map([[mobileDir, 'mobile'], [desktopDir, 'desktop']]);
const matrix = [...profiles].flatMap(([reportDir, profile]) => EXPECTED_ROUTES.flatMap((route) =>
  Array.from({ length: RUNS_PER_ROUTE_PROFILE }, () => ({
    reportDir,
    profile,
    formFactor: profile,
    url: `http://127.0.0.1:40000${route}`,
    requestedUrl: `http://127.0.0.1:40000${route}`,
  })),
));
assert.doesNotThrow(() => validateFindingMatrix(matrix, profiles));
const origin = 'http://127.0.0.1:40000';
const collected = matrix.map((finding, i) => ({
  ...finding, finalUrl: finding.url, digest: String(i).padStart(64, '0'),
}));
assert.doesNotThrow(() => validateFindingMatrix(collected, profiles, origin));
for (const patch of [
  { url: 'http://127.0.0.1:41234/' },
  { requestedUrl: 'http://127.0.0.1:41234/' },
  { finalUrl: 'https://example.invalid/' },
  { finalUrl: origin + '/other/' },
  { requestedUrl: origin + '/?preview=true' },
  { digest: collected[1].digest },
  { digest: '' },
]) {
  assert.throws(() => validateFindingMatrix([{ ...collected[0], ...patch }, ...collected.slice(1)], profiles, origin));
}
assert.throws(() => validateFindingMatrix(collected, profiles, ''));
assert.throws(() => validateFindingMatrix(matrix.slice(1), profiles), /Expected 24 Lighthouse reports/);
const oneMissingAbout = matrix.filter((finding) => !finding.url.endsWith('/about/') || finding.profile !== 'mobile' || finding !== matrix.find((item) => item.url.endsWith('/about/') && item.profile === 'mobile'));
oneMissingAbout.push({ ...matrix.find((item) => item.url.endsWith('/research/') && item.profile === 'mobile') });
assert.throws(() => validateFindingMatrix(oneMissingAbout, profiles), /Expected 3 Lighthouse reports for mobile \/about\//);
assert.throws(() => validateFindingMatrix([...matrix.slice(0, -1), { ...matrix.at(-1), url: 'http://127.0.0.1:40000/not-audited/', requestedUrl: 'http://127.0.0.1:40000/not-audited/' }], profiles), /Unexpected Lighthouse route/);
assert.throws(() => validateFindingMatrix([{ ...matrix[0], profile: 'desktop' }, ...matrix.slice(1)], profiles), /profile mismatch/);
assert.throws(() => validateFindingMatrix([{ ...matrix[0], formFactor: 'desktop' }, ...matrix.slice(1)], profiles), /form factor mismatch/);
assert.throws(() => validateFindingMatrix([{ ...matrix[0], requestedUrl: 'http://127.0.0.1:40000/research/' }, ...matrix.slice(1)], profiles), /requested URL route mismatch/);

process.stdout.write('Lighthouse transfer-budget boundary and report-matrix tests passed.\n');
