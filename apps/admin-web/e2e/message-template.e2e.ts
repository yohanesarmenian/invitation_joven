import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { chooseRowAction } from "./helpers/row-menu";

async function login(page: Page, email: string) {
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page
    .getByLabel("Kata sandi", { exact: true })
    .fill("synthetic test password");
  await page.getByRole("button", { name: "Masuk", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Dashboard", exact: true }),
  ).toBeVisible();
}

test("a saved message template drives the preview and the copied message", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await login(page, "template-owner@example.com");
  await page.goto("/settings/message-template");
  const template = page.getByLabel("Templat pesan");
  await expect(template).toHaveValue("Dear [Nama],\n\n[LINK UNDANGAN]");
  const save = page.getByRole("button", { name: "Simpan templat" });
  await expect(save).toBeDisabled();

  await template.fill("Halo [nama]!");
  await expect(
    page.getByText("Templat belum memuat [LINK UNDANGAN]"),
  ).toBeVisible();
  await template.fill("Halo [nama]! [Acara] [link undangan]");
  await expect(
    page.getByText(
      "Halo Bapak Budi & Ibu Sari! [Acara] https://undangan.contoh/i/budi-sari",
    ),
  ).toBeVisible();
  await save.click();
  await expect(
    page
      .locator("[data-sonner-toast]")
      .filter({ hasText: "Templat pesan disimpan." }),
  ).toHaveAttribute("data-type", "success");
  await expect(save).toBeDisabled();

  await page.reload();
  await expect(template).toHaveValue("Halo [nama]! [Acara] [link undangan]");

  await page.goto("/invitations");
  await page.getByRole("link", { name: "Household 01", exact: true }).click();
  await page.getByRole("button", { name: "Siapkan pesan WhatsApp" }).click();
  await expect(page.getByLabel("Pratinjau pesan")).toHaveValue(
    /^Halo Greeting 1! \[Acara\] http:\/\/localhost:3000\/i\/\S+$/,
  );
  await page
    .getByRole("button", { name: "Salin pesan WhatsApp", exact: true })
    .click();
  const clipboard = () => page.evaluate(() => navigator.clipboard.readText());
  await expect
    .poll(clipboard)
    .toMatch(/^Halo Greeting 1! \[Acara\] http:\/\/localhost:3000\/i\//);
  const detailText = await clipboard();

  // The list row menu copies and sends exactly the detail page's message.
  await page.evaluate(() => navigator.clipboard.writeText(""));
  await page.goto("/invitations");
  const row = page
    .getByRole("row")
    .filter({ has: page.getByRole("link", { name: "Household 01" }) });
  await chooseRowAction(row, "Salin pesan");
  await expect(
    page
      .locator("[data-sonner-toast]")
      .filter({ hasText: "Pesan WhatsApp disalin." }),
  ).toBeVisible();
  expect(await clipboard()).toBe(detailText);

  let sent: string | null = null;
  await context.route("https://wa.me/**", async (route) => {
    sent = new URL(route.request().url()).searchParams.get("text");
    await route.fulfill({ body: "Intercepted WhatsApp handoff" });
  });
  await chooseRowAction(row, "Kirim WhatsApp");
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByLabel("Pratinjau pesan")).toHaveValue(detailText);
  await dialog.getByRole("button", { name: "Buka WhatsApp" }).click();
  await expect(page.getByText("Intercepted WhatsApp handoff")).toBeVisible();
  expect(sent).toBe(detailText);
});

test("the invitation list downloads the Excel list the API builds", async ({
  page,
}) => {
  await login(page, "xlsx-owner@example.com");
  await page.goto("/invitations");
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download daftar (Excel)" }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe("daftar-undangan.xlsx");
  // The mock serves fixed bytes; the API tests cover the workbook itself.
  expect(await readFile((await file.path())!, "utf8")).toBe(
    "mock daftar-undangan workbook",
  );
});
