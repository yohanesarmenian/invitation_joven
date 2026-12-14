// CSRF tokens replaced by an in-place sign-in, each mapped to the newest one.
// Memory only; lets mounted pages keep their drafts instead of re-rendering for a new token.
const renewed = new Map<string, string>();

export function renewCsrf(previous: string, next: string) {
  if (previous === next) return;
  for (const stale of renewed.keys()) renewed.set(stale, next);
  renewed.set(previous, next);
}

/** The token to send: the newest one if an in-place sign-in replaced `token`. */
export function latestCsrf(token: string) {
  return renewed.get(token) ?? token;
}
