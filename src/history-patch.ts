const HISTORY_STATE_SYMBOL = Symbol.for(
  "@kitze/inertia-next-compat/history-patch"
);

interface HistoryPatchState {
  patched: boolean;
  patchedWindow: Window | null;
  revision: number;
  listeners: Set<() => void>;
  origPushState: History["pushState"] | null;
  origReplaceState: History["replaceState"] | null;
  onPopState: (() => void) | null;
}

function getHistoryPatchState(): HistoryPatchState {
  const g = globalThis as Record<symbol, HistoryPatchState | undefined>;
  let state = g[HISTORY_STATE_SYMBOL];
  if (!state) {
    state = {
      patched: false,
      patchedWindow: null,
      revision: 0,
      listeners: new Set(),
      origPushState: null,
      origReplaceState: null,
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

/**
 * Patches `window.history.pushState` and `window.history.replaceState` and
 * listens to `popstate` so `usePathname()` and `useSearchParams()` stay
 * synchronously reactive when libraries such as `nuqs` mutate the URL without
 * triggering a full Inertia or host-router visit.
 *
 * Idempotent: calling it multiple times installs the patch once. Returns an
 * uninstall cleanup function that restores the original history methods.
 */
export function installHistoryNavigationPatch(): () => void {
  if (typeof window === "undefined") {
    return () => {};
  }

  const state = getHistoryPatchState();
  if (state.patched && state.patchedWindow === window) {
    return uninstallHistoryNavigationPatch;
  }

  const targetWindow = window;
  const origPushState = targetWindow.history.pushState.bind(targetWindow.history);
  const origReplaceState = targetWindow.history.replaceState.bind(
    targetWindow.history
  );
  const rawPush = targetWindow.history.pushState;
  const rawReplace = targetWindow.history.replaceState;

  const onPopState = () => {
    notifyHistoryListeners();
  };

  targetWindow.history.pushState = function patchedPushState(
    ...args: Parameters<History["pushState"]>
  ) {
    const result = origPushState(...args);
    notifyHistoryListeners();
    return result;
  };

  targetWindow.history.replaceState = function patchedReplaceState(
    ...args: Parameters<History["replaceState"]>
  ) {
    const result = origReplaceState(...args);
    notifyHistoryListeners();
    return result;
  };

  targetWindow.addEventListener("popstate", onPopState);

  state.patched = true;
  state.patchedWindow = targetWindow;
  state.origPushState = rawPush;
  state.origReplaceState = rawReplace;
  state.onPopState = onPopState;

  return uninstallHistoryNavigationPatch;
}

export function uninstallHistoryNavigationPatch(): void {
  const state = getHistoryPatchState();
  if (!state.patched || !state.patchedWindow) {
    return;
  }

  const targetWindow = state.patchedWindow;
  if (state.origPushState) {
    targetWindow.history.pushState = state.origPushState;
  }
  if (state.origReplaceState) {
    targetWindow.history.replaceState = state.origReplaceState;
  }
  if (state.onPopState) {
    targetWindow.removeEventListener("popstate", state.onPopState);
  }

  state.patched = false;
  state.patchedWindow = null;
  state.origPushState = null;
  state.origReplaceState = null;
  state.onPopState = null;
}

export function subscribeHistoryNavigation(listener: () => void): () => void {
  installHistoryNavigationPatch();
  const state = getHistoryPatchState();
  state.listeners.add(listener);
  return () => {
    state.listeners.delete(listener);
  };
}

export function getBrowserLocationHref(): string {
  if (typeof window === "undefined") {
    return "/";
  }
  return `${window.location.pathname}${window.location.search}`;
}
