import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import PublicInvitationPage from "../../app/i/[publicCredential]/page";
import { GET as throttledRoute } from "../../app/i/[publicCredential]/terlalu-banyak/route";

vi.mock("next/headers", () => ({ headers: async () => new Headers() }));

const link = "guest-1abcdefgh";

beforeEach(() => {
  vi.stubEnv("INVITATION_API_BASE_URL", "http://api.test");
  vi.stubGlobal(
    "fetch",
    vi.fn(async () =>
      Response.json(
        { error: { code: "TOO_MANY_REQUESTS", details: null } },
        { status: 429 },
      ),
    ),
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("throttled guest", () => {
  it("is sent to the 429 page instead of the generic error page", async () => {
    await expect(
      PublicInvitationPage({
        params: Promise.resolve({ publicCredential: link }),
      }),
    ).rejects.toMatchObject({
      digest: expect.stringContaining(`/i/${link}/terlalu-banyak`),
    });
  });

  it("gets a 429 with a clear Indonesian message and a way back", async () => {
    const response = await throttledRoute(new Request("http://web.test"), {
      params: Promise.resolve({ publicCredential: link }),
    });
    expect(response.status).toBe(429);
    expect(response.headers.get("content-type")).toContain("text/html");
    const html = await response.text();
    expect(html).toContain(
      "Terlalu banyak percobaan. Coba lagi beberapa menit lagi.",
    );
    expect(html).toContain(`href="/i/${link}"`);
  });

  it("never echoes a malformed link back into the page", async () => {
    const response = await throttledRoute(new Request("http://web.test"), {
      params: Promise.resolve({ publicCredential: '"><script>x</script>' }),
    });
    expect(response.status).toBe(429);
    expect(await response.text()).not.toContain("<script>");
  });
});
