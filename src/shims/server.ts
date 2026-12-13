export interface RequestGeo {
  city?: string;
  country?: string;
  region?: string;
  latitude?: string;
  longitude?: string;
}

export interface NextRequestCookie {
  name: string;
  value: string;
}

export class NextRequest extends Request {
  public readonly nextUrl: URL;
  public readonly ip?: string;
  public readonly geo?: RequestGeo;

  constructor(input: RequestInfo | URL, init?: RequestInit) {
    super(input, init);
    this.nextUrl = new URL(this.url);
  }

  get cookies() {
    const cookieHeader = this.headers.get("cookie") ?? "";
    const map = new Map<string, string>();
    for (const pair of cookieHeader.split(";")) {
      const idx = pair.indexOf("=");
      if (idx > 0) {
        map.set(pair.slice(0, idx).trim(), pair.slice(idx + 1).trim());
      }
    }
    return {
      get: (name: string): NextRequestCookie | undefined => {
        const value = map.get(name);
        return value !== undefined ? { name, value } : undefined;
      },
      getAll: (name?: string): NextRequestCookie[] => {
        const all = Array.from(map.entries()).map(([k, v]) => ({
          name: k,
          value: v,
        }));
        return name ? all.filter((c) => c.name === name) : all;
      },
      has: (name: string): boolean => map.has(name),
    };
  }
}

const VALID_REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

export class NextResponse extends Response {
  static override json<T>(body: T, init?: ResponseInit): NextResponse {
    const headers = new Headers(init?.headers);
    if (!headers.has("content-type")) {
      headers.set("content-type", "application/json");
    }
    return new NextResponse(JSON.stringify(body), {
      ...init,
      headers,
    });
  }

  static override redirect(
    url: string | URL,
    init?: number | ResponseInit
  ): NextResponse {
    const status = typeof init === "number" ? init : (init?.status ?? 307);
    if (!VALID_REDIRECT_STATUSES.has(status)) {
      throw new RangeError(
        `Invalid redirect status code: ${status}. Expected one of 301, 302, 303, 307, or 308.`
      );
    }
    const headers = new Headers(
      typeof init === "object" ? init.headers : undefined
    );
    headers.set("location", typeof url === "string" ? url : url.toString());
    return new NextResponse(null, {
      ...(typeof init === "object" ? init : {}),
      status,
      headers,
    });
  }

  static next(init?: ResponseInit): NextResponse {
    return new NextResponse(null, { status: 200, ...init });
  }

  static rewrite(
    destination: string | URL,
    init?: ResponseInit
  ): NextResponse {
    const headers = new Headers(init?.headers);
    headers.set(
      "x-middleware-rewrite",
      typeof destination === "string" ? destination : destination.toString()
    );
    return new NextResponse(null, { status: 200, ...init, headers });
  }
}

export interface UserAgentInfo {
  isBot: boolean;
  ua: string;
  browser: { name?: string; version?: string };
  device: { model?: string; type?: string; vendor?: string };
  engine: { name?: string; version?: string };
  os: { name?: string; version?: string };
  cpu: { architecture?: string };
}

const BOT_RE = /bot|crawler|spider|crawling|headless|lighthouse|slurp/i;

export function userAgentFromString(ua?: string): UserAgentInfo {
  const value = ua ?? "";
  return {
    isBot: BOT_RE.test(value),
    ua: value,
    browser: {},
    device: {
      type: /mobile|iphone|android/i.test(value) ? "mobile" : undefined,
    },
    engine: {},
    os: {},
    cpu: {},
  };
}

export function userAgent(input?: { headers?: Headers }): UserAgentInfo {
  const ua =
    input?.headers?.get("user-agent") ??
    (typeof navigator !== "undefined" ? navigator.userAgent : "");
  return userAgentFromString(ua);
}
