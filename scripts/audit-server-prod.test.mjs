import assert from 'node:assert/strict';
import test from 'node:test';
import { evaluateAuditReport } from './audit-server-prod.mjs';

function makePrismaEffectReport() {
  return {
    auditReportVersion: 2,
    vulnerabilities: {
      '@prisma/config': {
        name: '@prisma/config',
        severity: 'high',
        via: ['effect'],
      },
      effect: {
        name: 'effect',
        severity: 'high',
        via: [
          {
            name: 'effect',
            severity: 'high',
            title: 'Effect: ReDoS in Schema.TemplateLiteral compiled regex',
            url: 'https://github.com/advisories/GHSA-7589-6fvf-x4pw',
          },
        ],
      },
      prisma: {
        name: 'prisma',
        severity: 'high',
        via: ['@prisma/config'],
      },
    },
  };
}

test('passes when only allowlisted CLI-only Prisma/effect advisory exists before expiry', () => {
  const res = evaluateAuditReport(makePrismaEffectReport(), new Date('2026-12-20T00:00:00Z'));
  assert.equal(res.ok, true);
  assert.equal(res.failures.length, 0);
  assert.equal(res.allowlisted.length, 1);
  assert.equal(res.allowlisted[0].id, 'GHSA-7589-6fvf-x4pw');
});

test('fails when allowlist entry has expired', () => {
  const res = evaluateAuditReport(makePrismaEffectReport(), new Date('2027-04-01T00:00:00Z'));
  assert.equal(res.ok, false);
  assert.equal(res.failures.length, 1);
  assert.match(res.failures[0].reason, /expired on 2027-03-31/);
});

test('fails when any non-allowlisted high or critical vulnerability exists', () => {
  const report = makePrismaEffectReport();
  report.vulnerabilities['bad-pkg'] = {
    name: 'bad-pkg',
    severity: 'high',
    via: [
      {
        name: 'bad-pkg',
        severity: 'high',
        title: 'Example RCE',
        url: 'https://github.com/advisories/GHSA-1111-2222-3333',
      },
    ],
  };
  const res = evaluateAuditReport(report, new Date('2026-12-20T00:00:00Z'));
  assert.equal(res.ok, false);
  assert.equal(res.failures.length, 1);
  assert.equal(res.failures[0].package, 'bad-pkg');
  assert.equal(res.failures[0].severity, 'high');
  assert.equal(res.failures[0].url, 'https://github.com/advisories/GHSA-1111-2222-3333');
});

test('ignores moderate and low vulnerabilities', () => {
  const res = evaluateAuditReport(
    {
      auditReportVersion: 2,
      vulnerabilities: {
        semver: {
          name: 'semver',
          severity: 'moderate',
          via: [
            {
              name: 'semver',
              severity: 'moderate',
              title: 'ReDoS',
              url: 'https://github.com/advisories/GHSA-rfgr-cjwv-66j6',
            },
          ],
        },
      },
    },
    new Date('2026-12-20T00:00:00Z'),
  );
  assert.equal(res.ok, true);
  assert.equal(res.failures.length, 0);
});

test('fails closed on malformed, array, non-v2, missing-vulnerabilities, and error reports', () => {
  const now = new Date('2026-12-20T00:00:00Z');
  for (const bad of [
    {},
    [],
    { auditReportVersion: 2 },
    { auditReportVersion: 2, vulnerabilities: [] },
    { auditReportVersion: 1, vulnerabilities: {} },
    { error: { code: 'ENETUNREACH', summary: 'offline' } },
  ]) {
    const res = evaluateAuditReport(bad, now);
    assert.equal(res.ok, false, `Expected failure for report: ${JSON.stringify(bad)}`);
    assert.ok(res.failures.length >= 1);
  }
});

test('fails closed when a high/critical package has only non-blocking root advisories', () => {
  const res = evaluateAuditReport(
    {
      auditReportVersion: 2,
      vulnerabilities: {
        'mystery-pkg': {
          name: 'mystery-pkg',
          severity: 'high',
          via: [
            {
              name: 'mystery-pkg',
              severity: 'moderate',
              title: 'Downgraded root advisory',
              url: 'https://github.com/advisories/GHSA-9999-8888-7777',
            },
          ],
        },
      },
    },
    new Date('2026-12-20T00:00:00Z'),
  );
  assert.equal(res.ok, false);
  assert.equal(res.failures.length, 1);
  assert.equal(res.failures[0].package, 'mystery-pkg');
  assert.match(res.failures[0].reason, /no root advisory with high or critical severity/i);
});
