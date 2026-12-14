import { describe, expect, it } from "vitest";
import { isGuestView } from "./guest-view";

const CHROME_ANDROID =
  "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";
const SAFARI_IOS =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1";

const view = (method: string, headers: Record<string, string>) =>
  isGuestView(method, new Headers(headers));

describe("isGuestView", () => {
  it.each([
    ["Chrome on Android", CHROME_ANDROID],
    ["Safari on iOS", SAFARI_IOS],
    // "bot" inside a phone model name must not read as a crawler.
    ["Chrome on a CUBOT phone", CHROME_ANDROID.replace("Pixel 8", "CUBOT X30")],
    ["Facebook in-app browser", `${SAFARI_IOS} [FBAN/FBIOS;FBAV/490.0]`],
    ["no user agent", ""],
  ])("counts a GET from %s", (_name, agent) => {
    expect(view("GET", { "user-agent": agent })).toBe(true);
  });

  it.each([
    ["WhatsApp Android", "WhatsApp/2.24.1.78 A"],
    ["WhatsApp iOS", "WhatsApp/2.24.1.10 i"],
    [
      "Facebook",
      "facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)",
    ],
    ["Facebot", "Facebot"],
    ["Meta fetcher", "meta-externalfetcher/1.1"],
    [
      "iMessage",
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_11_1) AppleWebKit/601.2.4 (KHTML, like Gecko) Version/9.0.1 Safari/601.2.4 facebookexternalhit/1.1 Facebot Twitterbot/1.0",
    ],
    ["Telegram", "TelegramBot (like TwitterBot)"],
    [
      "Slack unfurl",
      "Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)",
    ],
    ["Slack image proxy", "Slack-ImgProxy (+https://api.slack.com/robots)"],
    [
      "Discord",
      "Mozilla/5.0 (compatible; Discordbot/2.0; +https://discordapp.com)",
    ],
    ["Twitter/X", "Twitterbot/1.0"],
  ])("skips the %s link preview", (_name, agent) => {
    expect(view("GET", { "user-agent": agent })).toBe(false);
  });

  it.each([
    ["Sec-Purpose", "sec-purpose", "prefetch"],
    ["Sec-Purpose prerender", "sec-purpose", "prefetch;prerender"],
    ["Purpose", "purpose", "prefetch"],
  ])("skips a browser %s request", (_name, header, value) => {
    expect(view("GET", { "user-agent": CHROME_ANDROID, [header]: value })).toBe(
      false,
    );
  });

  it.each(["HEAD", "POST", "OPTIONS"])("skips %s", (method) => {
    expect(view(method, { "user-agent": CHROME_ANDROID })).toBe(false);
  });
});
