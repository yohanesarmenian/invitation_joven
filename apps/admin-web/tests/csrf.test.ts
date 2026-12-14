import { describe, expect, it } from "vitest";
import { latestCsrf, renewCsrf } from "../src/auth/csrf";

describe("renewed CSRF tokens", () => {
  it("maps every replaced token to the newest one", () => {
    expect(latestCsrf("a")).toBe("a");
    renewCsrf("a", "b");
    renewCsrf("b", "c");
    renewCsrf("c", "c");
    expect(latestCsrf("a")).toBe("c");
    expect(latestCsrf("b")).toBe("c");
    expect(latestCsrf("c")).toBe("c");
    expect(latestCsrf("other")).toBe("other");
  });
});
