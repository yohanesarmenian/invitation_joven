import { BadRequestException } from "@nestjs/common";
import { describe, expect, it, vi } from "vitest";
import { AdminStaffService } from "./admin-staff.service.js";

describe("AdminStaffService", () => {
  it.each(["not-a-uuid", "1", "aaaaaaaa-aaaa-4aaa-8aaa"])(
    "rejects malformed staff id %s before querying Postgres",
    async (staffId) => {
      // Postgres raises on a non-UUID literal, which would surface as a 500.
      const findUnique = vi.fn();
      const service = new AdminStaffService(
        { adminUser: { findUnique } } as never,
        {} as never,
        {} as never,
      );
      await expect(
        service.updateStaffStatus(staffId, { status: "DISABLED" } as never),
      ).rejects.toBeInstanceOf(BadRequestException);
      await expect(service.resetStaffPassword(staffId)).rejects.toBeInstanceOf(
        BadRequestException,
      );
      expect(findUnique).not.toHaveBeenCalled();
    },
  );
});
