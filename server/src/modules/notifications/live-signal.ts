import type { PrismaClient } from '@prisma/client';
import type { SignalPublisher } from './delivery.js';

type PublisherResolver = () => SignalPublisher | null;

let resolvePublisher: PublisherResolver = () => null;

/** Registered once by the Cloudflare Worker entry point to push instant DO signals. */
export function setLiveSignalResolver(resolver: PublisherResolver): void {
  resolvePublisher = resolver;
}

/** Best-effort instant WebSocket push to a single user's Durable Object (0 D1 reads). */
export async function pushLiveSignal(
  userId: string,
  revision: string = String(Date.now()),
): Promise<void> {
  const publisher = resolvePublisher();
  if (!publisher) return;
  try {
    await publisher(userId, revision);
  } catch {
    // Non-fatal: Durable Object push is best-effort; inbox remains durable in D1.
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
