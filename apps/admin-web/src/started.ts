/** Starts a server read before the session check; the component that awaits it still sees a rejection. */
export function started<T>(promise: Promise<T>) {
  promise.catch(() => {});
  return promise;
}
