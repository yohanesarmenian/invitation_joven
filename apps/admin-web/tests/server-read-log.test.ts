import { expect, it, vi } from "vitest";
import { logReadFailure } from "../src/server-read-log";

it("logs which read failed and why, without the error object or its payload", () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  const error = Object.assign(new TypeError("fetch failed"), { body: "secret" });
  logReadFailure("getDashboard", error);
  logReadFailure("getServerSession", "boom");
  expect(log.mock.calls).toEqual([
    ["[admin-web] getDashboard read failed: TypeError: fetch failed"],
    ["[admin-web] getServerSession read failed: unknown error"],
  ]);
  log.mockRestore();
});
