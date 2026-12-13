import React, { useEffect, useRef } from "react";

export type ScriptStrategy =
  | "beforeInteractive"
  | "afterInteractive"
  | "lazyOnload"
  | "worker";

export interface ScriptProps
  extends Omit<
    React.ScriptHTMLAttributes<HTMLScriptElement>,
    "onLoad" | "onError"
  > {
  id?: string;
  src?: string;
  strategy?: ScriptStrategy;
  onLoad?: (event?: Event) => void;
  onReady?: () => void;
  onError?: (error?: Event | string | Error) => void;
  dangerouslySetInnerHTML?: { __html: string };
  children?: React.ReactNode;
}

interface ScriptSubscriber {
  isCreator: boolean;
  onLoad?: (event?: Event) => void;
  onReady?: () => void;
  onError?: (error?: Event | string | Error) => void;
}

interface ScriptRegistryEntry {
  key: string;
  script: HTMLScriptElement;
  status: "loading" | "loaded" | "error";
  subscribers: Set<ScriptSubscriber>;
}

const documentScriptRegistry = new WeakMap<
  Document,
  Map<string, ScriptRegistryEntry>
>();

function getDocumentRegistry(doc: Document): Map<string, ScriptRegistryEntry> {
  let map = documentScriptRegistry.get(doc);
  if (!map) {
    map = new Map();
    documentScriptRegistry.set(doc, map);
  }
  return map;
}

function normalizeScriptSrc(doc: Document, src: string): string {
  try {
    const base = doc.baseURI || (typeof window !== "undefined" ? window.location.href : "http://localhost/");
    return new URL(src, base).href;
  } catch {
    return src;
  }
}

function isScriptElement(el: Element | null): el is HTMLScriptElement {
  return el !== null && el.tagName.toUpperCase() === "SCRIPT";
}

function findExistingScriptBySrc(
  doc: Document,
  src: string,
  normalizedSrc: string
): HTMLScriptElement | null {
  const scripts = doc.querySelectorAll("script[src]");
  for (let i = 0; i < scripts.length; i += 1) {
    const el = scripts[i] as HTMLScriptElement | undefined;
    if (!el) continue;
    const rawAttr = el.getAttribute("src");
    if (
      rawAttr === src ||
      el.src === src ||
      el.src === normalizedSrc ||
      (rawAttr !== null && normalizeScriptSrc(doc, rawAttr) === normalizedSrc)
    ) {
      return el;
    }
  }
  return null;
}

function findExistingScriptById(
  doc: Document,
  id?: string
): HTMLScriptElement | null {
  if (!id) return null;
  const el = doc.getElementById(id);
  return isScriptElement(el) ? el : null;
}

