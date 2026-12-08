import { describe, expect, it, vi } from "vitest";
const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock("../src/auth/server-session", () => ({ getServerSession: session }));
vi.mock("next/navigation", () => ({
  redirect: (path: string) => {
    throw new Error(`redirect:${path}`);
  },
  useRouter: () => ({ replace: vi.fn() }),
}));
import ReceptionPage from "../app/reception/page";
import ProtectedLayout from "../app/(protected)/layout";
import { auth } from "./fixtures";
import { readAuth } from "../src/auth/auth-state";
import { accountHome } from "../src/auth/navigation";

describe("Reception role and projection boundaries", () => {
  it("routes Guest Managers to their operational workspace and never accepts an arbitrary role", () => {
    expect(accountHome("GUEST_MANAGER")).toBe("/reception");
    expect(accountHome("CHECKIN_STAFF")).toBe("/checkin");
    expect(accountHome("OWNER")).toBe("/");
    expect(
      readAuth({ ...auth, user: { ...auth.user, role: "GUEST_MANAGER" } })?.user
        .role,
    ).toBe("GUEST_MANAGER");
    expect(
      readAuth({
        ...auth,
        user: { ...auth.user, role: "SELF_APPOINTED_OWNER" },
      }),
    ).toBeNull();
  });
  it("guards the server reception route and OWNER shell independently", async () => {
    session.mockResolvedValue({ kind: "unauthenticated" });
    await expect(ReceptionPage()).rejects.toThrow(
      "redirect:/login?session=ended",
    );
    session.mockResolvedValue({
      kind: "authenticated",
      auth: {
        ...auth,
        user: { ...auth.user, role: "GUEST_MANAGER", mustChangePassword: true },
      },
    });
    await expect(ReceptionPage()).rejects.toThrow("redirect:/account/password");
    session.mockResolvedValue({
      kind: "authenticated",
      auth: {
        ...auth,
        user: {
          ...auth.user,
          role: "CHECKIN_STAFF",
          mustChangePassword: false,
        },
      },
    });
    await expect(ReceptionPage()).resolves.not.toBeNull();
    session.mockResolvedValue({
      kind: "authenticated",
      auth: {
        ...auth,
        user: {
          ...auth.user,
          role: "GUEST_MANAGER",
          mustChangePassword: false,
        },
      },
    });
    await expect(
      ProtectedLayout({ children: <p>OWNER private data</p> }),
    ).rejects.toThrow("redirect:/reception");
    await expect(ReceptionPage()).resolves.not.toBeNull();
  });
});
