// Server reads fall back to "unavailable"; log only the cause so operators can tell an outage from a bug.
export function logReadFailure(read: string, error: unknown): void {
  const cause = error instanceof Error ? `${error.name}: ${error.message}` : "unknown error";
  console.error(`[admin-web] ${read} read failed: ${cause}`);
}
