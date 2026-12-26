# Orca WhatsApp Web tab (optional)

`ops/orca-whatsapp-web/extension` is an unpacked Manifest V3 extension for Orca's embedded browser. On the queue page (`https://admin.heyjo.my.id/pengiriman/antrean`) it changes one thing. Pressing the existing "WhatsApp Web" fallback link loads the draft into the WhatsApp Web tab that is already open, instead of opening a new tab. The admin app does not change, and phones, the WhatsApp app hand-off and other pages keep their current behaviour.

It never sends. The sender still presses Kirim in WhatsApp and then confirms "Tandai terkirim" in the queue.

## Behaviour

| WhatsApp Web tabs open in the profile | Result of pressing the link                                                 |
| ------------------------------------- | --------------------------------------------------------------------------- |
| One                                   | The draft loads in that tab.                                                |
| Several, one picked                   | The draft loads in the picked tab. Other tabs are not touched.              |
| Several, none picked                  | A notice asks the sender to pick a tab. No tab opens or changes.            |
| None                                  | A new WhatsApp Web tab opens, as the plain link does.                       |
| Extension unreachable                 | The plain link's new-tab behaviour, plus a notice to reload the queue page. |

To pick a tab, open that WhatsApp Web tab and click the extension's toolbar icon. The badge shows `ON`. Only the tab id is kept, in `chrome.storage.session`. Drafts loading in the picked tab keep the pick. The pick and badge are dropped as soon as that tab loads any page outside WhatsApp Web, even if it comes back later, so pick it again.

The extension acts only on a trusted left click without modifier keys, inside `[data-testid="wa-fallback"]`, on the queue path. The link must be `https://web.whatsapp.com/send` with `text` and an optional all-digit `phone` and nothing else. Every other link keeps its normal behaviour. Permissions are `storage`, host access to `https://web.whatsapp.com/*`, and a content script on `https://admin.heyjo.my.id/*`.

## Setup

1. In Orca, open the browser extension settings for the profile that holds both the HeyJo Admin and WhatsApp Web tabs.
2. Choose Load unpacked and select the `ops/orca-whatsapp-web/extension` folder of a checkout. Orca loads it from that folder.
3. Pin the extension if you want to pick among several WhatsApp Web tabs.
4. Reload any HeyJo queue page that was already open. Do the same after reloading, updating or removing the extension. Until then, that page uses the plain link and shows a notice asking for a reload.

Remove it from the same settings screen to go back to the plain link.

## Checks

`node --test ops/orca-whatsapp-web/*.test.mjs` runs the URL validator tests and a disposable Chromium run. That run loads the unpacked folder and stubs both origins, with WhatsApp Web's COOP and COEP headers. It aborts every other request, blocks real DNS lookups and uses only synthetic drafts.
