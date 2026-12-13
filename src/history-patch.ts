const HISTORY_STATE_SYMBOL = Symbol.for(
  "@kitze/inertia-next-compat/history-patch"
);

interface HistoryPatchState {
  patched: boolean;
  patchedWindow: Window | null;
  manualInstalled: boolean;
  ownerCount: number;
  revision: number;
  listeners: Set<() => void>;
  origPushState: History["pushState"] | null;
  origReplaceState: History["replaceState"] | null;
  patchedPushState: History["pushState"] | null;
  patchedReplaceState: History["replaceState"] | null;
  deactivateWrappers: (() => void) | null;
  onPopState: (() => void) | null;
}

function getHistoryPatchState(): HistoryPatchState {
  const g = globalThis as Record<symbol, HistoryPatchState | undefined>;
  let state = g[HISTORY_STATE_SYMBOL];
  if (!state) {
    state = {
      patched: false,
      patchedWindow: null,
      manualInstalled: false,
      ownerCount: 0,
      revision: 0,
      listeners: new Set(),
      origPushState: null,
      origReplaceState: null,
      patchedPushState: null,
      patchedReplaceState: null,
      deactivateWrappers: null,
      onPopState: null,
    };
    g[HISTORY_STATE_SYMBOL] = state;
  }
  return state;
}

export function notifyHistoryListeners(): void {
  const state = getHistoryPatchState();
  state.revision += 1;
  for (const listener of state.listeners) {
    listener();
  }
}

export function getHistoryRevision(): number {
  return getHistoryPatchState().revision;
}

export function isHistoryNavigationPatched(): boolean {
  const state = getHistoryPatchState();
  return (
    state.patched &&
    typeof window !== "undefined" &&
    state.patchedWindow === window
  );
}

function ensureHistoryPatchInstalled(): void {
  if (typeof window === "undefined") {
    return;
  }

  const state = getHistoryPatchState();
  if (state.patched && state.patchedWindow === window) {
    return;
  }

  const targetWindow = window;
  const origPushState = targetWindow.history.pushState.bind(targetWindow.history);
  const origReplaceState = targetWindow.history.replaceState.bind(
    targetWindow.history
  );
  const rawPush = targetWindow.history.pushState;
  const rawReplace = targetWindow.history.replaceState;

  let active = true;

  const onPopState = () => {
    if (active) {
      notifyHistoryListeners();
    }
  };

  const patchedPushState: History["pushState"] = function patchedPushState(
    ...args: Parameters<History["pushState"]>
  ) {
    const result = origPushState(...args);
    if (active) {
      notifyHistoryListeners();
    }
    return result;
  };

  const patchedReplaceState: History["replaceState"] = function patchedReplaceState(
    ...args: Parameters<History["replaceState"]>
  ) {
    const result = origReplaceState(...args);
    if (active) {
      notifyHistoryListeners();
    }
    return result;
  };

  targetWindow.history.pushState = patchedPushState;
  targetWindow.history.replaceState = patchedReplaceState;
  targetWindow.addEventListener("popstate", onPopState);

  state.patched = true;
  state.patchedWindow = targetWindow;
  state.origPushState = rawPush;
  state.origReplaceState = rawReplace;
  state.patchedPushState = patchedPushState;
  state.patchedReplaceState = patchedReplaceState;
  state.deactivateWrappers = () => {
    active = false;
  };
  state.onPopState = onPopState;
}

/**
 * Ensures the reactive history patch is installed without acquiring an
 * ownership reference (used by adapter navigation helpers).
 */
export function ensureHistoryNavigationPatch(): void {
  ensureHistoryPatchInstalled();
}

/**
 * Acquires a reference-counted lease on the reactive history navigation patch
 * (used by `<NextCompatProvider>` and internal subscribers). Returns an
 * idempotent release function; native history methods are restored only when
 * the final owner, subscriber, and manual install have all released it, without
 * overwriting third-party wrappers installed after this package.
 */
export function acquireHistoryNavigationPatch(): () => void {
  if (typeof window === "undefined") {
    return () => {};
  }

  ensureHistoryPatchInstalled();
  const state = getHistoryPatchState();
  state.ownerCount += 1;

  let released = false;
  return () => {
    if (released) {
      return;
    }
    released = true;
    state.ownerCount = Math.max(0, state.ownerCount - 1);
    if (
      state.ownerCount === 0 &&
      !state.manualInstalled &&
      state.listeners.size === 0
    ) {
      restoreHistoryPatch(state);
    }
  };
}

/**
 * Idempotently patches `window.history.pushState` and `window.history.replaceState`
 * and listens to `popstate` so `usePathname()` and `useSearchParams()` stay
 * synchronously reactive when libraries such as `nuqs` mutate the URL without
 * triggering a full Inertia or host-router visit.
 *
 * Returns a cleanup function that releases the manual installation (restoring
 * native history methods when no active provider or subscriber leases remain).
 */
export function installHistoryNavigationPatch(): () => void {
  if (typeof window === "undefined") {
    return () => {};
  }

  ensureHistoryPatchInstalled();
  const state = getHistoryPatchState();
  state.manualInstalled = true;

  let released = false;
  return () => {
    if (released) {
      return;
    }
    released = true;
    state.manualInstalled = false;
    if (state.ownerCount === 0 && state.listeners.size === 0) {
      restoreHistoryPatch(state);
    }
  };
}

function restoreHistoryPatch(state: HistoryPatchState): void {
  if (!state.patched || !state.patchedWindow) {
    return;
  }

  const targetWindow = state.patchedWindow;
  state.deactivateWrappers?.();
  if (
    state.origPushState &&
    targetWindow.history.pushState === state.patchedPushState
  ) {
    targetWindow.history.pushState = state.origPushState;
  }
  if (
    state.origReplaceState &&
    targetWindow.history.replaceState === state.patchedReplaceState
  ) {
    targetWindow.history.replaceState = state.origReplaceState;
  }
  if (state.onPopState) {
    targetWindow.removeEventListener("popstate", state.onPopState);
  }

  state.patched = false;
  state.patchedWindow = null;
  state.origPushState = null;
  state.origReplaceState = null;
  state.patchedPushState = null;
  state.patchedReplaceState = null;
  state.deactivateWrappers = null;
  state.onPopState = null;
}

export function uninstallHistoryNavigationPatch(): void {
  const state = getHistoryPatchState();
  state.ownerCount = 0;
  state.manualInstalled = false;
  restoreHistoryPatch(state);
}

export function subscribeHistoryNavigation(listener: () => void): () => void {
  if (typeof window === "undefined") {
    return () => {};
  }
  const release = acquireHistoryNavigationPatch();
  const state = getHistoryPatchState();
  state.listeners.add(listener);
  return () => {
    state.listeners.delete(listener);
    release();
  };
}

export function getBrowserLocationHref(): string {
  if (typeof window === "undefined") {
    return "/";
  }
  return `${window.location.pathname}${window.location.search}`;
}
