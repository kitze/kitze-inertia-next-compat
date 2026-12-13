import React, { type ComponentType, type ReactNode } from "react";

export type ViewTransitionClass =
  | string
  | {
      default?: string;
      [transitionType: string]: string | undefined;
    };

export interface ViewTransitionProps {
  children?: ReactNode;
  name?: string;
  enter?: ViewTransitionClass;
  exit?: ViewTransitionClass;
  update?: ViewTransitionClass;
  share?: ViewTransitionClass;
  default?: ViewTransitionClass;
}

interface StartViewTransitionResult {
  finished: Promise<void>;
  updateCallbackDone?: Promise<void>;
}

type StartViewTransitionFn = (
  callback: () => void | Promise<void>
) => StartViewTransitionResult;

function getNativeReactViewTransition(): ComponentType<ViewTransitionProps> | null {
  const reactExports = React as unknown as Record<string, unknown>;
  const candidate =
    reactExports.ViewTransition ?? reactExports.unstable_ViewTransition;
  if (
    typeof candidate === "function" ||
    (typeof candidate === "object" && candidate !== null)
  ) {
    return candidate as ComponentType<ViewTransitionProps>;
  }
  return null;
}

function getStartViewTransition(): StartViewTransitionFn | null {
  if (typeof document === "undefined") {
    return null;
  }
  const fn = (document as unknown as { startViewTransition?: unknown })
    .startViewTransition;
  return typeof fn === "function"
    ? (fn.bind(document) as StartViewTransitionFn)
    : null;
}

/**
 * Safe `<ViewTransition>` wrapper that delegates to React's experimental
 * `<ViewTransition>` when both React and `document.startViewTransition` are
 * available, and cleanly renders `<>{children}</>` otherwise.
 */
export function ViewTransition(props: ViewTransitionProps) {
  const NativeViewTransition = getNativeReactViewTransition();
  if (NativeViewTransition && getStartViewTransition() !== null) {
    return <NativeViewTransition {...props} />;
  }
  return <>{props.children}</>;
}

/**
 * Safe helper around `document.startViewTransition()` that falls back to
 * executing `callback()` directly when unsupported.
 */
export async function startViewTransition(
  callback: () => void | Promise<void>
): Promise<void> {
  const start = getStartViewTransition();
  if (start) {
    let callbackFailed = false;
    let callbackError: unknown;
    const wrappedCallback = async () => {
      try {
        await callback();
      } catch (err) {
        callbackFailed = true;
        callbackError = err;
        throw err;
      }
    };

    const transition = start(wrappedCallback);

    if (transition.updateCallbackDone) {
      await transition.updateCallbackDone;
    }

    try {
      await transition.finished;
    } catch (err) {
      if (callbackFailed) {
        throw callbackError;
      }
      // If updateCallbackDone was not provided, surface callback errors directly;
      // otherwise ignore animation-only cancellation rejections (e.g. skipped transition).
      if (!transition.updateCallbackDone) {
        throw err;
      }
    }

    if (callbackFailed) {
      throw callbackError;
    }
    return;
  }

  await callback();
}

export default ViewTransition;
