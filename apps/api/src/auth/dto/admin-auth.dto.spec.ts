import { describe, expect, it } from "vitest";
import { mapAdminChangePasswordRequest } from "./admin-auth.dto.js";

describe("mapAdminChangePasswordRequest", () => {
  it("rejects a new password identical to the current password", () => {
    const same = "synthetic password value";
    expect(() =>
      mapAdminChangePasswordRequest({ currentPassword: same, newPassword: same }),
    ).toThrow(expect.objectContaining({ name: "BadRequestException" }));
  });

  it("accepts a different new password", () => {
    expect(
      mapAdminChangePasswordRequest({
        currentPassword: "synthetic password value",
        newPassword: "another synthetic password",
      }),
    ).toEqual({
      currentPassword: "synthetic password value",
      newPassword: "another synthetic password",
    });
  });
});
