import type React from "react";
import { useEffect, useRef } from "react";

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
  onError?: (error?: Event | string) => void;
  dangerouslySetInnerHTML?: { __html: string };
  children?: React.ReactNode;
}

function findExistingScriptBySrc(src: string): HTMLScriptElement | null {
  const scripts = document.querySelectorAll("script[src]");
  for (let i = 0; i < scripts.length; i += 1) {
    const el = scripts[i] as HTMLScriptElement | undefined;
    if (el && (el.getAttribute("src") === src || el.src === src)) {
      return el;
    }
  }
  return null;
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

    const inject = () => {
      const mountTarget =
        strategy === "beforeInteractive"
          ? (document.head ?? document.body)
          : (document.body ?? document.head);
      if (!mountTarget) return;

      if (src) {
        const existing =
          (id ? document.getElementById(id) : null) ??
          findExistingScriptBySrc(src);

        if (existing) {
          callbacksRef.current.onReady?.();
          return;
        }

        const script = document.createElement("script");
        if (id) script.id = id;
        script.src = src;
        script.async = Boolean(async);
        if (defer) script.defer = true;
        if (crossOrigin) script.crossOrigin = crossOrigin;
        if (nonce) script.nonce = nonce;
        if (type) script.type = type;
        if (integrity) script.integrity = integrity;
        if (referrerPolicy) script.referrerPolicy = referrerPolicy;
        if (noModule) script.noModule = true;

        script.onload = (event) => {
          callbacksRef.current.onLoad?.(event);
          callbacksRef.current.onReady?.();
        };
        script.onerror = (event) => {
          callbacksRef.current.onError?.(event);
        };

        mountTarget.appendChild(script);
        return;
      }

      if (!inlineHtml) return;

      if (id && document.getElementById(id)) {
        callbacksRef.current.onReady?.();
        return;
      }

      const script = document.createElement("script");
      if (id) script.id = id;
      if (nonce) script.nonce = nonce;
      if (type) script.type = type;
      if (noModule) script.noModule = true;
      script.textContent = inlineHtml;
      mountTarget.appendChild(script);
      callbacksRef.current.onReady?.();
    };

    if (strategy === "lazyOnload" && typeof window !== "undefined") {
      let cancelled = false;
      let timerId: ReturnType<typeof setTimeout> | undefined;
      let idleId: number | undefined;

      const schedule = () => {
        if (cancelled) return;
        const win = window as Window & {
          requestIdleCallback?: (cb: () => void) => number;
          cancelIdleCallback?: (id: number) => void;
        };
        if (typeof win.requestIdleCallback === "function") {
          idleId = win.requestIdleCallback(() => {
            if (!cancelled) inject();
          });
        } else {
          timerId = setTimeout(() => {
            if (!cancelled) inject();
          }, 0);
        }
      };

      if (document.readyState === "complete") {
        schedule();
      } else {
        window.addEventListener("load", schedule, { once: true });
      }

      return () => {
        cancelled = true;
        window.removeEventListener("load", schedule);
        if (timerId !== undefined) clearTimeout(timerId);
        const win = window as Window & {
          cancelIdleCallback?: (id: number) => void;
        };
        if (idleId !== undefined && typeof win.cancelIdleCallback === "function") {
          win.cancelIdleCallback(idleId);
        }
      };
    }

    inject();
    return undefined;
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

  return null;
}
