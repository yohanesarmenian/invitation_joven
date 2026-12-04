import type { RefObject } from "react";
import type { WishDraft, WishNameMode } from "../../src/messages/state";

export function WishNameFields({
  draft,
  invitationName,
  onChange,
  invalid,
  author,
}: {
  draft: WishDraft;
  invitationName: string;
  onChange: (draft: WishDraft) => void;
  invalid: boolean;
  author: RefObject<HTMLInputElement | null>;
}) {
  return (
    <fieldset className="wish-names">
      <legend>Tampilkan nama sebagai</legend>
      {(["INVITATION", "CUSTOM", "ANONYMOUS"] as WishNameMode[]).map((mode) => (
        <div
          key={mode}
          className={
            mode === "CUSTOM" && draft.nameMode === mode
              ? "wish-selected"
              : undefined
          }
        >
          <label>
            <input
              type="radio"
              name="wish-name-mode"
              aria-describedby={
                mode === "INVITATION"
                  ? "wish-invitation-name"
                  : mode === "ANONYMOUS" && draft.nameMode === mode
                    ? "wish-anonymous-help"
                    : undefined
              }
              checked={draft.nameMode === mode}
              onChange={() => onChange({ ...draft, nameMode: mode })}
            />
            {mode === "INVITATION"
              ? "Nama undangan"
              : mode === "CUSTOM"
                ? "Nama lain"
                : "Tanpa nama"}
          </label>
          {mode === "INVITATION" && (
            <small id="wish-invitation-name">{invitationName}</small>
          )}
          {mode === "CUSTOM" && draft.nameMode === mode && (
            <div className="wish-custom">
              <label htmlFor="wish-author">Nama yang akan ditampilkan</label>
              <input
                id="wish-author"
                ref={author}
                aria-invalid={invalid}
                aria-describedby={
                  invalid
                    ? "wish-author-help wish-feedback"
                    : "wish-author-help"
                }
                required
                value={draft.authorName}
                onChange={(e) => {
                  onChange({
                    ...draft,
                    authorName: e.target.value,
                  });
                }}
              />
              <small id="wish-author-help">
                Nama ini akan terlihat oleh tamu lain.
              </small>
            </div>
          )}
          {mode === "ANONYMOUS" && draft.nameMode === mode && (
            <small id="wish-anonymous-help">
              Nama kamu tidak akan ditampilkan di galeri. Pengelola undangan
              tetap dapat mengetahui asal ucapan.
            </small>
          )}
        </div>
      ))}
    </fieldset>
  );
}
