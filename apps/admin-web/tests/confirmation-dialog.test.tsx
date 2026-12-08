import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { ConfirmationDialog } from "../components/confirmation-dialog";

const render = (destructive?: boolean) =>
  renderToStaticMarkup(
    <ConfirmationDialog
      confirmLabel="Hapus undangan permanen"
      describedBy="d"
      destructive={destructive}
      heading="Hapus undangan?"
      id="h"
      onCancel={() => {}}
      onConfirm={() => {}}
      pending={false}
    >
      <p>Tindakan ini tidak dapat dibatalkan.</p>
    </ConfirmationDialog>,
  );

it("marks the confirm action as destructive only when asked", () => {
  expect(render(true)).toMatch(
    /data-variant="destructive"[^>]*>Hapus undangan permanen<\/button>/,
  );
  expect(render()).toMatch(
    /data-variant="default"[^>]*>Hapus undangan permanen<\/button>/,
  );
});
