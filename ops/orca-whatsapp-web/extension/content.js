const NOTICES = {
  reused: "Draf dibuka di tab WhatsApp Web. Tekan Kirim sendiri di sana.",
  opened: "Draf dibuka di tab WhatsApp Web baru. Tekan Kirim sendiri di sana.",
  choose:
    "Ada beberapa tab WhatsApp Web. Buka tab yang mau dipakai, klik ikon HeyJo WhatsApp Web di tab itu, lalu tekan WhatsApp Web lagi.",
  failed:
    "Draf belum terbuka di WhatsApp Web. Periksa tab WhatsApp Web, lalu tekan WhatsApp Web lagi.",
  unreachable:
    "Ekstensi HeyJo WhatsApp Web tidak tersambung. Muat ulang halaman antrean ini, lalu tekan WhatsApp Web lagi kalau draf belum terbuka.",
};

function notify(outcome) {
  document.getElementById("heyjo-wa-tab-notice")?.remove();
  const notice = document.createElement("div");
  notice.id = "heyjo-wa-tab-notice";
  notice.setAttribute("role", "status");
  notice.dataset.outcome = outcome;
  notice.textContent = NOTICES[outcome] ?? NOTICES.failed;
  notice.style.cssText =
    "position:fixed;left:50%;bottom:24px;transform:translateX(-50%);z-index:2147483647;max-width:min(92vw,32rem);padding:10px 14px;border-radius:8px;background:#111;color:#fff;font:14px/1.4 system-ui,sans-serif";
  document.body.append(notice);
  setTimeout(() => notice.remove(), 8000);
}

document.addEventListener(
  "click",
  (event) => {
    if (!event.isTrusted || event.button !== 0) return;
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey)
      return;
    if (location.pathname !== "/pengiriman/antrean") return;
    const link =
      event.target instanceof Element
        ? event.target.closest('[data-testid="wa-fallback"] a[href]')
        : null;
    const url = link && globalThis.whatsappWebDraft(link.href);
    if (!url) return;
    let reply;
    try {
      reply = chrome.runtime.sendMessage({ url });
    } catch {
      notify("unreachable");
      return;
    }
    event.preventDefault();
    reply.then(notify, () => {
      notify("unreachable");
      window.open(url, "_blank", "noopener,noreferrer");
    });
  },
  true,
);
