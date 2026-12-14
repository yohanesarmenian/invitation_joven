// Request header the proxy sets on a qualifying invitation page view. The page
// forwards it to the API, which records an open only when it is present.
export const INVITATION_OPEN_HEADER = "x-invitation-open";

// Link-preview fetchers of WhatsApp, Facebook/Messenger/Instagram (and iMessage,
// which sends facebookexternalhit), Telegram, Slack, Discord and Twitter/X.
// shortcut: a best-effort user-agent list, not bot detection; extend it when a
// new preview fetcher shows up in the open counts.
const LINK_PREVIEW_AGENT =
  /^WhatsApp\/|facebookexternalhit|Facebot|meta-externalfetcher|TelegramBot|Slackbot|Slack-ImgProxy|Discordbot|Twitterbot/i;

/** Whether the guest's request is a page view worth counting as an open. */
export function isGuestView(method: string, headers: Headers): boolean {
  if (method !== "GET") return false;
  // Browser prefetch and prerender (speculation rules, link hover, omnibox).
  const purpose = `${headers.get("sec-purpose") ?? ""} ${headers.get("purpose") ?? ""}`;
  if (/prefetch|prerender/i.test(purpose)) return false;
  return !LINK_PREVIEW_AGENT.test(headers.get("user-agent") ?? "");
}
