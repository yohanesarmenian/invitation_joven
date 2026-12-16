import type { Page } from "@playwright/test";

/**
 * No test reaches WhatsApp: app-scheme and WhatsApp Web hand-offs are captured in the page and
 * cancelled, and any request to a WhatsApp host is aborted. Returns the captured URLs.
 */
export async function interceptWhatsApp(page: Page) {
  const opened: URL[] = [];
  const context = page.context();
  await context.exposeFunction("__whatsappHandoff", (href: string) => {
    opened.push(new URL(href));
  });
  const capture = () => {
    document.addEventListener(
      "click",
      (event) => {
        const anchor =
          event.target instanceof Element ? event.target.closest("a") : null;
        if (
          !anchor ||
          !/^(whatsapp:|https:\/\/web\.whatsapp\.com\/)/.test(anchor.href)
        )
          return;
        event.preventDefault();
        (
          window as unknown as { __whatsappHandoff(href: string): void }
        ).__whatsappHandoff(anchor.href);
      },
      true,
    );
  };
  await context.addInitScript(capture);
  // Tests may install this after the page loaded; init scripts only reach later documents.
  await page.evaluate(capture);
  await context.route(
    /^https:\/\/([a-z0-9-]+\.)*(wa\.me|whatsapp\.com)\//,
    (route) => route.abort(),
  );
  return opened;
}

/** A phone switching to the WhatsApp app and back: the tab is hidden, then visible, never unloaded. */
export async function returnFromApp(page: Page) {
  await page.evaluate(() => {
    for (const state of ["hidden", "visible"]) {
      Object.defineProperty(document, "visibilityState", {
        configurable: true,
        get: () => state,
      });
      document.dispatchEvent(new Event("visibilitychange"));
    }
    delete (document as { visibilityState?: unknown }).visibilityState;
  });
}