export default function Script({
  id,
  src,
  strategy = "afterInteractive",
  onLoad,
  onReady,
  onError,
  dangerouslySetInnerHTML,
  children,
  async = true,
  defer,
  crossOrigin,
  nonce,
  type,
  integrity,
  referrerPolicy,
  noModule,
}: ScriptProps) {
  const callbacksRef = useRef({ onLoad, onReady, onError });
  callbacksRef.current = { onLoad, onReady, onError };

  const inlineHtml =
    dangerouslySetInnerHTML?.__html ??
    (typeof children === "string" ? children : "");

  useEffect(() => {
    if (typeof document === "undefined") return;

    let disposed = false;
    let activeEntry: ScriptRegistryEntry | null = null;
    let activeSubscriber: ScriptSubscriber | null = null;
    let activeWorker: Worker | null = null;

    const createSubscriber = (isCreator: boolean): ScriptSubscriber => ({
      isCreator,
      onLoad: (event) => {
        if (!disposed) callbacksRef.current.onLoad?.(event);
      },
      onReady: () => {
        if (!disposed) callbacksRef.current.onReady?.();
      },
      onError: (error) => {
        if (!disposed) callbacksRef.current.onError?.(error);
      },
    });

    const inject = () => {
      if (disposed) return;

      if (strategy === "worker") {
        if (typeof Worker === "undefined" || !src) {
          callbacksRef.current.onError?.(
            new Error(
              'next/script strategy="worker" requires a Web Worker environment and a `src` URL.'
            )
          );
          return;
        }
        try {
          const worker = new Worker(
            src,
            type === "module" ? { type: "module" } : undefined
          );
          activeWorker = worker;
          worker.onerror = (event) => {
            if (!disposed) {
              callbacksRef.current.onError?.(event);
            }
          };
          callbacksRef.current.onLoad?.();
          callbacksRef.current.onReady?.();
        } catch (err) {
          callbacksRef.current.onError?.(
            err instanceof Error ? err : new Error(String(err))
          );
        }
        return;
      }

      const mountTarget =
        strategy === "beforeInteractive"
          ? (document.head ?? document.body)
          : (document.body ?? document.head);
      if (!mountTarget) return;

      const registry = getDocumentRegistry(document);

      if (src) {
        const normalizedSrc = normalizeScriptSrc(document, src);
        const existingEntry =
          registry.get(normalizedSrc) ??
          (id ? registry.get(`id:${id}`) : undefined);

        if (existingEntry) {
          // If a previously registered script was removed from the DOM (e.g. test cleanup),
          // discard the stale entry and re-inject cleanly.
          if (!document.contains(existingEntry.script)) {
            registry.delete(existingEntry.key);
            if (id) registry.delete(`id:${id}`);
          } else if (existingEntry.status === "loaded") {
            callbacksRef.current.onReady?.();
            return;
          } else if (existingEntry.status === "loading") {
            const sub = createSubscriber(false);
            existingEntry.subscribers.add(sub);
            activeEntry = existingEntry;
            activeSubscriber = sub;
            return;
          }
        }

        // Check for pre-existing <script> elements (e.g. SSR-rendered beforeInteractive scripts).
        const existingElById = findExistingScriptById(document, id);
        const existingElBySrc = findExistingScriptBySrc(
          document,
          src,
          normalizedSrc
        );
        const existingEl =
          (existingElById &&
          (!existingElById.src ||
            normalizeScriptSrc(
              document,
              existingElById.getAttribute("src") ?? existingElById.src
            ) === normalizedSrc)
            ? existingElById
            : null) ?? existingElBySrc;

        if (existingEl) {
          registry.set(normalizedSrc, {
            key: normalizedSrc,
            script: existingEl,
            status: "loaded",
            subscribers: new Set(),
          });
          callbacksRef.current.onReady?.();
          return;
        }

        const script = document.createElement("script");
        // Only assign `id` if it doesn't collide with an existing non-script DOM element
        if (id && !document.getElementById(id)) {
          script.id = id;
        }
        script.src = src;
        script.async = Boolean(async);
        if (defer) script.defer = true;
        if (crossOrigin) script.crossOrigin = crossOrigin;
        if (nonce) script.nonce = nonce;
        if (type) script.type = type;
        if (integrity) script.integrity = integrity;
        if (referrerPolicy) script.referrerPolicy = referrerPolicy;
        if (noModule) script.noModule = true;

        const creatorSub = createSubscriber(true);
        const entry: ScriptRegistryEntry = {
          key: normalizedSrc,
          script,
          status: "loading",
          subscribers: new Set([creatorSub]),
        };

        activeEntry = entry;
        activeSubscriber = creatorSub;
        registry.set(normalizedSrc, entry);
        if (id) {
          registry.set(`id:${id}`, entry);
        }

        const handleLoad = (event: Event) => {
          script.removeEventListener("load", handleLoad);
          script.removeEventListener("error", handleError);
          entry.status = "loaded";
          const currentSubscribers = Array.from(entry.subscribers);
          entry.subscribers.clear();
          for (const sub of currentSubscribers) {
            if (sub.isCreator) {
              sub.onLoad?.(event);
            }
            sub.onReady?.();
          }
        };

        const handleError = (event: Event) => {
          script.removeEventListener("load", handleLoad);
          script.removeEventListener("error", handleError);
          entry.status = "error";
          // Remove failed script from DOM & registry so subsequent mounts can retry
          if (registry.get(normalizedSrc) === entry) {
            registry.delete(normalizedSrc);
          }
          if (id && registry.get(`id:${id}`) === entry) {
            registry.delete(`id:${id}`);
          }
          script.remove();
          const currentSubscribers = Array.from(entry.subscribers);
          entry.subscribers.clear();
          for (const sub of currentSubscribers) {
            sub.onError?.(event);
          }
        };

        script.addEventListener("load", handleLoad);
        script.addEventListener("error", handleError);

        mountTarget.appendChild(script);
        return;
      }

      if (!inlineHtml) return;

      if (findExistingScriptById(document, id)) {
        callbacksRef.current.onReady?.();
        return;
      }

      const script = document.createElement("script");
      if (id && !document.getElementById(id)) {
        script.id = id;
      }
      if (nonce) script.nonce = nonce;
      if (type) script.type = type;
      if (noModule) script.noModule = true;
      script.textContent = inlineHtml;
      mountTarget.appendChild(script);
      callbacksRef.current.onReady?.();
    };

    const cleanupSubscription = () => {
      disposed = true;
      if (activeEntry && activeSubscriber) {
        activeEntry.subscribers.delete(activeSubscriber);
      }
      if (activeWorker) {
        activeWorker.terminate();
        activeWorker = null;
      }
    };

    if (strategy === "lazyOnload" && typeof window !== "undefined") {
      let timerId: ReturnType<typeof setTimeout> | undefined;
      let idleId: number | undefined;

      const schedule = () => {
        if (disposed) return;
        const win = window as Window & {
          requestIdleCallback?: (cb: () => void) => number;
          cancelIdleCallback?: (id: number) => void;
        };
        if (typeof win.requestIdleCallback === "function") {
          idleId = win.requestIdleCallback(() => {
            if (!disposed) inject();
          });
        } else {
          timerId = setTimeout(() => {
            if (!disposed) inject();
          }, 0);
        }
      };

      if (document.readyState === "complete") {
        schedule();
      } else {
        window.addEventListener("load", schedule, { once: true });
      }

      return () => {
        cleanupSubscription();
        window.removeEventListener("load", schedule);
        if (timerId !== undefined) clearTimeout(timerId);
        const win = window as Window & {
          cancelIdleCallback?: (id: number) => void;
        };
        if (
          idleId !== undefined &&
          typeof win.cancelIdleCallback === "function"
        ) {
          win.cancelIdleCallback(idleId);
        }
      };
    }

    inject();
    return cleanupSubscription;
  }, [
    async,
    crossOrigin,
    defer,
    id,
    inlineHtml,
    integrity,
    noModule,
    nonce,
    referrerPolicy,
    src,
    strategy,
    type,
  ]);

  // On SSR, render `beforeInteractive` scripts directly into markup so the
  // browser executes them before React hydration begins.
  if (typeof document === "undefined" && strategy === "beforeInteractive") {
    if (src) {
      return (
        <script
          id={id}
          src={src}
          async={Boolean(async)}
          defer={defer}
          crossOrigin={crossOrigin}
          nonce={nonce}
          type={type}
          integrity={integrity}
          referrerPolicy={referrerPolicy}
          noModule={noModule}
        />
      );
    }
    if (inlineHtml) {
      return (
        <script
          id={id}
          nonce={nonce}
          type={type}
          noModule={noModule}
          dangerouslySetInnerHTML={{ __html: inlineHtml }}
        />
      );
    }
  }

  return null;
}
