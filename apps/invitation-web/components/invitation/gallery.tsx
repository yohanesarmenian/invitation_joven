"use client";
import Image from "next/image";
import { useContext, useEffect, useRef, useState } from "react";
import { weddingMedia } from "../../src/presentation/wedding-media";
import { InvitationContentVisible } from "./invitation-opening-context";
const frames = [
  {
    ...weddingMedia.gallery[0],
    variant: "gallery-frame-large",
    sizes:
      "(min-width: 1248px) 688px, (min-width: 700px) 58vw, calc(100vw - 48px)",
  },
  {
    ...weddingMedia.gallery[1],
    variant: "gallery-frame-small",
    sizes:
      "(min-width: 1248px) 380px, (min-width: 700px) 32vw, calc(50vw - 34px)",
  },
  {
    ...weddingMedia.gallery[2],
    variant: "gallery-frame-medium",
    sizes:
      "(min-width: 1248px) 484px, (min-width: 700px) 40vw, calc(50vw - 34px)",
  },
  {
    ...weddingMedia.gallery[3],
    variant: "gallery-frame-tall",
    sizes:
      "(min-width: 1248px) 584px, (min-width: 700px) 48vw, calc(100vw - 48px)",
  },
] as const;
export function InvitationGallery() {
  const contentVisible = useContext(InvitationContentVisible);
  const [selected, setSelected] = useState<number | null>(null),
    dialog = useRef<HTMLDialogElement>(null),
    close = useRef<HTMLButtonElement>(null);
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
      previous?.focus();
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
        {frames.map((item, index) => (
          <button
            type="button"
            key={item.src}
            className={`gallery-frame ${item.variant}`}
            aria-label={`Lihat foto pranikah ${index + 1}`}
            onClick={() => setSelected(index)}
          >
            {contentVisible && (
              <Image
                src={item.src}
                alt=""
                fill
                sizes={item.sizes}
                style={{ objectPosition: item.position }}
              />
            )}
          </button>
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
