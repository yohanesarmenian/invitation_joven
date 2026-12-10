// Server reads fall back to "unavailable"; log only the cause so operators can tell an outage from a bug.
export function logReadFailure(read: string, error: unknown): void {
  const cause =
    error instanceof Error
      ? `${error.name}: ${error.message}`
      : "unknown error";
  console.error(`[admin-web] ${read} read failed: ${cause}`);
}

/** A first-paint read: undefined on any failure, so the component fetches in the browser as before. */
export async function optionalRead<T>(
  name: string,
  request: Promise<{ data?: unknown; response: Response }>,
  guard: (value: unknown) => value is T,
): Promise<T | undefined> {
  try {
    const { data, response } = await request;
    return response.ok && guard(data) ? data : undefined;
  } catch (error) {
    logReadFailure(name, error);
    return undefined;
  }
}
