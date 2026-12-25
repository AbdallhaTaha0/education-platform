// @ts-expect-error Cloudflare Workers runtime built-in module
import { DurableObject } from 'cloudflare:workers';
import { MutexDurableObject as BaseMutexDurableObject } from './infra/locks-do.js';
import { UserRealtimeDurableObject as BaseUserRealtimeDurableObject } from './modules/notifications/realtime-do.js';
import { setEdgeSsrBundle, type SiteData } from './modules/seo/router.js';
import { handleWorkerFetch } from './worker/fetch-handler.js';
import {
  registerWorkerHooks,
  runInBackground,
  type ExecutionContextLike,
  type RequestBindings,
  type ScheduledControllerLike,
  type WorkerEnv,
} from './worker/runtime.js';
import { handleWorkerScheduled } from './worker/scheduled.js';
// @ts-expect-error Prebuilt Vite SSR bundle emitted by `npm --prefix client run build:cloudflare`
import { renderPublicPage } from '../../client/dist-ssr/entry-server.mjs';
// @ts-expect-error Raw index.html template emitted by `npm --prefix client run build:cloudflare`
import EDGE_INDEX_HTML from '../../client/dist/index.html';

export class MutexDurableObject extends (DurableObject as new (ctx: unknown, env: unknown) => object) {
  private readonly impl: BaseMutexDurableObject;
  constructor(ctx: ConstructorParameters<typeof BaseMutexDurableObject>[0], env: unknown) {
    super(ctx, env);
    this.impl = new BaseMutexDurableObject(ctx, env);
  }
  fetch(request: Request): Promise<Response> {
    return this.impl.fetch(request);
  }
  alarm(): Promise<void> {
    return this.impl.alarm();
  }
}

export class UserRealtimeDurableObject extends (DurableObject as new (ctx: unknown, env: unknown) => object) {
  private readonly impl: BaseUserRealtimeDurableObject;
  constructor(ctx: ConstructorParameters<typeof BaseUserRealtimeDurableObject>[0], env: unknown) {
    super(ctx, env);
    this.impl = new BaseUserRealtimeDurableObject(ctx, env);
  }
  fetch(request: Request): Promise<Response> {
    return this.impl.fetch(request);
  }
  webSocketMessage(ws: WebSocket): Promise<void> {
    return this.impl.webSocketMessage(ws);
  }
  webSocketClose(ws: WebSocket, code: number, reason: string): Promise<void> {
    return this.impl.webSocketClose(ws, code, reason);
  }
  webSocketError(ws: WebSocket): Promise<void> {
    return this.impl.webSocketError(ws);
  }
  alarm(): Promise<void> {
    return this.impl.alarm();
  }
}

setEdgeSsrBundle({
  html: EDGE_INDEX_HTML as string,
  renderPublicPage: renderPublicPage as (data: SiteData) => { head: string; body: string },
});

const SSR_ASSET_VERSION = (
  (EDGE_INDEX_HTML as string).match(/\/assets\/[^"'?\s]+/g)?.join(',') ?? 'v1'
).replace(/[^a-zA-Z0-9._-]/g, '');

registerWorkerHooks(SSR_ASSET_VERSION);

export type {
  WorkerEnv,
  ScheduledControllerLike,
  ExecutionContextLike,
  RequestBindings,
};
export { runInBackground };

export default {
  fetch(request: Request, env: WorkerEnv, ctx: ExecutionContextLike): Promise<Response> {
    return handleWorkerFetch(request, env, ctx, SSR_ASSET_VERSION);
  },

  scheduled(
    controller: ScheduledControllerLike,
    env: WorkerEnv,
    ctx: ExecutionContextLike,
  ): Promise<void> {
    return handleWorkerScheduled(controller, env, ctx);
  },
};
