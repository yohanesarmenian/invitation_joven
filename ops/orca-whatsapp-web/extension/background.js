importScripts("draft-url.js");

const ADMIN_ORIGIN = "https://admin.heyjo.my.id";
const WEB_TABS = { url: "https://web.whatsapp.com/*" };

function fromAdmin(sender) {
  try {
    return (sender.origin ?? new URL(sender.url).origin) === ADMIN_ORIGIN;
  } catch {
    return false;
  }
}

async function chooseTab(tab) {
  const match = (await chrome.tabs.query(WEB_TABS)).find(
    (web) => web.id === tab.id,
  );
  if (!match) return "not-whatsapp-web";
  const { boundTab } = await chrome.storage.session.get("boundTab");
  if (boundTab !== undefined && boundTab !== match.id) {
    await chrome.action
      .setBadgeText({ tabId: boundTab, text: "" })
      .catch(() => {});
  }
  await chrome.storage.session.set({ boundTab: match.id });
  await chrome.action.setBadgeText({ tabId: match.id, text: "ON" });
  return "bound";
}

async function draftTabs() {
  const tabs = await chrome.tabs.query(WEB_TABS);
  const { boundTab } = await chrome.storage.session.get("boundTab");
  const bound = tabs.find((tab) => tab.id === boundTab);
  if (bound) return [bound];
  if (boundTab !== undefined) await chrome.storage.session.remove("boundTab");
  return tabs;
}

async function openDraft(url) {
  const tabs = await draftTabs();
  if (tabs.length === 0) {
    await chrome.tabs.create({ url });
    return "opened";
  }
  if (tabs.length > 1) return "choose";
  await chrome.tabs.update(tabs[0].id, { url, active: true });
  return "reused";
}

chrome.action.onClicked.addListener((tab) => void chooseTab(tab));

chrome.tabs.onUpdated.addListener(async (tabId, _change, tab) => {
  const { boundTab } = await chrome.storage.session.get("boundTab");
  if (tabId !== boundTab) return;
  if (tab.url?.startsWith("https://web.whatsapp.com/")) {
    await chrome.action.setBadgeText({ tabId, text: "ON" });
    return;
  }
  await chrome.storage.session.remove("boundTab");
  await chrome.action.setBadgeText({ tabId, text: "" });
});

chrome.runtime.onMessage.addListener((message, sender, reply) => {
  const url = globalThis.whatsappWebDraft(message?.url);
  if (!url || !fromAdmin(sender)) {
    reply("refused");
    return;
  }
  openDraft(url).then(reply, () => reply("failed"));
  return true;
});
