import { sanitizeForLog } from '../logger.js';

export interface WorkerLogger {
  level: string;
  info: (...args: unknown[]) => void;
  warn: (...args: unknown[]) => void;
  error: (...args: unknown[]) => void;
  debug: (...args: unknown[]) => void;
  trace: (...args: unknown[]) => void;
  fatal: (...args: unknown[]) => void;
  child: (bindings?: Record<string, unknown>) => WorkerLogger;
}

const LEVEL_ORDER: Record<string, number> = {
  trace: 10,
  debug: 20,
  info: 30,
  warn: 40,
  error: 50,
  fatal: 60,
  silent: 100,
};

function safeStringify(payload: unknown): string {
  try {
    return JSON.stringify(payload, (_k, v) => (typeof v === 'bigint' ? v.toString() : v));
  } catch {
    return JSON.stringify({ level: 'error', time: new Date().toISOString(), msg: 'log_serialization_failed' });
  }
}

function makeLogger(level = 'info', bindings: Record<string, unknown> = {}): WorkerLogger {
  const threshold = LEVEL_ORDER[level.toLowerCase()] ?? LEVEL_ORDER.info;
  const emit = (lvl: 'trace' | 'debug' | 'info' | 'warn' | 'error' | 'fatal', args: unknown[]) => {
    if ((LEVEL_ORDER[lvl] ?? 30) < threshold) return;
    const first = args[0];
    const second = args[1];
    const time = new Date().toISOString();
    const payload =
      typeof first === 'object' && first !== null
        ? { level: lvl, time, ...bindings, ...(sanitizeForLog(first) as Record<string, unknown>), msg: typeof second === 'string' ? second : undefined }
        : { level: lvl, time, ...bindings, msg: typeof first === 'string' ? first : undefined };
    const line = safeStringify(payload);
    if (lvl === 'error' || lvl === 'fatal') console.error(line);
    else if (lvl === 'warn') console.warn(line);
    else console.log(line);
  };
  return {
    level,
    info: (...args) => emit('info', args),
    warn: (...args) => emit('warn', args),
    error: (...args) => emit('error', args),
    debug: (...args) => emit('debug', args),
    trace: (...args) => emit('trace', args),
    fatal: (...args) => emit('fatal', args),
    child: (extra = {}) => makeLogger(level, { ...bindings, ...(sanitizeForLog(extra) as Record<string, unknown>) }),
  };
}

function pinoFactory(opts?: { level?: string; base?: Record<string, unknown> }) {
  return makeLogger(opts?.level ?? 'info', opts?.base ?? { service: 'education-platform-server' });
}

pinoFactory.stdTimeFunctions = {
  isoTime: () => `,"time":"${new Date().toISOString()}"`,
};

pinoFactory.symbols = {
  stringifySym: Symbol('pino.stringify'),
};

export const stdTimeFunctions = pinoFactory.stdTimeFunctions;
export const symbols = pinoFactory.symbols;
export default pinoFactory;
