"use client";
import Image from "next/image";
import { useContext, useEffect, useRef, useState } from "react";
import { weddingMedia } from "../../src/presentation/wedding-media";
import { InvitationContentVisible } from "./invitation-opening-context";

const frames = weddingMedia.gallery;
const photoPairs = [
  [0, 1],
  [2, 3],
  [4, 5],
] as const;
const portraitSizes =
  "(min-width: 944px) 273px, (min-width: 640px) calc(30.77vw - 18px), calc(30.77vw - 13px)";
const landscapeSizes =
  "(min-width: 944px) 614px, (min-width: 640px) calc(69.23vw - 40px), calc(69.23vw - 29px)";

export function InvitationGallery() {
  const contentVisible = useContext(InvitationContentVisible);
  const [selected, setSelected] = useState<number | null>(null),
    dialog = useRef<HTMLDialogElement>(null),
    close = useRef<HTMLButtonElement>(null),
    // Safari does not focus a clicked button, so activeElement cannot be trusted.
    opener = useRef<HTMLButtonElement | null>(null);
  const open = selected !== null,
    frame = selected === null ? null : frames[selected];
  useEffect(() => {
    if (!open || !dialog.current) return;
    const modal = dialog.current,
      previous =
        document.activeElement instanceof HTMLElement
          ? document.activeElement
          : null;
    modal.showModal();
    close.current?.focus();
    return () => {
      modal.close();
      (opener.current ?? previous)?.focus();
      opener.current = null;
    };
  }, [open]);
  function move(delta: number) {
    setSelected((index) =>
      index === null ? null : (index + delta + frames.length) % frames.length,
    );
  }
  return (
    <>
      <div className="gallery-mosaic">
        {photoPairs.map(([first, second]) => (
          <div
            key={first}
            className={
              frames[first].width > frames[first].height
                ? "gallery-pair gallery-pair-landscape-first"
                : "gallery-pair"
            }
          >
            {[first, second].map((index) => {
              const item = frames[index];
              const landscape = item.width > item.height;
              return (
                <button
                  type="button"
                  key={item.src}
                  className={`gallery-frame ${landscape ? "gallery-frame-landscape" : "gallery-frame-portrait"}`}
                  aria-label={`Lihat foto pranikah ${index + 1}`}
                  onClick={(event) => {
                    opener.current = event.currentTarget;
                    setSelected(index);
                  }}
                >
                  <span className="gallery-frame-image">
                    {contentVisible && (
                      <Image
                        src={item.src}
                        alt=""
                        fill
                        sizes={landscape ? landscapeSizes : portraitSizes}
                      />
                    )}
                  </span>
                </button>
              );
            })}
          </div>
        ))}
      </div>
      <dialog
        ref={dialog}
        className="gallery-dialog"
        aria-label="Penampil foto pranikah"
        onClose={() => setSelected(null)}
        onCancel={() => setSelected(null)}
        onKeyDown={(event) => {
          if (event.key === "Tab") {
            const buttons =
              dialog.current?.querySelectorAll<HTMLButtonElement>("button");
            const first = buttons?.[0],
              last = buttons?.[buttons.length - 1];
            if (event.shiftKey && document.activeElement === first) {
              event.preventDefault();
              last?.focus();
            } else if (!event.shiftKey && document.activeElement === last) {
              event.preventDefault();
              first?.focus();
            }
          }
          if (event.key === "ArrowRight") {
            event.preventDefault();
            move(1);
          }
          if (event.key === "ArrowLeft") {
            event.preventDefault();
            move(-1);
          }
        }}
      >
        {frame && (
          <div className="gallery-dialog-image">
            <Image
              key={frame.fullSrc}
              src={frame.fullSrc}
              alt={`Foto pranikah Jo dan Venta, foto ke-${selected! + 1}`}
              width={frame.width}
              height={frame.height}
              sizes="90vw"
            />
          </div>
        )}
        <div className="gallery-dialog-actions">
          <button
            ref={close}
            type="button"
            className="gallery-dialog-close"
            aria-label="Tutup galeri foto"
            onClick={() => setSelected(null)}
          >
            <span aria-hidden="true">×</span>
          </button>
          <button
            type="button"
            aria-label="Foto Sebelumnya"
            onClick={() => move(-1)}
          >
            <span aria-hidden="true">‹</span>
          </button>
          <p aria-live="polite">
            Foto {(selected ?? 0) + 1} dari {frames.length}
          </p>
          <button
            type="button"
            aria-label="Foto Berikutnya"
            onClick={() => move(1)}
          >
            <span aria-hidden="true">›</span>
          </button>
        </div>
      </dialog>
    </>
  );
}
