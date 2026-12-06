import React, { createRef } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { NextCompatProvider, resetNextCompatConfig } from "../index";
import Image, { getImageProps } from "../shims/image";

describe("next/image shim", () => {
  afterEach(() => {
    cleanup();
    resetNextCompatConfig();
  });

  it("renders standard images, StaticImport objects, and strips Next-only DOM props", () => {
    const ref = createRef<HTMLImageElement>();
    const onLoad = vi.fn();
    const onLoadingComplete = vi.fn();

    render(
      <Image
        ref={ref}
        src={{
          default: {
            src: "/img/hero.webp",
            width: 800,
            height: 600,
            blurDataURL: "data:image/png;base64,AAA",
          },
        }}
        alt="Hero"
        priority
        quality={85}
        placeholder="blur"
        sizes="(max-width: 768px) 100vw, 800px"
        onLoad={onLoad}
        onLoadingComplete={onLoadingComplete}
      />
    );

    const img = screen.getByAltText("Hero") as HTMLImageElement;
    expect(ref.current).toBe(img);
    expect(img.getAttribute("src")).toBe("/img/hero.webp");
    expect(img.getAttribute("width")).toBe("800");
    expect(img.getAttribute("height")).toBe("600");
    expect(img.getAttribute("loading")).toBe("eager");
    expect(img.getAttribute("fetchpriority")).toBe("high");
    expect(img.getAttribute("sizes")).toBe("(max-width: 768px) 100vw, 800px");

    // Next-only props must NOT appear as DOM attributes
    expect(img.hasAttribute("priority")).toBe(false);
    expect(img.hasAttribute("quality")).toBe(false);
    expect(img.hasAttribute("placeholder")).toBe(false);
    expect(img.hasAttribute("blurdataurl")).toBe(false);
    expect(img.hasAttribute("fill")).toBe(false);

    // Blur background is present prior to load and cleared on load
    expect(img.style.backgroundImage).toContain("data:image/png;base64,AAA");
    fireEvent.load(img);
    expect(onLoad).toHaveBeenCalledTimes(1);
    expect(onLoadingComplete).toHaveBeenCalledWith(img);
    expect(img.style.backgroundImage).toBe("");
  });

  it("supports fill layout without leaking width/height attributes", () => {
    render(
      <Image
        src="/img/cover.jpg"
        alt="Cover"
        fill
        className="object-cover rounded-lg"
        style={{ opacity: 0.9 }}
      />
    );

    const img = screen.getByAltText("Cover") as HTMLImageElement;
    expect(img.hasAttribute("width")).toBe(false);
    expect(img.hasAttribute("height")).toBe(false);
    expect(img.style.position).toBe("absolute");
    expect(img.style.width).toBe("100%");
    expect(img.style.height).toBe("100%");
    expect(img.style.opacity).toBe("0.9");
    expect(img.className).toBe("object-cover rounded-lg");
    expect(img.getAttribute("loading")).toBe("lazy");
  });

  it("applies per-image loader, configured global imageLoader, unoptimized bypass, and overrideSrc", () => {
    const configLoader = vi.fn(
      ({ src, width, quality }) =>
        `https://cdn.example.com/resize?url=${encodeURIComponent(src)}&w=${width}&q=${quality ?? 75}`
    );
    const localLoader = vi.fn(({ src, width }) => `https://local.cdn${src}?w=${width}`);

    render(
      <NextCompatProvider imageLoader={configLoader}>
        <Image src="/a.png" alt="ConfigLoaded" width={400} height={300} quality={90} />
        <Image src="/b.png" alt="LocalLoaded" width={200} height={200} loader={localLoader} />
        <Image src="/c.png" alt="Unoptimized" width={300} height={200} unoptimized />
        <Image
          src="/d.png"
          alt="Overridden"
          width={300}
          height={200}
          overrideSrc="https://override.example.com/d.png"
        />
      </NextCompatProvider>
    );

    expect(screen.getByAltText("ConfigLoaded").getAttribute("src")).toBe(
      "https://cdn.example.com/resize?url=%2Fa.png&w=400&q=90"
    );
    expect(screen.getByAltText("LocalLoaded").getAttribute("src")).toBe(
      "https://local.cdn/b.png?w=200"
    );
    expect(screen.getByAltText("Unoptimized").getAttribute("src")).toBe("/c.png");
    expect(screen.getByAltText("Overridden").getAttribute("src")).toBe(
      "https://override.example.com/d.png"
    );
  });

  it("supports getImageProps helper", () => {
    const { props } = getImageProps({
      src: "/thumb.jpg",
      alt: "Thumb",
      width: 320,
      height: 180,
      loader: ({ src, width }) => `${src}?w=${width}`,
    });

    expect(props.src).toBe("/thumb.jpg?w=320");
    expect(props.width).toBe(320);
    expect(props.height).toBe(180);
    expect(props.loading).toBe("lazy");
  });
});
