import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";

async function login(page: Page, email: string) {
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page
    .getByLabel("Kata sandi", { exact: true })
    .fill("synthetic test password");
  await page.getByRole("button", { name: "Masuk", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Ringkasan", exact: true }),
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
  await expect
    .poll(() => page.evaluate(() => navigator.clipboard.readText()))
    .toMatch(/^Halo Greeting 1! \[Acara\] http:\/\/localhost:3000\/i\//);
});

test("the invitation list downloads active invitations as a spreadsheet-safe CSV", async ({
  page,
}) => {
  await login(page, "csv-owner@example.com");
  await page.goto("/invitations");
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download daftar (CSV)" }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe("daftar-undangan.csv");
  const csv = await readFile((await file.path())!, "utf8");
  expect(csv.startsWith("\uFEFF")).toBe(true);
  const lines = csv.slice(1).split("\r\n");
  expect(lines[0]).toBe('"Nama","Sisi","Link undangan","Pesan"');
  // Mock: 27 households, the odd-indexed ones are archived.
  expect(lines).toHaveLength(1 + 14);
  expect(csv).toContain('"Greeting 1",');
  expect(csv).not.toContain('"Greeting 2",');
  expect(csv).toMatch(
    /"Dear Greeting 1,\n\nhttp:\/\/localhost:3000\/i\/mock-[^"]+"/,
  );
});
