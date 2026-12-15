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

import type { AdminRole } from "../src/auth/roles";

const signedIn = (roles: AdminRole[], mustChangePassword = false) => ({
  kind: "authenticated",
  auth: {
    ...auth,
    user: {
      ...auth.user,
      role: roles[0],
      roles,
      isPrimaryOwner: false,
      mustChangePassword,
    },
  },
});

describe("Reception role and projection boundaries", () => {
  it("sends accounts without an admin area to the holding page and never accepts an arbitrary role", () => {
    expect(accountHome(["GUEST_MANAGER"])).toBe("/checkin");
    expect(accountHome(["CHECKIN_STAFF"])).toBe("/checkin");
    expect(accountHome(["INVITATION_SENDER"])).toBe("/checkin");
    expect(accountHome(["INVITATION_MANAGER", "INVITATION_SENDER"])).toBe(
      "/invitations",
    );
    expect(accountHome(["OWNER"])).toBe("/");
    expect(
      readAuth({
        ...auth,
        user: { ...auth.user, role: "GUEST_MANAGER", roles: ["GUEST_MANAGER"] },
      })?.user.roles,
    ).toEqual(["GUEST_MANAGER"]);
    expect(
      readAuth({
        ...auth,
        user: { ...auth.user, roles: ["SELF_APPOINTED_OWNER"] },
      }),
    ).toBeNull();
  });
  it("guards the server reception route and OWNER shell independently", async () => {
    session.mockResolvedValue({ kind: "unauthenticated" });
    await expect(ReceptionPage()).rejects.toThrow(
      "redirect:/login?session=ended",
    );
    session.mockResolvedValue(signedIn(["GUEST_MANAGER"], true));
    await expect(ReceptionPage()).rejects.toThrow("redirect:/account/password");
    session.mockResolvedValue(signedIn(["CHECKIN_STAFF"]));
    await expect(ReceptionPage()).resolves.not.toBeNull();
    session.mockResolvedValue(signedIn(["GUEST_MANAGER"]));
    await expect(
      ProtectedLayout({ children: <p>OWNER private data</p> }),
    ).rejects.toThrow("redirect:/checkin");
    await expect(ReceptionPage()).resolves.not.toBeNull();
  });
  it("keeps sender-only accounts out of the shell and admin areas out of the holding page", async () => {
    session.mockResolvedValue(signedIn(["INVITATION_SENDER"]));
    await expect(
      ProtectedLayout({ children: <p>OWNER private data</p> }),
    ).rejects.toThrow("redirect:/checkin");
    await expect(ReceptionPage()).resolves.not.toBeNull();
    session.mockResolvedValue(
      signedIn(["INVITATION_MANAGER", "INVITATION_SENDER"]),
    );
    await expect(ReceptionPage()).rejects.toThrow("redirect:/invitations");
    session.mockResolvedValue(signedIn(["OWNER"]));
    await expect(ReceptionPage()).rejects.toThrow("redirect:/");
  });
});
