import { getNextCompatConfig, useNextCompatConfig } from "./config";

export type ClientEnvValue = string | number | boolean | undefined;
export type ClientEnvRecord = Record<string, ClientEnvValue>;

export interface ReadClientEnvOptions<T extends ClientEnvRecord = ClientEnvRecord> {
  /**
   * Name of the `window` / `globalThis` property injected by the server template
   * (either a plain object or a JSON-encoded string). Defaults to `"__APP_ENV__"`.
   */
  globalKey?: string;
  /**
   * Optional additional runtime source (for example Inertia shared `page.props.env`
   * or `import.meta.env`). Values here override build-time defaults and window globals.
   */
  source?: Record<string, unknown> | null;
  /**
   * Optional prefix filter applied when reading fallback values from `process.env`
   * (default: `"NEXT_PUBLIC_"`). Pass `""` to skip `process.env` scanning.
   */
  prefix?: string;
  /** Default fallback values when a key is missing or undefined in runtime sources. */
  defaults?: T;
}

function parseRawGlobal(raw: unknown): Record<string, unknown> {
  if (typeof raw === "string") {
    try {
      const parsed: unknown = JSON.parse(raw);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      return {};
    }
    return {};
  }

  if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    return raw as Record<string, unknown>;
  }

  return {};
}

function coerceEnvValue(value: unknown): ClientEnvValue {
  if (
    typeof value === "string" ||
    typeof value === "number" ||
    typeof value === "boolean"
  ) {
    return value;
  }
  return undefined;
}

function readProcessEnvWithPrefix(prefix: string): ClientEnvRecord {
  if (!prefix) return {};
  const proc = (
    globalThis as { process?: { env?: Record<string, string | undefined> } }
  ).process;
  const env = proc?.env;
  if (!env || typeof env !== "object") {
    return {};
  }

  const out: ClientEnvRecord = {};
  for (const [key, value] of Object.entries(env)) {
    if (value !== undefined && (key.startsWith(prefix) || key === "NODE_ENV")) {
      out[key] = value;
    }
  }
  return out;
}

/**
 * Reads runtime client environment variables from `window[globalKey]` (object or
 * JSON string), optional Inertia/source props, `process.env` (`NEXT_PUBLIC_*`),
 * and explicit defaults.
 *
 * Precedence (highest wins): `options.source` > `window[globalKey]` > `process.env` > `options.defaults`.
 */
export function readClientEnv<T extends ClientEnvRecord = ClientEnvRecord>(
  options: ReadClientEnvOptions<T> = {}
): Record<keyof T, ClientEnvValue> & ClientEnvRecord {
  const globalKey = options.globalKey ?? getNextCompatConfig().clientEnvGlobal;
  const prefix = options.prefix ?? "NEXT_PUBLIC_";

  const result: ClientEnvRecord = {};

  if (options.defaults) {
    for (const [key, value] of Object.entries(options.defaults)) {
      result[key] = value;
    }
  }

  const fromProcess = readProcessEnvWithPrefix(prefix);
  for (const [key, value] of Object.entries(fromProcess)) {
    if (value !== undefined) {
      result[key] = value;
    }
  }

  const globalRecord = globalThis as Record<string, unknown>;
  const fromGlobal = parseRawGlobal(globalRecord[globalKey]);
  for (const [key, value] of Object.entries(fromGlobal)) {
    const coerced = coerceEnvValue(value);
    if (coerced !== undefined) {
      result[key] = coerced;
    }
  }

  if (options.source && typeof options.source === "object") {
    for (const [key, value] of Object.entries(options.source)) {
      const coerced = coerceEnvValue(value);
      if (coerced !== undefined) {
        result[key] = coerced;
      }
    }
  }

  return result as Record<keyof T, ClientEnvValue> & ClientEnvRecord;
}

/**
 * React hook that reads runtime client environment variables using the active
 * `<NextCompatProvider>`'s `clientEnvGlobal` configuration by default.
 */
export function useClientEnv<T extends ClientEnvRecord = ClientEnvRecord>(
  options: ReadClientEnvOptions<T> = {}
): Record<keyof T, ClientEnvValue> & ClientEnvRecord {
  const config = useNextCompatConfig();
  return readClientEnv({
    ...options,
    globalKey: options.globalKey ?? config.clientEnvGlobal,
  });
}

/**
 * Parses a boolean environment variable (`true`, `"true"`, `"1"` -> `true`;
 * `false`, `"false"`, `"0"` -> `false`) with a typed fallback.
 */
export function readClientEnvBool(
  key: string,
  fallback: boolean,
  options?: ReadClientEnvOptions
): boolean {
  const value = readClientEnv(options)[key];
  if (typeof value === "boolean") return value;
  if (typeof value === "number") return value !== 0;
  if (typeof value === "string") {
    const normalized = value.trim().toLowerCase();
    if (normalized === "true" || normalized === "1") return true;
    if (normalized === "false" || normalized === "0") return false;
  }
  return fallback;
}

/**
 * Parses a numeric environment variable with a typed fallback.
 */
export function readClientEnvNumber(
  key: string,
  fallback: number,
  options?: ReadClientEnvOptions
): number {
  const value = readClientEnv(options)[key];
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim().length > 0) {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return fallback;
}

/**
 * Reads a non-empty string environment variable with a fallback.
 */
export function readClientEnvString(
  key: string,
  fallback: string,
  options?: ReadClientEnvOptions
): string {
  const value = readClientEnv(options)[key];
  if (typeof value === "string" && value.trim().length > 0) {
    return value;
  }
  if (typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }
  return fallback;
}
