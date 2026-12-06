export interface RequestCookie {
  name: string;
  value: string;
}

export interface ReadonlyRequestCookies {
  get: (name: string) => RequestCookie | undefined;
  getAll: (name?: string) => RequestCookie[];
  has: (name: string) => boolean;
  readonly size: number;
  [Symbol.iterator]: () => IterableIterator<[string, RequestCookie]>;
  set: (
    name: string | (RequestCookie & Record<string, unknown>),
    value?: string,
    options?: Record<string, unknown>
  ) => ReadonlyRequestCookies;
  delete: (name: string | string[]) => ReadonlyRequestCookies;
}

export interface DraftModeState {
  readonly isEnabled: boolean;
  enable: () => void;
  disable: () => void;
}

function parseDocumentCookies(): RequestCookie[] {
  if (typeof document === "undefined" || !document.cookie) {
    return [];
  }
  return document.cookie
    .split(";")
    .map((entry) => entry.trim())
    .filter(Boolean)
    .map((entry) => {
      const idx = entry.indexOf("=");
      if (idx < 0) {
        return { name: entry, value: "" };
      }
      const rawName = entry.slice(0, idx).trim();
      const rawValue = entry.slice(idx + 1).trim();
      try {
        return {
          name: decodeURIComponent(rawName),
          value: decodeURIComponent(rawValue),
        };
      } catch {
        return { name: rawName, value: rawValue };
      }
    });
}

export async function headers(): Promise<Headers> {
  return new Headers();
}

export async function cookies(): Promise<ReadonlyRequestCookies> {
  const store: ReadonlyRequestCookies = {
    get(name: string) {
      return parseDocumentCookies().find((c) => c.name === name);
    },
    getAll(name?: string) {
      const all = parseDocumentCookies();
      return name ? all.filter((c) => c.name === name) : all;
    },
    has(name: string) {
      return parseDocumentCookies().some((c) => c.name === name);
    },
    get size() {
      return parseDocumentCookies().length;
    },
    [Symbol.iterator]() {
      const entries: Array<[string, RequestCookie]> = parseDocumentCookies().map(
        (cookie) => [cookie.name, cookie]
      );
      return entries[Symbol.iterator]();
    },
    set() {
      return store;
    },
    delete() {
      return store;
    },
  };
  return store;
}

export async function draftMode(): Promise<DraftModeState> {
  return {
    isEnabled: false,
    enable() {},
    disable() {},
  };
}
