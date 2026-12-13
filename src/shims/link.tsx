import React, { forwardRef } from "react";

import { useNextCompatConfig } from "../config";
import { isInternalHref, resolveHref } from "../href";
import type { LinkHref, NavigateOptions, UrlObject } from "../types";

export type { LinkHref, UrlObject };
export { isInternalHref, resolveHref };

export interface NextLinkNavigateEvent {
  preventDefault: () => void;
}

export type NextLinkProps = Omit<
  React.AnchorHTMLAttributes<HTMLAnchorElement>,
  "href"
> & {
  href: LinkHref;
  as?: LinkHref;
  replace?: boolean;
  scroll?: boolean;
  shallow?: boolean;
  passHref?: boolean;
  prefetch?: boolean | null;
  locale?: string | false;
  legacyBehavior?: boolean;
  preserveState?: boolean;
  preserveScroll?: boolean;
  onNavigate?: (event: NextLinkNavigateEvent) => void;
  children?: React.ReactNode;
};

export type LinkProps = NextLinkProps;

function isModifiedMouseEvent(event: React.MouseEvent): boolean {
  return (
    event.button !== 0 ||
    event.metaKey ||
    event.altKey ||
    event.ctrlKey ||
    event.shiftKey
  );
}

function composeRefs<T>(
  ...refs: Array<React.Ref<T> | undefined>
): React.RefCallback<T> {
  return (node) => {
    for (const ref of refs) {
      if (!ref) continue;
      if (typeof ref === "function") {
        ref(node);
      } else {
        (ref as React.MutableRefObject<T | null>).current = node;
      }
    }
  };
}

function getElementRef<T>(
  element: React.ReactElement
): React.Ref<T> | undefined {
  const propsRef = (element.props as { ref?: React.Ref<T> } | null)?.ref;
  if (propsRef !== undefined) {
    return propsRef;
  }
  return (element as unknown as { ref?: React.Ref<T> }).ref;
}

