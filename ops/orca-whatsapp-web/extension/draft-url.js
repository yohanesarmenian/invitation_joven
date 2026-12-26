globalThis.whatsappWebDraft = (href) => {
  let url;
  try {
    url = new URL(href);
  } catch {
    return null;
  }
  const keys = [...url.searchParams.keys()];
  const phone = url.searchParams.get("phone");
  const valid =
    url.protocol === "https:" &&
    url.host === "web.whatsapp.com" &&
    url.pathname === "/send" &&
    !url.username &&
    !url.password &&
    !url.hash &&
    keys.includes("text") &&
    keys.every((key) => key === "phone" || key === "text") &&
    new Set(keys).size === keys.length &&
    (phone === null || /^\d{8,15}$/.test(phone));
  return valid ? href : null;
};
