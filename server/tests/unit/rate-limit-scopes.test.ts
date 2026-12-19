import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  RATE_LIMIT_SCOPE_CLASSIFICATION,
  resolveRateLimiterForScope,
  type NativeRateLimitBinding,
} from '../../src/infra/rate-limit-scopes.js';
import type { RateLimiterLike } from '../../src/infra/cache.js';

function collectTsFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) {
      out.push(...collectTsFiles(full));
    } else if (entry.endsWith('.ts')) {
      out.push(full);
    }
  }
  return out;
}

function discoverScopes(srcDir: string): string[] {
  const scopes = new Set<string>();
  const files = collectTsFiles(srcDir);
  const directPatterns = [
    /\brateLimit\(\s*'([^']+)'/g,
    /\blimit\(\s*'([^']+)'/g,
    /\bcheckRateLimit\(\s*[^,]+,\s*'([^']+)'/g,
  ];
  for (const file of files) {
    const content = readFileSync(file, 'utf8');
    for (const pattern of directPatterns) {
      pattern.lastIndex = 0;
      let match: RegExpExecArray | null;
      while ((match = pattern.exec(content)) !== null) {
        scopes.add(match[1]!);
      }
    }
  }
  return [...scopes].sort();
}

describe('RATE_LIMIT_SCOPE_CLASSIFICATION', () => {
  it('classifies every literal rate-limit scope discovered in server/src', () => {
    const srcDir = path.resolve(__dirname, '../../src');
    const discovered = discoverScopes(srcDir);
    expect(discovered.length).toBeGreaterThan(20);
    const missing = discovered.filter((scope) => !(scope in RATE_LIMIT_SCOPE_CLASSIFICATION));
    expect(missing).toEqual([]);
  });

  it('removes dead bare scope names progress and view-heartbeat', () => {
    expect('progress' in RATE_LIMIT_SCOPE_CLASSIFICATION).toBe(false);
    expect('view-heartbeat' in RATE_LIMIT_SCOPE_CLASSIFICATION).toBe(false);
  });

  it('resolves exact native bindings and keeps non-60s / per-account scopes on DO', () => {
    const makeBinding = (name: string): RateLimiterLike => ({
      limit: async () => ({ success: true, _tag: name } as unknown as { success: boolean }),
    });
    const env: Record<NativeRateLimitBinding, RateLimiterLike> = {
      RL_LOGIN: makeBinding('RL_LOGIN'),
      RL_REFRESH: makeBinding('RL_REFRESH'),
      RL_PUBLIC: makeBinding('RL_PUBLIC'),
      RL_PLAYBACK: makeBinding('RL_PLAYBACK'),
      RL_HEARTBEAT: makeBinding('RL_HEARTBEAT'),
      RL_MATERIALS: makeBinding('RL_MATERIALS'),
    };

    expect(resolveRateLimiterForScope('learning-progress', env)).toBe(env.RL_PLAYBACK);
    expect(resolveRateLimiterForScope('learning-view-heartbeat', env)).toBe(env.RL_HEARTBEAT);
    expect(resolveRateLimiterForScope('materials-read', env)).toBe(env.RL_MATERIALS);
    expect(resolveRateLimiterForScope('login', env)).toBe(env.RL_LOGIN);
    expect(resolveRateLimiterForScope('refresh', env)).toBe(env.RL_REFRESH);
    expect(resolveRateLimiterForScope('auth-logout', env)).toBe(env.RL_REFRESH);
    expect(resolveRateLimiterForScope('preview-video', env)).toBe(env.RL_PUBLIC);
    expect(resolveRateLimiterForScope('auth-csrf', env)).toBe(env.RL_PUBLIC);
    expect(resolveRateLimiterForScope('notifications-ws', env)).toBe(env.RL_PUBLIC);

    // Non-60s / per-account / distinct-limit scopes must stay on MutexDurableObject (undefined)
    expect(resolveRateLimiterForScope('google-oauth', env)).toBeUndefined();
    expect(resolveRateLimiterForScope('login:id', env)).toBeUndefined();
    expect(resolveRateLimiterForScope('password-reset-id', env)).toBeUndefined();
    expect(resolveRateLimiterForScope('password-reset-user', env)).toBeUndefined();
    expect(resolveRateLimiterForScope('admin-password-reset:actor', env)).toBeUndefined();
    expect(resolveRateLimiterForScope('profile-password-change', env)).toBeUndefined();
    expect(resolveRateLimiterForScope('coupon-redeem-wallet', env)).toBeUndefined();
    expect(resolveRateLimiterForScope('wallet-proof-cleanup', env)).toBeUndefined();
  });

  it('documents a non-empty reason for every durable_object scope', () => {
    for (const [scope, policy] of Object.entries(RATE_LIMIT_SCOPE_CLASSIFICATION)) {
      if (policy.backing === 'durable_object') {
        expect(policy.reason.trim().length, `missing reason for ${scope}`).toBeGreaterThan(10);
      } else {
        expect(policy.windowSec, `native binding ${scope} must be 60s`).toBe(60);
        expect(policy.limit, `native binding ${scope} must have positive limit`).toBeGreaterThan(0);
      }
    }
  });
});
