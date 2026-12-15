import type { PrismaClient } from '@prisma/client';
import type { SignalPublisher } from './delivery.js';

type PublisherResolver = () => SignalPublisher | null;
type SessionRevocationResolver = () => ((userId: string, sessionId: string) => Promise<void>) | null;

let resolvePublisher: PublisherResolver = () => null;
let resolveRevocationPublisher: SessionRevocationResolver = () => null;

/** Registered once by the Cloudflare Worker entry point to push instant DO signals. */
export function setLiveSignalResolver(resolver: PublisherResolver): void {
  resolvePublisher = resolver;
}

/** Registered once by the Cloudflare Worker entry point to close revoked WebSockets. */
export function setSessionRevocationResolver(resolver: SessionRevocationResolver): void {
  resolveRevocationPublisher = resolver;
}

/** Best-effort close of any open WebSockets bound to a revoked session. */
export async function pushSessionRevoked(userId: string, sessionId: string): Promise<void> {
  const publisher = resolveRevocationPublisher();
  if (!publisher) return;
  try {
    await publisher(userId, sessionId);
  } catch {
    // Non-fatal: session is already revoked in D1 + KV tombstone.
  }
}

/** Best-effort instant WebSocket push to a single user's Durable Object (0 D1 reads). */
export async function pushLiveSignal(
  userId: string,
  revision: string = String(Date.now()),
): Promise<boolean> {
  const publisher = resolvePublisher();
  if (!publisher) return false;
  try {
    await publisher(userId, revision);
    return true;
  } catch {
    // Non-fatal: Durable Object push is best-effort; inbox remains durable in D1.
    return false;
  }
}

/** Best-effort instant WebSocket push to all ADMIN accounts (reads only ADMIN user IDs). */
export async function pushLiveSignalToAdmins(prisma: PrismaClient): Promise<void> {
  const publisher = resolvePublisher();
  if (!publisher) return;
  try {
    const admins = await prisma.user.findMany({
      where: { role: 'ADMIN' },
      select: { id: true },
    });
    const rev = String(Date.now());
    await Promise.all(
      admins.map((admin) =>
        publisher(admin.id, rev).catch(() => {
          /* best-effort */
        }),
      ),
    );
  } catch {
    // Non-fatal.
  }
}
