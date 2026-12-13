import React, { forwardRef, useState } from "react";

import { useNextCompatConfig } from "../config";
import type { ImageLoader, ImageLoaderProps } from "../types";

export type { ImageLoader, ImageLoaderProps };

export interface StaticImageData {
  src: string;
  height?: number;
  width?: number;
  blurDataURL?: string;
  blurWidth?: number;
  blurHeight?: number;
}

export interface StaticRequire {
  default: StaticImageData;
}

export type StaticImport = StaticImageData | StaticRequire;

export type ImageProps = Omit<
  React.ImgHTMLAttributes<HTMLImageElement>,
  "src" | "width" | "height" | "loading"
> & {
  src: string | StaticImport;
  alt: string;
  width?: number | `${number}`;
  height?: number | `${number}`;
  fill?: boolean;
  loader?: ImageLoader;
  quality?: number | `${number}`;
  priority?: boolean;
  loading?: "eager" | "lazy";
  placeholder?: "blur" | "empty" | `data:image/${string}`;
  blurDataURL?: string;
  unoptimized?: boolean;
  overrideSrc?: string;
  sizes?: string;
  onLoadingComplete?: (img: HTMLImageElement) => void;
  layout?: string;
  objectFit?: React.CSSProperties["objectFit"];
  objectPosition?: React.CSSProperties["objectPosition"];
  lazyBoundary?: string;
  lazyRoot?: unknown;
};

interface ResolvedImageSource {
  url: string;
  width?: number;
  height?: number;
  blurDataURL?: string;
}

function resolveSrc(src: ImageProps["src"]): ResolvedImageSource {
  if (typeof src === "string") {
    return { url: src };
  }
  if (src && typeof src === "object") {
    if ("default" in src && src.default && typeof src.default === "object") {
      return {
        url: src.default.src,
        width: src.default.width,
        height: src.default.height,
        blurDataURL: src.default.blurDataURL,
      };
    }
    if ("src" in src) {
      return {
        url: src.src,
        width: src.width,
        height: src.height,
        blurDataURL: src.blurDataURL,
      };
    }
  }
  return { url: "" };
}

function toNumeric(value: number | `${number}` | undefined): number | undefined {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim().length > 0) {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return undefined;
}

export function getImageProps(
  props: ImageProps
): { props: React.ImgHTMLAttributes<HTMLImageElement> } {
  const {
    src,
    alt,
    width,
    height,
    fill,
    loader,
    quality,
    priority,
    loading,
    placeholder: _placeholder,
    blurDataURL: _blurDataURL,
    unoptimized,
    overrideSrc,
    sizes,
    onLoadingComplete: _onLoadingComplete,
    layout: _layout,
    objectFit,
    objectPosition,
    lazyBoundary: _lazyBoundary,
    lazyRoot: _lazyRoot,
    style,
    ...rest
  } = props;

  const resolved = resolveSrc(src);
  const numericWidth = toNumeric(width) ?? resolved.width;
  const numericQuality = toNumeric(quality);

  let finalSrc = overrideSrc ?? resolved.url;
  if (!overrideSrc && !unoptimized && loader && resolved.url) {
    finalSrc = loader({
      src: resolved.url,
      width: numericWidth ?? 1080,
      ...(numericQuality !== undefined ? { quality: numericQuality } : {}),
    });
  }

  const mergedStyle: React.CSSProperties = {
    ...(fill
      ? {
          position: "absolute" as const,
          height: "100%",
          width: "100%",
          inset: 0,
        }
      : {}),
    ...(objectFit ? { objectFit } : {}),
    ...(objectPosition ? { objectPosition } : {}),
    ...style,
  };

  return {
    props: {
      ...rest,
      src: finalSrc,
      alt: alt ?? "",
      sizes,
      loading: loading ?? (priority ? "eager" : "lazy"),
      ...(priority ? { fetchPriority: "high" as const } : {}),
      ...(!fill
        ? {
            width: width ?? resolved.width,
            height: height ?? resolved.height,
          }
        : {}),
      ...(Object.keys(mergedStyle).length > 0 ? { style: mergedStyle } : {}),
    },
  };
}

const Image = forwardRef<HTMLImageElement, ImageProps>(function Image(
  {
    src,
    alt,
    width,
    height,
    fill,
    className,
    style,
    priority,
    loading,
    placeholder,
    blurDataURL,
    quality,
    unoptimized,
    loader,
    sizes,
    overrideSrc,
    onLoadingComplete,
    onLoad,
    layout: _layout,
    objectFit,
    objectPosition,
    lazyBoundary: _lazyBoundary,
    lazyRoot: _lazyRoot,
    ...rest
  },
  ref
) {
  const config = useNextCompatConfig();
  const [loadedSrc, setLoadedSrc] = useState<string | null>(null);

  const resolved = resolveSrc(src);
  const effectiveLoader = loader ?? config.imageLoader;
  const numericWidth = toNumeric(width) ?? resolved.width;
  const numericQuality = toNumeric(quality);

  let finalSrc = overrideSrc ?? resolved.url;
  if (!overrideSrc && !unoptimized && effectiveLoader && resolved.url) {
    finalSrc = effectiveLoader({
      src: resolved.url,
      width: numericWidth ?? config.defaultImageWidth,
      ...(numericQuality !== undefined ? { quality: numericQuality } : {}),
    });
  }

  const loaded = loadedSrc === finalSrc;
  const finalLoading = loading ?? (priority ? "eager" : "lazy");

  const resolvedBlurUrl =
    placeholder === "blur"
      ? (blurDataURL ?? resolved.blurDataURL)
      : placeholder?.startsWith("data:image/")
        ? placeholder
        : undefined;

  const placeholderStyle: React.CSSProperties | undefined =
    !loaded && resolvedBlurUrl
      ? {
          backgroundSize: "cover",
          backgroundPosition: "50% 50%",
          backgroundRepeat: "no-repeat",
          backgroundImage: `url("${resolvedBlurUrl}")`,
        }
      : undefined;

  const fillStyle: React.CSSProperties | undefined = fill
    ? {
        position: "absolute",
        height: "100%",
        width: "100%",
        inset: 0,
      }
    : undefined;

  const mergedStyle: React.CSSProperties | undefined =
    fillStyle || placeholderStyle || objectFit || objectPosition || style
      ? {
          ...fillStyle,
          ...placeholderStyle,
          ...(objectFit ? { objectFit } : {}),
          ...(objectPosition ? { objectPosition } : {}),
          ...style,
        }
      : undefined;

  const handleLoad: React.ReactEventHandler<HTMLImageElement> | undefined =
    onLoad || onLoadingComplete || resolvedBlurUrl
      ? (event) => {
          if (resolvedBlurUrl) {
            setLoadedSrc(finalSrc);
          }
          onLoad?.(event);
          onLoadingComplete?.(event.currentTarget);
        }
      : undefined;

  return (
    <img
      ref={ref}
      src={finalSrc}
      alt={alt ?? ""}
      className={className}
      style={mergedStyle}
      sizes={sizes}
      loading={finalLoading}
      {...(priority ? { fetchPriority: "high" as const } : {})}
      {...(!fill
        ? {
            width: width ?? resolved.width,
            height: height ?? resolved.height,
          }
        : {})}
      onLoad={handleLoad}
      {...rest}
    />
  );
});

export default Image;
