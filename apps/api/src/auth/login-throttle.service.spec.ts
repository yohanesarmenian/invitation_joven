import { describe, expect, it } from "vitest";
import { clientAddress } from "../common/client-address.js";
import { LoginThrottleService } from "./login-throttle.service.js";

describe("LoginThrottleService", () => {
  let currentTime = new Date("2026-09-30T00:00:00.000Z");

  function service() {
    return new LoginThrottleService(() => currentTime);
  }

  it("rejects the eleventh failed attempt for one normalized email", () => {
    const throttle = service();

    for (let i = 0; i < 10; i += 1) {
      expect(() => throttle.assertAllowed("owner@example.com")).not.toThrow();
      throttle.recordFailure("owner@example.com");
    }

    expect(() => throttle.assertAllowed("owner@example.com")).toThrow(
      expect.objectContaining({ name: "HttpException" }),
    );
  });

  it("rejects after the process-wide failure threshold and resets after the window", () => {
    const throttle = service();

    for (let i = 0; i < 100; i += 1) {
      throttle.recordFailure(`unknown-${i}@example.com`);
    }

    expect(() => throttle.assertAllowed("new@example.com")).toThrow();
    currentTime = new Date(currentTime.getTime() + 15 * 60 * 1000 + 1);
    expect(() => throttle.assertAllowed("new@example.com")).not.toThrow();
  });

  it("successful login clears only the email failure bucket", () => {
    const throttle = service();

    throttle.recordFailure("owner@example.com");
    throttle.recordFailure("other@example.com");
    throttle.recordSuccess("owner@example.com");

    expect(() => throttle.assertAllowed("owner@example.com")).not.toThrow();
    expect(() => throttle.assertAllowed("other@example.com")).not.toThrow();
  });

  it("reserves the last available attempt for this email until verification settles", async () => {
    const throttle = service();
    const email = "guest@example.test";
    for (let i = 0; i < 9; i += 1) throttle.recordFailure(email);
    let finish!: () => void;
    const work = new Promise<void>((resolve) => {
      finish = resolve;
    });
    const verifying = throttle.withAttempt(email, () => work);
    await expect(
      throttle.withAttempt(email, async () => true),
    ).rejects.toThrow();
    await expect(
      throttle.withAttempt("other@example.test", async () => true),
    ).resolves.toBe(true);
    finish();
    await verifying;
    await expect(
      throttle.withAttempt(email, async () => {
        throw new Error("storage unavailable");
      }),
    ).rejects.toThrow("storage unavailable");
    await expect(throttle.withAttempt(email, async () => true)).resolves.toBe(
      true,
    );
  });

  it("rejects one client after twenty failures spread across emails", () => {
    const throttle = service();

    for (let i = 0; i < 20; i += 1) {
      throttle.recordFailure(`spray-${i}@example.com`, "203.0.113.7");
    }

    expect(() =>
      throttle.assertAllowed("owner@example.com", "203.0.113.7"),
    ).toThrow(expect.objectContaining({ name: "HttpException" }));
    expect(() =>
      throttle.assertAllowed("owner@example.com", "198.51.100.2"),
    ).not.toThrow();
  });

  it("successful login clears the client bucket so staff sharing one network keep signing in", () => {
    const throttle = service();
    const venue = "203.0.113.7";

    for (let i = 0; i < 19; i += 1) {
      throttle.recordFailure(`staff-${i}@example.com`, venue);
    }
    throttle.recordSuccess("staff-0@example.com", venue);
    for (let i = 0; i < 19; i += 1) {
      throttle.recordFailure(`staff-${i}@example.com`, venue);
    }

    expect(() =>
      throttle.assertAllowed("staff-0@example.com", venue),
    ).not.toThrow();
  });

  it("successful login keeps other emails' failure buckets", () => {
    const throttle = service();
    const venue = "203.0.113.7";

    for (let i = 0; i < 10; i += 1) {
      throttle.recordFailure("target@example.com", venue);
    }
    throttle.recordSuccess("attacker@example.com", venue);

    expect(() =>
      throttle.assertAllowed("target@example.com", venue),
    ).toThrow();
  });
});

describe("login client key behind Cloudflare", () => {
  it("locks out only the guessing admin, not others on the same edge", () => {
    const throttle = new LoginThrottleService(() => new Date("2026-12-09T00:00:00Z"));
    const viaEdge = (visitor: string) =>
      clientAddress(
        { "x-forwarded-for": "172.70.12.34", "cf-connecting-ip": visitor },
        "10.0.1.5",
      );
    for (let i = 0; i < 20; i += 1) {
      throttle.recordFailure(`guess-${i}@example.com`, viaEdge("203.0.113.66"));
    }

    expect(() =>
      throttle.assertAllowed("x@example.com", viaEdge("203.0.113.66")),
    ).toThrow();
    expect(() =>
      throttle.assertAllowed("owner@example.com", viaEdge("198.51.100.7")),
    ).not.toThrow();
  });
});
