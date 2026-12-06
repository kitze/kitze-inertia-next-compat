import { useRouter } from "./navigation";

export interface ProgressBarProps {
  height?: string;
  color?: string;
  options?: Record<string, unknown>;
  shallowRouting?: boolean;
  startPosition?: number;
  delay?: number;
  stopDelay?: number;
  style?: string;
  nonce?: string;
  shouldCompareComplexProps?: boolean;
  targetPreprocessor?: (url: URL) => URL;
  disableAnchorClick?: boolean;
  disableSameURL?: boolean;
  memo?: boolean;
}

/**
 * Drop-in no-op shim for `next-nprogress-bar`'s `PagesProgressBar`.
 * When using Inertia.js, configure Inertia's built-in `progress` option in
 * `createInertiaApp` instead.
 */
export function PagesProgressBar(_props: ProgressBarProps) {
  return null;
}

/**
 * Drop-in no-op shim for `next-nprogress-bar`'s `AppProgressBar`.
 */
export function AppProgressBar(_props: ProgressBarProps) {
  return null;
}

export { useRouter };
export default PagesProgressBar;
