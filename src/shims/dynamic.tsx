import React, {
  Suspense,
  lazy,
  useEffect,
  useState,
  type ComponentType,
  type ReactNode,
} from "react";

export interface DynamicOptionsLoadingProps {
  error?: Error | null;
  isLoading?: boolean;
  pastDelay?: boolean;
  retry?: () => void;
  timedOut?: boolean;
}

export type LoaderComponent<P = Record<string, never>> = Promise<
  ComponentType<P> | { default: ComponentType<P> }
>;

export type Loader<P = Record<string, never>> =
  | (() => LoaderComponent<P>)
  | LoaderComponent<P>;

export interface DynamicOptions<P = Record<string, never>> {
  loading?: (loadingProps: DynamicOptionsLoadingProps) => ReactNode;
  ssr?: boolean;
  suspense?: boolean;
  loader?: Loader<P>;
}

function isPromiseLike<T>(value: unknown): value is PromiseLike<T> {
  return (
    (typeof value === "object" || typeof value === "function") &&
    value !== null &&
    "then" in value &&
    typeof (value as { then?: unknown }).then === "function"
  );
}

export function dynamic<P extends object = Record<string, never>>(
  dynamicOptions: Loader<P>,
  options?: DynamicOptions<P>
): ComponentType<P>;
export function dynamic<P extends object = Record<string, never>>(
  dynamicOptions: DynamicOptions<P> & { loader: Loader<P> },
  options?: DynamicOptions<P>
): ComponentType<P>;
export function dynamic<P extends object = Record<string, never>>(
  dynamicOptions: Loader<P> | DynamicOptions<P>,
  options?: DynamicOptions<P>
): ComponentType<P> {
  const isLoaderArg =
    typeof dynamicOptions === "function" || isPromiseLike(dynamicOptions);

  const mergedOptions: DynamicOptions<P> = isLoaderArg
    ? (options ?? {})
    : { ...dynamicOptions, ...options };

  const resolvedLoader: Loader<P> | undefined =
    mergedOptions.loader !== undefined
      ? mergedOptions.loader
      : isLoaderArg
        ? (dynamicOptions as Loader<P>)
        : undefined;

  if (
    resolvedLoader === undefined ||
    (typeof resolvedLoader !== "function" && !isPromiseLike(resolvedLoader))
  ) {
    throw new TypeError(
      "next/dynamic requires a loader function or Promise in either the first argument or options.loader."
    );
  }

  const loaderFn: () => LoaderComponent<P> =
    typeof resolvedLoader === "function"
      ? resolvedLoader
      : () => resolvedLoader as LoaderComponent<P>;

  const Loading = mergedOptions.loading;
  const ssr = mergedOptions.ssr ?? true;

  const LazyComponent = lazy<ComponentType<P>>(async () => {
    const resolved = await loaderFn();
    if (
      resolved &&
      typeof resolved === "object" &&
      "default" in resolved &&
      resolved.default
    ) {
      return resolved as { default: ComponentType<P> };
    }
    return { default: resolved as ComponentType<P> };
  });

  function DynamicComponent(props: P) {
    const [mounted, setMounted] = useState(ssr);

    useEffect(() => {
      if (!ssr) {
        setMounted(true);
      }
    }, []);

    const fallback = Loading ? <Loading isLoading={true} /> : null;

    if (!mounted) {
      return <>{fallback}</>;
    }

    return (
      <Suspense fallback={fallback}>
        <LazyComponent {...props} />
      </Suspense>
    );
  }

  DynamicComponent.displayName = "NextDynamic";
  return DynamicComponent;
}

export default dynamic;
