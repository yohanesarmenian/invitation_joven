// Same guard as admin distribution: E.164 digits without +.
const WHATSAPP_PHONE = /^[1-9]\d{7,14}$/;
// Generic on purpose: no guest name, credential or invitation URL leaves the page.
export const RSVP_CONTACT_MESSAGE =
  "Halo, saya ingin bertanya tentang RSVP undangan pernikahan.";

export function rsvpContactLinks(phone: string | null | undefined) {
  if (!phone || !WHATSAPP_PHONE.test(phone)) return null;
  // Repo rule: whatsapp:// plus a web fallback, never wa.me.
  const query = `phone=${phone}&text=${encodeURIComponent(RSVP_CONTACT_MESSAGE)}`;
  return {
    app: `whatsapp://send?${query}`,
    web: `https://web.whatsapp.com/send?${query}`,
  };
}
