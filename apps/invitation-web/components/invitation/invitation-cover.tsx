"use client";

import Image from "next/image";
import { useRef, useState } from "react";
import { figmaAssets } from "../../src/presentation/figma-assets";
import { weddingMedia } from "../../src/presentation/wedding-media";

function EnvelopeSprig() {
  return (
    <Image
      className="envelope-pressed-sprig"
      src={figmaAssets.long_WatercolorBloomingFlowersCopy1}
      alt=""
      width={800}
      height={531}
      sizes="(min-width: 800px) 320px, 36vw"
    />
  );
}

export function ClosedEnvelopeCover({
  onOpen,
  opening = false,
  preparing = false,
  ready = true,
  onOpeningComplete,
}: {
  onOpen: () => void;
  opening?: boolean;
  preparing?: boolean;
  ready?: boolean;
  onOpeningComplete?: () => void;
}) {
  const busy = !ready || opening || preparing;
  const status = !ready
    ? "Memuat undangan…"
    : preparing
      ? "Menyiapkan undangan Anda…"
      : opening
        ? "Membuka undangan…"
        : "";

  return (
    <div
      className="invitation-closed-stage"
      data-opening={opening || undefined}
    >
      <button
        type="button"
        className="invitation-envelope-button"
        aria-label="Buka undangan"
        onClick={onOpen}
        disabled={busy}
        aria-busy={busy || undefined}
      >
        <span className="invitation-envelope" aria-hidden="true">
          <span
            className="invitation-envelope-layer invitation-envelope-layer-right"
            onTransitionEnd={(event) => {
              if (
                opening &&
                event.target === event.currentTarget &&
                event.propertyName === "transform"
              )
                onOpeningComplete?.();
            }}
          >
            <EnvelopeSprig />
          </span>
          <span className="invitation-envelope-layer invitation-envelope-layer-front">
            <EnvelopeSprig />
            <span className="envelope-fold-edge" />
            <span className="invitation-envelope-wax">
              <span>
                Y<span className="invitation-envelope-ampersand">&amp;</span>A
              </span>
            </span>
          </span>
        </span>
        <span
          className="invitation-envelope-heading"
          aria-hidden="true"
          lang="en"
        >
          A celebration of love
          <span>Jo &amp; Venta</span>
        </span>
        <span className="invitation-envelope-hint" aria-hidden="true">
          Buka undangan <span className="envelope-arrow" />
        </span>
        <span className="invitation-envelope-foot" aria-hidden="true" lang="en">
          Together with our families
        </span>
      </button>
      <p
        className="invitation-envelope-status"
        role="status"
        aria-live="polite"
      >
        {status}
      </p>
    </div>
  );
}

export function InvitationHero({
  onReady,
  fallback = false,
}: {
  onReady?: () => void;
  fallback?: boolean;
}) {
  const [heroFailed, setHeroFailed] = useState(false);
  const ready = useRef(false);
  const showFallback = heroFailed || fallback;

  function finishReady() {
    if (ready.current) return;
    ready.current = true;
    onReady?.();
  }

  return (
    <header
      className="invitation-hero"
      data-fallback={showFallback || undefined}
      aria-labelledby="invitation-hero-title"
    >
      <div className="invitation-hero-copy">
        <span className="invitation-hero-monogram" aria-hidden="true">
          Y<span>&amp;</span>A
        </span>
        <div className="invitation-hero-introduction">
          <p className="invitation-hero-kicker" lang="en">
            The Wedding of
          </p>
          <h1
            id="invitation-hero-title"
            className="invitation-hero-title"
            tabIndex={-1}
          >
            <span>Jo</span> <i>&amp;</i> <span>Venta</span>
          </h1>
          <p className="invitation-hero-message" lang="en">
            Some moments are meant
            <br />
            to be shared with you.
          </p>
        </div>
        <p className="invitation-hero-foot" lang="en">
          Together with our families
        </p>
      </div>
      <div className="invitation-hero-media" aria-hidden="true">
        {showFallback ? (
          <div className="invitation-hero-paper">
            <span className="invitation-hero-paper-monogram">
              Y<i>&amp;</i>A
            </span>
            <span lang="en">One day. Our forever.</span>
          </div>
        ) : (
          <Image
            src={weddingMedia.hero}
            alt=""
            fill
            sizes="100vw"
            loading="eager"
            fetchPriority="high"
            onLoad={async (event) => {
              const image = event.currentTarget;
              try {
                await image.decode();
              } catch {
                setHeroFailed(true);
              }
              finishReady();
            }}
            onError={() => {
              setHeroFailed(true);
              finishReady();
            }}
          />
        )}
        {showFallback ? null : <span className="invitation-hero-foreground" />}
      </div>
    </header>
  );
}
