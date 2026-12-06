// Browser-safe no-op stub for Next.js server-only / cache modules (e.g.
// `server-only`, `next/cache`, or user-configured custom stubs).

export function cache<T extends (...args: any[]) => any>(fn: T): T {
  return fn;
}

export function unstable_cache<T extends (...args: any[]) => any>(
  fn: T,
  _keyParts?: string[],
  _options?: Record<string, unknown>
): T {
  return fn;
}

export function revalidatePath(
  _originalPath: string,
  _type?: "layout" | "page"
): void {}

export function revalidateTag(_tag: string): void {}

export function unstable_noStore(): void {}

export function cacheLife(..._args: unknown[]): void {}

export function cacheTag(..._args: unknown[]): void {}

export function noop(): void {}

const emptyDefault: Record<string, unknown> = {};
export default emptyDefault;
