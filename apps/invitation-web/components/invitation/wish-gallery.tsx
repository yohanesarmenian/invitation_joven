"use client";

import { useEffect, useId, useRef, useState } from "react";
import type { WishCard } from "../../src/messages/state";

function GalleryCard({ card }: { card: WishCard }) {
  const [expanded, setExpanded] = useState(false);
  const id = useId();
  const characters = Array.from(card.message);
  const preview = characters
    .slice(0, 170)
    .join("")
    .split("\n")
    .slice(0, 4)
    .join("\n")
    .trimEnd();
  const long = preview.length < card.message.length;
  return (
    <li className="wish-card">
      <span className="wish-quote" aria-hidden="true">
        “
      </span>
      <p id={id}>{long && !expanded ? preview + "…" : card.message}</p>
      {long && (
        <button
          type="button"
          className="wish-link"
          aria-expanded={expanded}
          aria-controls={id}
          onClick={() => setExpanded(!expanded)}
        >
          {expanded ? "Tampilkan lebih sedikit" : "Baca selengkapnya"}
        </button>
      )}
      <footer>{card.authorName ?? "Tanpa nama"}</footer>
    </li>
  );
}

export function WishGallery({ cards }: { cards: WishCard[] }) {
  const list = useRef<HTMLUListElement>(null);
  const [position, setPosition] = useState({
    current: 1,
    start: true,
    end: cards.length < 2,
  });
  const id = useId();
  function measure() {
    const el = list.current;
    if (!el || !el.children.length || !el.clientWidth) return;
    const start = el.scrollLeft < 2;
    const end = el.scrollLeft + el.clientWidth >= el.scrollWidth - 2;
    const left = el.getBoundingClientRect().left + el.clientLeft;
    // The synchronous search below only visits indices within this collection.
    const cardLeft = (index: number) =>
      el.children.item(index)!.getBoundingClientRect().left;
    // The first fully visible card identifies a snapped multi-card viewport.
    // At the trailing edge the final mobile card cannot always align left.
    let low = 0;
    let high = el.children.length - 1;
    while (low < high) {
      const middle = Math.floor((low + high) / 2);
      if (cardLeft(middle) < left - 2) low = middle + 1;
      else high = middle;
    }
    let current = low + 1;
    if (!end && low > 0 && left - cardLeft(low - 1) < cardLeft(low) - left)
      current--;
    setPosition((previous) =>
      previous.current === current &&
      previous.start === start &&
      previous.end === end
        ? previous
        : { current, start, end },
    );
  }
  useEffect(() => {
    const el = list.current;
    if (!el) return;
    measure();
    window.addEventListener("resize", measure);
    let observer: ResizeObserver | undefined;
    try {
      if (typeof ResizeObserver !== "undefined") {
        observer = new ResizeObserver(measure);
        observer.observe(el);
      }
    } catch {
      // Scroll and viewport resize still update the counter.
    }
    return () => {
      window.removeEventListener("resize", measure);
      try {
        observer?.disconnect();
      } catch {
        /* Optional observer teardown. */
      }
    };
  }, [cards]);
  function move(direction: number) {
    const el = list.current;
    if (!el) return;
    const anchors = Array.from(
      el.children,
      (child) =>
        child.getBoundingClientRect().left -
        el.getBoundingClientRect().left +
        el.scrollLeft,
    );
    const next =
      direction > 0
        ? anchors.find((x) => x > el.scrollLeft + 2)
        : anchors.reverse().find((x) => x < el.scrollLeft - 2);
    el.scrollTo({
      left: next ?? (direction > 0 ? el.scrollWidth : 0),
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "instant"
        : "smooth",
    });
  }
  return (
    <div className="wish-gallery" role="region" aria-label="Galeri ucapan">
      {cards.length ? (
        <ul
          ref={list}
          id={id}
          className="wish-track"
          aria-label="Ucapan tamu"
          tabIndex={0}
          onScroll={measure}
          onKeyDown={(event) => {
            if (
              event.target !== event.currentTarget ||
              !["ArrowLeft", "ArrowRight"].includes(event.key)
            )
              return;
            event.preventDefault();
            move(event.key === "ArrowRight" ? 1 : -1);
          }}
        >
          {cards.map((card, index) => (
            <GalleryCard
              key={JSON.stringify([index, card.message, card.authorName])}
              card={card}
            />
          ))}
        </ul>
      ) : (
        <p className="wish-empty">Belum ada ucapan di galeri.</p>
      )}
      {cards.length > 1 && (
        <div className="wish-arrows">
          <button
            type="button"
            aria-label="Ucapan sebelumnya"
            aria-controls={id}
            disabled={position.start}
            onClick={() => move(-1)}
          >
            ←
          </button>
          <span className="wish-counter" aria-live="polite" aria-atomic="true">
            {`${Math.min(position.current, cards.length)} / ${cards.length}`}
          </span>
          <button
            type="button"
            aria-label="Ucapan berikutnya"
            aria-controls={id}
            disabled={position.end}
            onClick={() => move(1)}
          >
            →
          </button>
        </div>
      )}
    </div>
  );
}