const Link = forwardRef<HTMLAnchorElement, NextLinkProps>(function Link(
  {
    href,
    as: _as,
    replace,
    scroll,
    shallow: _shallow,
    passHref,
    prefetch,
    locale: _locale,
    legacyBehavior,
    preserveState,
    preserveScroll,
    onNavigate,
    target,
    download,
    onClick,
    onMouseEnter,
    onFocus,
    children,
    ...rest
  },
  ref
) {
  const config = useNextCompatConfig();
  const resolvedHref = resolveHref(href);
  const internal = isInternalHref(resolvedHref, config, { target, download });
  const effectivePreserveScroll = preserveScroll ?? scroll === false;

  const navigateTo = (destination: string) => {
    const navOptions: NavigateOptions = {
      replace: Boolean(replace),
      scroll,
      preserveScroll: effectivePreserveScroll,
      ...(preserveState !== undefined ? { preserveState } : {}),
    };
    if (replace) {
      config.router.replace(destination, navOptions);
    } else {
      config.router.push(destination, navOptions);
    }
  };

  if (
    legacyBehavior &&
    React.isValidElement<React.AnchorHTMLAttributes<HTMLAnchorElement>>(
      children
    )
  ) {
    const childProps = children.props;
    const hasChildHref =
      typeof childProps.href === "string" && childProps.href.length > 0;
    const effectiveHref = hasChildHref ? childProps.href! : resolvedHref;
    const effectiveTarget = childProps.target ?? target;
    const effectiveDownload =
      childProps.download !== undefined ? childProps.download : download;
    const legacyInternal = isInternalHref(effectiveHref, config, {
      target: effectiveTarget,
      download: effectiveDownload,
    });
    const mergedHref =
      passHref || children.type === "a" ? effectiveHref : childProps.href;

    const handleLegacyClick: React.MouseEventHandler<HTMLAnchorElement> = (
      event
    ) => {
      childProps.onClick?.(event);
      onClick?.(event);
      if (
        event.defaultPrevented ||
        !legacyInternal ||
        isModifiedMouseEvent(event)
      ) {
        return;
      }
      if (onNavigate) {
        let navPrevented = false;
        onNavigate({
          preventDefault: () => {
            navPrevented = true;
          },
        });
        if (navPrevented) {
          event.preventDefault();
          return;
        }
      }
      event.preventDefault();
      navigateTo(effectiveHref);
    };

    const childRef = getElementRef<HTMLAnchorElement>(children);
    const cloneProps: React.AnchorHTMLAttributes<HTMLAnchorElement> & {
      ref?: React.Ref<HTMLAnchorElement>;
    } = {
      onClick: handleLegacyClick,
    };
    if (mergedHref !== undefined) {
      cloneProps.href = mergedHref;
    }
    if (ref || childRef) {
      cloneProps.ref = composeRefs(childRef, ref);
    }
    return React.cloneElement(children, cloneProps);
  }

  if (!internal) {
    return (
      <a
        ref={ref}
        href={resolvedHref}
        target={target}
        download={download}
        onClick={onClick}
        onMouseEnter={onMouseEnter}
        onFocus={onFocus}
        {...rest}
      >
        {children}
      </a>
    );
  }

  const AdapterLink = config.router.LinkComponent;
  if (AdapterLink) {
    const { onError: _onError, ...adapterRest } = rest;
    const handleAdapterClick:
      | React.MouseEventHandler<HTMLAnchorElement>
      | undefined =
      onClick || onNavigate
        ? (event) => {
            onClick?.(event);
            if (event.defaultPrevented || isModifiedMouseEvent(event)) {
              return;
            }
            if (onNavigate) {
              let navPrevented = false;
              onNavigate({
                preventDefault: () => {
                  navPrevented = true;
                },
              });
              if (navPrevented) {
                event.preventDefault();
              }
            }
          }
        : undefined;

    const adapterProps: Record<string, unknown> = {
      ...adapterRest,
      href: resolvedHref,
      ...(target !== undefined ? { target } : {}),
      ...(replace !== undefined ? { replace } : {}),
      ...(effectivePreserveScroll ? { preserveScroll: true } : {}),
      ...(preserveState !== undefined ? { preserveState } : {}),
      ...(prefetch === true ? { prefetch: "hover" } : {}),
      ...(handleAdapterClick ? { onClick: handleAdapterClick } : {}),
      ...(onMouseEnter ? { onMouseEnter } : {}),
      ...(onFocus ? { onFocus } : {}),
    };

    return (
      <AdapterLink ref={ref} {...adapterProps}>
        {children}
      </AdapterLink>
    );
  }

  const handleClick: React.MouseEventHandler<HTMLAnchorElement> = (event) => {
    onClick?.(event);
    if (event.defaultPrevented || isModifiedMouseEvent(event)) {
      return;
    }
    if (onNavigate) {
      let navPrevented = false;
      onNavigate({
        preventDefault: () => {
          navPrevented = true;
        },
      });
      if (navPrevented) {
        event.preventDefault();
        return;
      }
    }
    event.preventDefault();
    navigateTo(resolvedHref);
  };

  const handleMouseEnter:
    | React.MouseEventHandler<HTMLAnchorElement>
    | undefined =
    prefetch === true || onMouseEnter
      ? (event) => {
          onMouseEnter?.(event);
          if (prefetch === true) {
            config.router.prefetch?.(resolvedHref);
          }
        }
      : undefined;

  const handleFocus: React.FocusEventHandler<HTMLAnchorElement> | undefined =
    prefetch === true || onFocus
      ? (event) => {
          onFocus?.(event);
          if (prefetch === true) {
            config.router.prefetch?.(resolvedHref);
          }
        }
      : undefined;

  return (
    <a
      ref={ref}
      href={resolvedHref}
      target={target}
      download={download}
      onClick={handleClick}
      onMouseEnter={handleMouseEnter}
      onFocus={handleFocus}
      {...rest}
    >
      {children}
    </a>
  );
});

export default Link;
