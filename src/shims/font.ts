export interface NextFont {
  className: string;
  style: {
    fontFamily: string;
    fontWeight?: number;
    fontStyle?: string;
  };
}

export interface NextFontWithVariable extends NextFont {
  variable: string;
}

export interface GoogleFontOptions {
  subsets?: string[];
  weight?: string | string[];
  style?: string | string[];
  display?: string;
  variable?: string;
  preload?: boolean;
  fallback?: string[];
  adjustFontFallback?: boolean;
}

export interface LocalFontSource {
  path: string;
  weight?: string;
  style?: string;
}

export interface LocalFontOptions {
  src: string | LocalFontSource[];
  display?: string;
  weight?: string;
  style?: string;
  variable?: string;
  preload?: boolean;
  fallback?: string[];
  adjustFontFallback?: string | false;
  declarations?: Array<{ prop: string; value: string }>;
}

export type FontLoader<TOptions = GoogleFontOptions> = (
  options?: TOptions
) => NextFontWithVariable;

const MONO_NAME_RE = /\b(mono|code|inconsolata|consolas|courier)\b/i;
const SERIF_NAME_RE =
  /\b(serif|playfair|merriweather|lora|crimson|fraunces|garamond|baskerville|georgia)\b/i;

function normalizeFontSlug(name: string): string {
  return name
    .trim()
    .replace(/[_\s]+/g, "-")
    .replace(/[^a-zA-Z0-9-]/g, "")
    .toLowerCase();
}

function defaultFallbackStack(fontFamily: string): string[] {
  if (MONO_NAME_RE.test(fontFamily)) {
    return ["ui-monospace", "SFMono-Regular", "Menlo", "Monaco", "monospace"];
  }
  if (SERIF_NAME_RE.test(fontFamily)) {
    return ["ui-serif", "Georgia", "Cambria", "serif"];
  }
  return ["ui-sans-serif", "system-ui", "sans-serif"];
}

function parseSingleWeight(
  weight: string | string[] | undefined
): number | undefined {
  if (typeof weight !== "string") return undefined;
  const num = Number(weight);
  return Number.isFinite(num) && num > 0 ? num : undefined;
}

function parseSingleStyle(
  style: string | string[] | undefined
): string | undefined {
  return typeof style === "string" && style.length > 0 ? style : undefined;
}

/**
 * Builds a `next/font/google`-compatible font loader function for any Google font
 * family name (e.g. `"Inter"`, `"JetBrains Mono"`).
 */
export function createGoogleFont(
  fontFamily: string,
  defaultVariable?: string
): FontLoader<GoogleFontOptions> {
  const slug = normalizeFontSlug(fontFamily) || "sans";
  const fallbackVar = defaultVariable ?? `--font-${slug}`;

  return function loadGoogleFont(
    options?: GoogleFontOptions
  ): NextFontWithVariable {
    const fallbacks = options?.fallback?.length
      ? options.fallback
      : defaultFallbackStack(fontFamily);
    const fontWeight = parseSingleWeight(options?.weight);
    const fontStyle = parseSingleStyle(options?.style);

    return {
      className: `next-font-${slug}`,
      variable: options?.variable ?? fallbackVar,
      style: {
        fontFamily: `'${fontFamily}', ${fallbacks.join(", ")}`,
        ...(fontWeight !== undefined ? { fontWeight } : {}),
        ...(fontStyle !== undefined ? { fontStyle } : {}),
      },
    };
  };
}

/**
 * Creates a dynamic Proxy that synthesizes a `next/font/google` loader function
 * on demand for any accessed font name (converting underscores to spaces, e.g.
 * `googleFonts.Press_Start_2P()` -> `"Press Start 2P"`).
 */
export function createFontProxy(): Record<string, FontLoader<GoogleFontOptions>> {
  const cache = new Map<string, FontLoader<GoogleFontOptions>>();

  return new Proxy<Record<string, FontLoader<GoogleFontOptions>>>(
    {},
    {
      get(_target, prop) {
        if (typeof prop !== "string" || prop === "__esModule" || prop === "then") {
          return undefined;
        }
        let loader = cache.get(prop);
        if (!loader) {
          const family = prop.replace(/_/g, " ");
          loader = createGoogleFont(family);
          cache.set(prop, loader);
        }
        return loader;
      },
      has() {
        return true;
      },
    }
  );
}

/**
 * Dynamic Proxy resolving any Google Font name without crashing. Used directly
 * or automatically by `nextCompatPlugin` for arbitrary `next/font/google` imports.
 */
