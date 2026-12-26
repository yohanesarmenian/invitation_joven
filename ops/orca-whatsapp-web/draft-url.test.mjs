import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const sandbox = { URL };
sandbox.globalThis = sandbox;
vm.runInNewContext(
  readFileSync(new URL("./extension/draft-url.js", import.meta.url), "utf8"),
  sandbox,
);
const { whatsappWebDraft } = sandbox;

const text = "text=Halo%20%F0%9F%98%8A";

test("accepts the drafts the admin builds, unchanged", () => {
  for (const href of [
    `https://web.whatsapp.com/send?phone=620000000001&${text}`,
    `https://web.whatsapp.com/send?${text}`,
  ]) {
    assert.equal(whatsappWebDraft(href), href);
  }
});

test("refuses anything that is not a WhatsApp Web draft", () => {
  for (const [index, href] of [
    `http://web.whatsapp.com/send?${text}`,
    `https://web.whatsapp.com.evil.test/send?${text}`,
    `https://evil.test/?u=https://web.whatsapp.com/send?${text}`,
    `https://web.whatsapp.com:444/send?${text}`,
    `https://user@web.whatsapp.com/send?${text}`,
    `https://web.whatsapp.com/`,
    `https://web.whatsapp.com/send/x?${text}`,
    `https://web.whatsapp.com/send?phone=620000000001`,
    `https://web.whatsapp.com/send?${text}&app_absent=1`,
    `https://web.whatsapp.com/send?${text}&text=again`,
    `https://web.whatsapp.com/send?phone=+620000000001&${text}`,
    `https://web.whatsapp.com/send?phone=12&${text}`,
    `https://web.whatsapp.com/send?${text}#x`,
    `whatsapp://send?${text}`,
    "javascript:alert(1)",
    "not a url",
    undefined,
    42,
  ].entries()) {
    assert.equal(whatsappWebDraft(href), null, `case ${index}`);
  }
});
