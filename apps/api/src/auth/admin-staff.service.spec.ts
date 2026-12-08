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

  describe("revokes sessions in the same transaction as the account change", () => {
    const staffId = "aaaaaaaa-aaaa-4aaa-8aaa-000000000002";
    const record = {
      email: "staff@example.com",
      id: staffId,
      mustChangePassword: true,
      role: "CHECKIN_STAFF",
      status: "DISABLED",
    };
    function setup() {
      // Lazy Prisma queries: only $transaction may run them.
      const update = { query: "update" };
      const revoke = { query: "revoke" };
      const $transaction = vi.fn().mockResolvedValue([record, { count: 1 }]);
      const revokeSessionsForUser = vi.fn().mockReturnValue(revoke);
      const service = new AdminStaffService(
        {
          adminUser: {
            findUnique: vi
              .fn()
              .mockResolvedValue({ id: staffId, role: "CHECKIN_STAFF" }),
            update: vi.fn().mockReturnValue(update),
          },
          $transaction,
        } as never,
        { hashPassword: vi.fn().mockResolvedValue("hash") } as never,
        { revokeSessionsForUser } as never,
      );
      return { $transaction, revoke, revokeSessionsForUser, service, update };
    }

    it("when disabling staff", async () => {
      const { $transaction, revoke, service, update } = setup();
      const result = await service.updateStaffStatus(staffId, {
        status: "DISABLED",
      } as never);
      expect($transaction).toHaveBeenCalledWith([update, revoke]);
      expect(result.status).toBe("DISABLED");
    });

    it("but not when reactivating staff", async () => {
      const { $transaction, revokeSessionsForUser, service } = setup();
      await service.updateStaffStatus(staffId, { status: "ACTIVE" } as never);
      expect(revokeSessionsForUser).not.toHaveBeenCalled();
      expect($transaction).not.toHaveBeenCalled();
    });

    it("when resetting a staff password", async () => {
      const { $transaction, revoke, service, update } = setup();
      const result = await service.resetStaffPassword(staffId);
      expect($transaction).toHaveBeenCalledWith([update, revoke]);
      expect(result.staff.id).toBe(staffId);
    });
  });
});
