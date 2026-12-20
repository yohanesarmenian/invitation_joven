import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, expect, it, vi } from "vitest";
const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock("../src/auth/server-session", () => ({ getServerSession: session }));
vi.mock("next/navigation", () => ({
  usePathname: () => "/",
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ replace: vi.fn() }),
  redirect: (path: string) => {
    throw new Error(`redirect:${path}`);
  },
}));
import ProtectedLayout from "../app/(protected)/layout";
import DashboardPage from "../app/(protected)/page";
import PasswordPage from "../app/account/password/page";
import CheckinPage from "../app/checkin/page";
import LoginPage from "../app/login/page";
import { LoginForm } from "../components/login-form";
import { auth } from "./fixtures";
import EventContentPage from "../app/(protected)/event-content/page";
const staffAuth = {
  ...auth,
  user: {
    ...auth.user,
    id: "synthetic-checkin-staff",
    email: "staff@example.com",
    role: "CHECKIN_STAFF" as const,
    roles: ["CHECKIN_STAFF" as const],
    isPrimaryOwner: false,
  },
};
const changeRequiredAuth = {
  ...staffAuth,
  user: { ...staffAuth.user, mustChangePassword: true },
};
const eventPageParams = { searchParams: Promise.resolve({}) };
beforeEach(() => session.mockReset());
it("renders event-material controls only for an OWNER session", async () => {
  session.mockResolvedValue({ kind: "authenticated", auth });
  const html = renderToStaticMarkup(await EventContentPage(eventPageParams));
  expect(html).toContain("Materi Acara");
  expect(html).toContain('aria-label="Penyunting materi acara"');
});
it("denies staff and unauthenticated access before event-material content renders", async () => {
  session.mockResolvedValue({ kind: "authenticated", auth: staffAuth });
  await expect(EventContentPage(eventPageParams)).rejects.toThrow(
    "redirect:/checkin",
  );
  session.mockResolvedValue({ kind: "unauthenticated" });
  await expect(EventContentPage(eventPageParams)).rejects.toThrow(
    "redirect:/login?session=ended",
  );
});
it("renders semantic login controls and accessible session notice", () => {
  const html = renderToStaticMarkup(<LoginForm sessionEnded />);
  expect(html).toContain('for="email"');
  expect(html).toContain('for="password"');
  expect(html).toContain('type="password"');
  expect(html).toContain('autoComplete="current-password"');
  expect(html).toContain('autoComplete="username"');
  expect(html).toContain('role="status"');
  expect(html).toContain('method="post"');
  expect(html).toContain('action="/api/admin/auth/login"');
  expect(html).toContain("Anda perlu masuk lagi.");
});
it("keeps login controls disabled until hydration attaches the JSON submit handler", () => {
  // A pre-hydration native POST would reach the JSON-only API and show a raw error page.
  const html = renderToStaticMarkup(<LoginForm />);
  expect(html).toMatch(/<input[^>]*id="email"[^>]*disabled=""/);
  expect(html).toMatch(/<input[^>]*id="password"[^>]*disabled=""/);
  expect(html).toMatch(/<button [^>]*role="checkbox"[^>]*disabled=""/);
  expect(html).toMatch(/<button [^>]*type="submit" disabled=""/);
});
it("server renders OWNER shell and content", async () => {
  session.mockResolvedValue({ kind: "authenticated", auth });
  const html = renderToStaticMarkup(
    await ProtectedLayout({ children: <p>Protected child</p> }),
  );
  expect(html).toContain("owner@example.com");
  expect(html).toContain("Menu akun");
  expect(html).toContain("Protected child");
  expect(html).not.toContain("synthetic-owner");
});
it("redirects before rendering unauthenticated content", async () => {
  session.mockResolvedValue({ kind: "unauthenticated" });
  await expect(
    ProtectedLayout({ children: <p>Protected child</p> }),
  ).rejects.toThrow("redirect:/login?session=ended");
});
it("redirects check-in staff before rendering OWNER protected content", async () => {
  session.mockResolvedValue({ kind: "authenticated", auth: staffAuth });
  await expect(
    ProtectedLayout({ children: <p>OWNER-only child</p> }),
  ).rejects.toThrow("redirect:/checkin");
});
it("redirects forced password-change sessions before rendering protected content", async () => {
  session.mockResolvedValue({
    kind: "authenticated",
    auth: changeRequiredAuth,
  });
  await expect(
    ProtectedLayout({ children: <p>OWNER-only child</p> }),
  ).rejects.toThrow("redirect:/account/password");
});
it.each(["unavailable", "forbidden"])(
  "never renders shell on %s session",
  async (kind) => {
    session.mockResolvedValue({ kind });
    const html = renderToStaticMarkup(
      await ProtectedLayout({ children: <p>Protected child</p> }),
    );
    expect(html).not.toContain("Protected child");
    expect(html).not.toContain("Menu akun");
    expect(html).toContain("Akses tidak tersedia");
  },
);
it("authenticated login page redirects server-side", async () => {
  session.mockResolvedValue({ kind: "authenticated", auth });
  await expect(
    LoginPage({ searchParams: Promise.resolve({}) }),
  ).rejects.toThrow("redirect:/");
});
it("public login renders without a session", async () => {
  session.mockResolvedValue({ kind: "unauthenticated" });
  expect(
    renderToStaticMarkup(
      await LoginPage({ searchParams: Promise.resolve({ session: "ended" }) }),
    ),
  ).toContain("Anda perlu masuk lagi.");
});
it("login page follows login-03: the logo sits above one card, centred across and anchored from the top", async () => {
  session.mockResolvedValue({ kind: "unauthenticated" });
  const html = renderToStaticMarkup(
    await LoginPage({ searchParams: Promise.resolve({}) }),
  );
  // A top anchor keeps the card still when an error line appears (UX audit A1-09).
  expect(html).toMatch(/^<main[^>]*items-center[^>]*pt-\[15vh\]/);
  expect(html).not.toMatch(/^<main[^>]*justify-center/);
  expect(html.match(/data-slot="card"/g)).toHaveLength(1);
  const logo = html.indexOf("heyjo.");
  expect(logo).toBeGreaterThan(-1);
  expect(logo).toBeLessThan(html.indexOf('data-slot="card"'));
  expect(html).toMatch(/data-slot="card-header"[^>]*text-center/);
});
it("check-in route renders the neutral no-access page without OWNER navigation", async () => {
  session.mockResolvedValue({ kind: "authenticated", auth: staffAuth });
  const html = renderToStaticMarkup(await CheckinPage());
  expect(html).toContain("Minta akses kepada pemilik undangan.");
  expect(html).not.toMatch(/check-in/i);
  expect(html).not.toContain("Select an event");
  expect(html).not.toContain("Validate QR");
  expect(html).toContain("staff@example.com");
  expect(html).toContain("Keluar");
  expect(html).not.toContain("Wedding Invitation");
  expect(html).not.toContain("Dashboard");
  expect(html).not.toContain("Undangan");
});
it("retired check-in route sends OWNER to the dashboard", async () => {
  session.mockResolvedValue({ kind: "authenticated", auth });
  await expect(CheckinPage()).rejects.toThrow("redirect:/");
});
it("check-in route does not bypass forced password change", async () => {
  session.mockResolvedValue({
    kind: "authenticated",
    auth: changeRequiredAuth,
  });
  await expect(CheckinPage()).rejects.toThrow("redirect:/account/password");
});
it("password-change route renders for forced staff sessions without OWNER shell", async () => {
  session.mockResolvedValue({
    kind: "authenticated",
    auth: changeRequiredAuth,
  });
  const html = renderToStaticMarkup(await PasswordPage());
  expect(html).toContain("Ubah Kata Sandi");
  expect(html).toContain("Kata sandi saat ini");
  expect(html).toContain("Kata sandi baru");
  expect(html).not.toContain("Dashboard");
  expect(html).not.toContain("Undangan");
});

it("page renders only after its own session check", async () => {
  session.mockResolvedValue({ kind: "authenticated", auth });
  expect(renderToStaticMarkup(await DashboardPage())).toContain("Dashboard");
});
