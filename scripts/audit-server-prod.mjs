#!/usr/bin/env node
/**
 * Runtime dependency audit gate for `server/` production dependencies.
 *
 * Runs `npm --prefix server audit --omit=dev --json` and fails (exit 1) if any
 * non-allowlisted `high` or `critical` vulnerability is present, or if an
 * allowlisted advisory has passed its expiry date.
 */
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const BLOCKING_SEVERITIES = new Set(['high', 'critical']);

export const ALLOWLIST = Object.freeze({
  'GHSA-7589-6fvf-x4pw': Object.freeze({
    package: 'effect',
    expiresOn: '2027-03-31',
    reason:
      'CLI-only Prisma dependency (@prisma/config -> effect); not bundled into Cloudflare Worker runtime.',
  }),
});

function extractGhsaId(url) {
  if (typeof url !== 'string') return null;
  const match = url.match(/GHSA-[a-z0-9]{4}-[a-z0-9]{4}-[a-z0-9]{4}/i);
  return match ? match[0] : null;
}

function resolveRootAdvisories(vulnerabilities, pkgName, visited = new Set()) {
  if (visited.has(pkgName)) return [];
  visited.add(pkgName);
  const entry = vulnerabilities[pkgName];
  if (!entry || !Array.isArray(entry.via)) return [];

  const advisories = [];
  for (const viaItem of entry.via) {
    if (typeof viaItem === 'string') {
      advisories.push(...resolveRootAdvisories(vulnerabilities, viaItem, visited));
    } else if (viaItem && typeof viaItem === 'object') {
      advisories.push(viaItem);
    }
  }
  return advisories;
}

/**
 * Evaluate an npm audit v2 JSON report against the high/critical gate and allowlist.
 * @param {Record<string, unknown>} report
 * @param {Date} [now]
 */
export function evaluateAuditReport(report, now = new Date()) {
  if (!report || typeof report !== 'object' || Array.isArray(report)) {
    return { ok: false, failures: [{ reason: 'Malformed or empty npm audit JSON report.' }], allowlisted: [] };
  }
  if (report.error) {
    return {
      ok: false,
      failures: [{ reason: `npm audit returned an error: ${JSON.stringify(report.error)}` }],
      allowlisted: [],
    };
  }
  if (
    report.auditReportVersion !== 2 ||
    !report.vulnerabilities ||
    typeof report.vulnerabilities !== 'object' ||
    Array.isArray(report.vulnerabilities)
  ) {
    return {
      ok: false,
      failures: [
        {
          reason:
            'Unsupported or malformed npm audit JSON report (expected auditReportVersion === 2 with vulnerabilities object).',
        },
      ],
      allowlisted: [],
    };
  }

  const vulnerabilities = report.vulnerabilities;
  const todayIso = now.toISOString().slice(0, 10);

  const failures = [];
  const seenFailureKeys = new Set();
  const seenAllowlisted = new Map();

  for (const [pkgName, entry] of Object.entries(vulnerabilities)) {
    if (!entry || typeof entry !== 'object') continue;
    const severity = String(entry.severity ?? '').toLowerCase();
    if (!BLOCKING_SEVERITIES.has(severity)) continue;

    const rootAdvisories = resolveRootAdvisories(vulnerabilities, pkgName);
    if (rootAdvisories.length === 0) {
      failures.push({
        package: pkgName,
        severity,
        url: '(no advisory URL)',
        reason: 'Blocking vulnerability has no resolvable root advisory.',
      });
      continue;
    }

    let matchedBlockingAdvisory = false;
    for (const advisory of rootAdvisories) {
      const advSeverity = String(advisory.severity ?? severity).toLowerCase();
      if (!BLOCKING_SEVERITIES.has(advSeverity)) continue;
      matchedBlockingAdvisory = true;

      const advPkg = String(advisory.name ?? pkgName);
      const advUrl = String(advisory.url ?? '(unknown URL)');
      const ghsaId = extractGhsaId(advUrl);
      const allowEntry = ghsaId ? ALLOWLIST[ghsaId] : undefined;

      if (allowEntry && allowEntry.package === advPkg) {
        if (todayIso > allowEntry.expiresOn) {
          const key = `expired:${ghsaId}:${advPkg}`;
          if (!seenFailureKeys.has(key)) {
            seenFailureKeys.add(key);
            failures.push({
              package: advPkg,
              severity: advSeverity,
              url: advUrl,
              reason: `Allowlist entry for ${ghsaId} expired on ${allowEntry.expiresOn} (today is ${todayIso}).`,
            });
          }
        } else {
          seenAllowlisted.set(ghsaId, {
            id: ghsaId,
            package: advPkg,
            severity: advSeverity,
            url: advUrl,
            expiresOn: allowEntry.expiresOn,
          });
        }
        continue;
      }

      const key = `blocked:${advPkg}:${advUrl}`;
      if (!seenFailureKeys.has(key)) {
        seenFailureKeys.add(key);
        failures.push({
          package: advPkg,
          severity: advSeverity,
          url: advUrl,
          reason: String(advisory.title ?? 'Unallowlisted high/critical production vulnerability.'),
        });
      }
    }

    if (!matchedBlockingAdvisory) {
      failures.push({
        package: pkgName,
        severity,
        url: '(no blocking root advisory)',
        reason: 'Blocking vulnerability has no root advisory with high or critical severity.',
      });
    }
  }

  return {
    ok: failures.length === 0,
    failures,
    allowlisted: [...seenAllowlisted.values()],
  };
}

function main() {
  const isWin = process.platform === 'win32';
  const result = isWin
    ? spawnSync('cmd.exe', ['/d', '/s', '/c', 'npm --prefix server audit --omit=dev --json'], {
        encoding: 'utf8',
        maxBuffer: 10 * 1024 * 1024,
      })
    : spawnSync('npm', ['--prefix', 'server', 'audit', '--omit=dev', '--json'], {
        encoding: 'utf8',
        maxBuffer: 10 * 1024 * 1024,
      });

  if (result.error) {
    console.error(`[audit-server-prod] Failed to execute npm audit: ${result.error.message}`);
    process.exit(1);
  }

  const raw = (result.stdout ?? '').trim();
  if (!raw) {
    console.error('[audit-server-prod] npm audit produced no JSON output.');
    if (result.stderr) console.error(result.stderr.trim());
    process.exit(1);
  }

  let report;
  try {
    report = JSON.parse(raw);
  } catch (err) {
    console.error(`[audit-server-prod] Failed to parse npm audit JSON: ${err.message}`);
    if (result.stderr) console.error(result.stderr.trim());
    process.exit(1);
  }

  const evaluation = evaluateAuditReport(report);

  for (const item of evaluation.allowlisted) {
    console.log(
      `[audit-server-prod] Allowlisted ${item.severity} advisory ${item.id} (${item.package}, expires ${item.expiresOn}): ${item.url}`,
    );
  }

  if (!evaluation.ok) {
    console.error('[audit-server-prod] Blocking production vulnerability gate FAILED:');
    for (const f of evaluation.failures) {
      const pkgPart = f.package ? `${f.package} [${f.severity}]` : 'audit-error';
      const urlPart = f.url ? ` — ${f.url}` : '';
      console.error(`  - ${pkgPart}: ${f.reason}${urlPart}`);
    }
    process.exit(1);
  }

  console.log('[audit-server-prod] PASS: no unallowlisted high/critical server production vulnerabilities.');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main();
}