export const googleFonts = createFontProxy();

/**
 * Drop-in shim for `next/font/local`.
 */
export function localFont(options?: LocalFontOptions): NextFontWithVariable {
  const rawVariable = options?.variable ?? "--font-local";
  const slug =
    normalizeFontSlug(rawVariable.replace(/^--/, "")) || "local";
  const fallbacks = options?.fallback?.length
    ? options.fallback
    : ["ui-sans-serif", "system-ui", "sans-serif"];
  const fontWeight = parseSingleWeight(options?.weight);
  const fontStyle = parseSingleStyle(options?.style);

  return {
    className: `next-font-${slug}`,
    variable: rawVariable,
    style: {
      fontFamily: fallbacks.join(", "),
      ...(fontWeight !== undefined ? { fontWeight } : {}),
      ...(fontStyle !== undefined ? { fontStyle } : {}),
    },
  };
}

export default localFont;

// Common `geist/font/sans` and `geist/font/mono` pre-instantiated font objects
export const GeistSans: NextFontWithVariable = {
  className: "next-font-geist-sans",
  variable: "--font-geist-sans",
  style: {
    fontFamily: "'Geist', ui-sans-serif, system-ui, sans-serif",
  },
};

export const GeistMono: NextFontWithVariable = {
  className: "next-font-geist-mono",
  variable: "--font-geist-mono",
  style: {
    fontFamily: "'Geist Mono', ui-monospace, SFMono-Regular, Menlo, Monaco, monospace",
  },
};

// Popular `next/font/google` static named exports (all other names are handled
// dynamically via `googleFonts` Proxy and `nextCompatPlugin`)
export const Inter = googleFonts.Inter!;
export const Geist = googleFonts.Geist!;
export const Geist_Mono = googleFonts.Geist_Mono!;
export const JetBrains_Mono = googleFonts.JetBrains_Mono!;
export const Roboto = googleFonts.Roboto!;
export const Roboto_Mono = googleFonts.Roboto_Mono!;
export const Open_Sans = googleFonts.Open_Sans!;
export const Lato = googleFonts.Lato!;
export const Montserrat = googleFonts.Montserrat!;
export const Poppins = googleFonts.Poppins!;
export const Oswald = googleFonts.Oswald!;
export const Raleway = googleFonts.Raleway!;
export const Nunito = googleFonts.Nunito!;
export const Ubuntu = googleFonts.Ubuntu!;
export const Merriweather = googleFonts.Merriweather!;
export const Playfair_Display = googleFonts.Playfair_Display!;
export const Source_Sans_3 = googleFonts.Source_Sans_3!;
export const Source_Code_Pro = googleFonts.Source_Code_Pro!;
export const Fira_Code = googleFonts.Fira_Code!;
export const Fira_Sans = googleFonts.Fira_Sans!;
export const IBM_Plex_Sans = googleFonts.IBM_Plex_Sans!;
export const IBM_Plex_Mono = googleFonts.IBM_Plex_Mono!;
export const Space_Grotesk = googleFonts.Space_Grotesk!;
export const Space_Mono = googleFonts.Space_Mono!;
export const Plus_Jakarta_Sans = googleFonts.Plus_Jakarta_Sans!;
export const DM_Sans = googleFonts.DM_Sans!;
export const DM_Mono = googleFonts.DM_Mono!;
export const Work_Sans = googleFonts.Work_Sans!;
export const Outfit = googleFonts.Outfit!;
export const Manrope = googleFonts.Manrope!;
export const Sora = googleFonts.Sora!;
export const Bricolage_Grotesque = googleFonts.Bricolage_Grotesque!;
export const Instrument_Serif = googleFonts.Instrument_Serif!;
export const Instrument_Sans = googleFonts.Instrument_Sans!;
export const Lora = googleFonts.Lora!;
export const Crimson_Pro = googleFonts.Crimson_Pro!;
export const Fraunces = googleFonts.Fraunces!;
export const Caveat = googleFonts.Caveat!;
export const Rubik = googleFonts.Rubik!;
export const Mulish = googleFonts.Mulish!;
export const Barlow = googleFonts.Barlow!;
export const Quicksand = googleFonts.Quicksand!;
export const Inconsolata = googleFonts.Inconsolata!;
export const Noto_Sans = googleFonts.Noto_Sans!;
export const Noto_Serif = googleFonts.Noto_Serif!;
