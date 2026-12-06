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
export function startViewTransition(
  callback: () => void | Promise<void>
): Promise<void> {
  const start = getStartViewTransition();
  if (start) {
    const transition = start(callback);
    return transition.finished.catch(() => {});
  }
  return Promise.resolve(callback());
}

export default ViewTransition;
