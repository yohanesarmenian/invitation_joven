import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";

const extension = fileURLToPath(new URL("./extension", import.meta.url));
const ADMIN = "https://admin.heyjo.my.id";
const WEB = "https://web.whatsapp.com";
const QUEUE = `${ADMIN}/pengiriman/antrean`;
const draft = (n) =>
  `${WEB}/send?phone=6200000000${n}0&text=${encodeURIComponent(`Draf sintetis ${n} 😊`)}`;

const ADMIN_HTML = `<!doctype html><main><p data-testid="wa-fallback">WhatsApp tidak terbuka? Coba <a target="_blank" rel="noopener noreferrer" referrerpolicy="no-referrer">WhatsApp Web</a>.</p></main>`;
const WEB_HTML = `<!doctype html><title>stub</title><button onclick="fetch('/sent',{method:'POST'})">Kirim</button>`;

test("queue drafts go to one chosen WhatsApp Web tab and never send", async (t) => {
  const profile = mkdtempSync(join(tmpdir(), "heyjo-wa-tab-"));
  const context = await chromium.launchPersistentContext(profile, {
    channel: "chromium",
    headless: true,
    args: [
      `--disable-extensions-except=${extension}`,
      `--load-extension=${extension}`,
      "--host-resolver-rules=MAP * ~NOTFOUND",
    ],
  });
  t.after(async () => {
    await context.close();
    rmSync(profile, { recursive: true, force: true });
  });

  let sends = 0;
  context.on("request", (request) => {
    if (request.url().startsWith(WEB) && request.method() !== "GET") sends++;
  });
  await context.route("**/*", (route) => {
    const { origin } = new URL(route.request().url());
    if (origin === ADMIN || origin === "https://evil.test")
      return route.fulfill({ contentType: "text/html", body: ADMIN_HTML });
    if (origin === WEB)
      return route.fulfill({
        contentType: "text/html",
        headers: {
          "cross-origin-opener-policy": "same-origin",
          "cross-origin-embedder-policy": "require-corp",
        },
        body: WEB_HTML,
      });
    return route.abort();
  });

  const worker =
    context.serviceWorkers()[0] ??
    (await context.waitForEvent("serviceworker"));
  const webTabs = () =>
    worker.evaluate(() =>
      chrome.tabs
        .query({ url: "https://web.whatsapp.com/*" })
        .then((tabs) => tabs.map(({ id, url }) => ({ id, url }))),
    );
  const tabIdOf = async (page) =>
    (await webTabs()).find((tab) => tab.url === page.url())?.id;
  const boundTab = () =>
    worker.evaluate(() =>
      chrome.storage.session.get("boundTab").then((s) => s.boundTab),
    );

  const admin = await context.newPage();
  const openAdmin = (url) => admin.goto(url);
  const setLink = (href) =>
    admin.evaluate((value) => {
      document.getElementById("heyjo-wa-tab-notice")?.remove();
      document.querySelector('[data-testid="wa-fallback"] a').href = value;
    }, href);
  const LINK = '[data-testid="wa-fallback"] a';
  const press = async () => {
    await admin.click(LINK);
    return admin
      .locator("#heyjo-wa-tab-notice")
      .getAttribute("data-outcome", { timeout: 3000 });
  };
  const clickPrevented = async (click) => {
    await admin.evaluate(() => {
      window.heyjoPrevented = undefined;
      addEventListener(
        "click",
        (event) => {
          window.heyjoPrevented = event.defaultPrevented;
          event.preventDefault();
        },
        { once: true },
      );
    });
    await click();
    return admin.evaluate(() => window.heyjoPrevented);
  };
  const leftAlone = async (click) => {
    assert.equal(await clickPrevented(click), false);
    assert.equal(await admin.locator("#heyjo-wa-tab-notice").count(), 0);
  };
  const badge = (tabId) =>
    worker.evaluate((id) => chrome.action.getBadgeText({ tabId: id }), tabId);
  const until = async (check, message) => {
    for (let i = 0; i < 50 && !(await check()); i++)
      await admin.waitForTimeout(100);
    assert.ok(await check(), message);
  };
  const openWeb = async (name) => {
    const page = await context.newPage();
    await page.goto(`${WEB}/?stub=${name}`);
    return page;
  };
  await openAdmin(QUEUE);

  await t.test("one tab: both drafts land in the same tab", async () => {
    const a = await openWeb("a");
    const id = await tabIdOf(a);
    const pages = context.pages().length;
    for (const n of [1, 2]) {
      await setLink(draft(n));
      assert.equal(await press(), "reused");
      await a.waitForURL((url) => url.href === draft(n));
      assert.ok((await tabIdOf(a)) === id, `same tab id for draft ${n}`);
      assert.equal(context.pages().length, pages, "no extra tab");
    }
  });

  await t.test(
    "two tabs, none chosen: asks for a choice, opens nothing",
    async () => {
      const [a] = context.pages().filter((page) => page.url().startsWith(WEB));
      const b = await openWeb("b");
      const before = [a.url(), b.url()];
      const pages = context.pages().length;
      await setLink(draft(3));
      assert.equal(await press(), "choose");
      assert.equal(context.pages().length, pages, "no extra tab");
      assert.ok(
        a.url() === before[0] && b.url() === before[1],
        "neither tab moved",
      );
    },
  );

  await t.test(
    "two tabs, one chosen: only the chosen tab gets drafts",
    async () => {
      const [a, b] = context
        .pages()
        .filter((page) => page.url().startsWith(WEB));
      const aUrl = a.url();
      const bId = await tabIdOf(b);
      const webIds = (await webTabs()).map((tab) => tab.id);
      const adminId = await worker.evaluate(
        (ids) =>
          chrome.tabs
            .query({})
            .then((all) => all.find((tab) => !ids.includes(tab.id)).id),
        webIds,
      );
      assert.equal(
        await worker.evaluate((id) => chooseTab({ id }), adminId),
        "not-whatsapp-web",
      );
      assert.equal(
        await worker.evaluate((id) => chooseTab({ id }), bId),
        "bound",
      );
      assert.equal(await badge(bId), "ON");
      const pages = context.pages().length;
      for (const n of [4, 5]) {
        await setLink(draft(n));
        assert.equal(await press(), "reused");
        await b.waitForURL((url) => url.href === draft(n));
        assert.ok((await tabIdOf(b)) === bId, `chosen tab id for draft ${n}`);
        assert.ok(a.url() === aUrl, "the other tab is untouched");
        assert.equal(context.pages().length, pages, "no extra tab");
      }
      assert.equal(await boundTab(), bId, "drafts keep the choice");
      assert.equal(await badge(bId), "ON");
    },
  );

  await t.test(
    "chosen tab went away and came back: asks for a new choice",
    async () => {
      const [a, b] = context
        .pages()
        .filter((page) => page.url().startsWith(WEB));
      const bId = await tabIdOf(b);
      await b.goto("https://evil.test/away");
      await b.goto(`${WEB}/?stub=b`);
      await until(
        async () => (await boundTab()) === undefined,
        "choice dropped",
      );
      assert.equal(await badge(bId), "");
      const before = [a.url(), b.url()];
      const pages = context.pages().length;
      await setLink(draft(10));
      assert.equal(await press(), "choose");
      assert.equal(context.pages().length, pages, "no extra tab");
      assert.ok(
        a.url() === before[0] && b.url() === before[1],
        "neither tab moved",
      );
    },
  );

  await t.test(
    "chosen tab left WhatsApp Web: choice dropped, remaining tab reused",
    async () => {
      const [a, b] = context
        .pages()
        .filter((page) => page.url().startsWith(WEB));
      const bId = await tabIdOf(b);
      assert.equal(
        await worker.evaluate((id) => chooseTab({ id }), bId),
        "bound",
      );
      await b.goto(`${ADMIN}/elsewhere`);
      await setLink(draft(6));
      assert.equal(await press(), "reused");
      await a.waitForURL((url) => url.href === draft(6));
      assert.ok(b.url() === `${ADMIN}/elsewhere`, "the left tab is untouched");
      assert.equal(await boundTab(), undefined);
      await b.close();
    },
  );

  await t.test(
    "malformed links, other pages and scripted clicks are left alone",
    async () => {
      const [a] = context.pages().filter((page) => page.url().startsWith(WEB));
      const aUrl = a.url();
      for (const href of [
        `https://web.whatsapp.com.evil.test/send?text=x`,
        `http://web.whatsapp.com/send?text=x`,
        `${WEB}/send?text=x&extra=1`,
      ]) {
        await setLink(href);
        await leftAlone(() => admin.click(LINK));
      }
      for (const url of [
        `${ADMIN}/invitations/x`,
        "https://evil.test/pengiriman/antrean",
      ]) {
        await openAdmin(url);
        await setLink(draft(7));
        await leftAlone(() => admin.click(LINK));
      }
      await openAdmin(QUEUE);
      await setLink(draft(8));
      await leftAlone(() =>
        admin.evaluate((link) => document.querySelector(link).click(), LINK),
      );
      assert.ok(a.url() === aUrl, "the WhatsApp Web tab never moved");
    },
  );

  await t.test(
    "no WhatsApp Web tab: opens one, like the plain link",
    async () => {
      for (const page of context.pages())
        if (page !== admin) await page.close();
      await setLink(draft(9));
      assert.equal(await press(), "opened");
      await until(async () => {
        const tabs = await webTabs();
        return tabs.length === 1 && tabs[0].url === draft(9);
      }, "one new tab holds the draft");
    },
  );

  await t.test(
    "extension reloaded or removed: the open queue keeps the native link",
    async () => {
      const stopped = new Promise((done) => worker.once("close", done));
      await worker.evaluate(() => chrome.runtime.reload()).catch(() => {});
      await stopped;
      await setLink(draft(11));
      assert.equal(await clickPrevented(() => admin.click(LINK)), false);
      assert.equal(
        await admin
          .locator("#heyjo-wa-tab-notice")
          .getAttribute("data-outcome", { timeout: 3000 }),
        "unreachable",
      );
    },
  );

  assert.equal(sends, 0, "nothing was ever sent");
});
