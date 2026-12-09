import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
vi.mock("next/navigation", () => ({
  usePathname: () => "/invitations/new",
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));
import { CreateInvitationForm } from "../components/create-invitation-form";
import { events } from "./invitation-fixtures";

const steps = (html: string) =>
  [...html.matchAll(/data-testid="create-step"[^>]*>([^<]+)</g)].map(
    (m) => m[1],
  );

it("numbers the session picker as the first step when several sessions exist", () => {
  const html = renderToStaticMarkup(
    <CreateInvitationForm events={events} csrfToken="c" />,
  );
  expect(steps(html)).toEqual([
    "01 / Acara",
    "02 / Tamu",
    "03 / Undangan",
    "04 / Periksa",
  ]);
});

it("keeps three steps when the single session is included automatically", () => {
  const html = renderToStaticMarkup(
    <CreateInvitationForm events={events.slice(0, 1)} csrfToken="c" />,
  );
  expect(steps(html)).toEqual(["01 / Tamu", "02 / Undangan", "03 / Periksa"]);
});

it("marks unfilled review values as placeholders, not data", () => {
  const html = renderToStaticMarkup(
    <CreateInvitationForm events={events} csrfToken="c" />,
  );
  for (const hint of ["Masukkan nama tamu", "Pilih minimal satu acara"])
    expect(html).toMatch(
      new RegExp(
        `<span data-testid="create-summary-empty"[^>]*>${hint}</span>`,
      ),
    );
});
