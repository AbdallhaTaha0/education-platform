import type { IncomingMessage, ServerResponse } from 'node:http';
import { serializeSafeRequest } from '../logger.js';

export default function pinoHttp(opts?: {
  logger?: { info: (...a: unknown[]) => void; warn: (...a: unknown[]) => void; error: (...a: unknown[]) => void };
  genReqId?: (req: IncomingMessage) => string;
}) {
  return function pinoHttpMiddleware(req: IncomingMessage, res: ServerResponse, next: () => void) {
    const startedAt = Date.now();
    const id = opts?.genReqId ? opts.genReqId(req) : undefined;
    if (id !== undefined) {
      (req as IncomingMessage & { id?: string }).id = id;
    }
    if (opts?.logger) {
      res.once('finish', () => {
        const statusCode = res.statusCode || 200;
        const entry = {
          req: serializeSafeRequest({ id, method: req.method, url: req.url }),
          res: { statusCode },
          responseTime: Date.now() - startedAt,
        };
        if (statusCode >= 500) opts.logger!.error(entry, 'request completed');
        else if (statusCode >= 400) opts.logger!.warn(entry, 'request completed');
        else opts.logger!.info(entry, 'request completed');
      });
    }
    next();
  };
}
