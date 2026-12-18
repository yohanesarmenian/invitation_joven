import { expect, test, type Page, type Route } from "@playwright/test";
import { chooseOption } from "./helpers/choose-option";
import { optionFields, templatePreview } from "./helpers/import-templates";
import { mockTemplateIds } from "./mock-message-templates";
import { signOutFromMenu } from "./helpers/user-menu";
import { readFile } from "node:fs/promises";
import { preview, receipt } from "../tests/import-fixtures";
import { BASE_HEADERS } from "../src/imports/template";

const validatePath = "**/api/admin/imports/guest/validate";
const commitPath = "**/api/admin/imports/guest/commit";
const fixture = "e2e/fixtures/import.csv";
const json = (route: Route, body: unknown, status = 200) =>
  route.fulfill({
    status,
    contentType: "application/json",
    body: JSON.stringify(body),
  });
const error = (route: Route, code: string, status: number) =>
  json(
    route,
    { error: { code, message: "Private diagnostic", details: null } },
    status,
  );
async function login(page: Page, email = "import-owner@example.com") {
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
async function open(page: Page, email?: string) {
  await login(page, email);
  await page.goto("/invitations/import");
  await expect(
    page.getByRole("heading", { name: "Impor Undangan", exact: true }),
  ).toBeVisible();
  // Dev streaming can leave a hidden copy of the form (div#S:n) until React reveals it.
  await expect(page.locator("body > div[hidden][id^='S:']")).toHaveCount(0);
}
async function validate(page: Page) {
  await page.locator('input[type="file"]').setInputFiles(fixture);
  await page.getByRole("button", { name: "Periksa file", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Pratinjau undangan" }),
  ).toBeVisible();
}
async function confirm(page: Page) {
  await page.getByRole("button", { name: "Periksa impor" }).click();
  await page
    .getByRole("button", { name: "Impor undangan", exact: true })
    .click();
}
async function noOverflow(page: Page) {
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
}
test.beforeEach(async ({ page }) => {
  page.on("pageerror", () => {
    throw new Error("Unexpected browser error");
  });
  page.on("console", (message) => {
    if (
      message.type() === "error" &&
      !message.text().startsWith("Failed to load resource:")
    )
      throw new Error("Unexpected browser console error");
  });
  await page.route(validatePath, (route) => json(route, preview, 201));
  await page.route(commitPath, (route) => json(route, receipt));
});
test("complete workflow, actual download and multipart wire request, exact selected payload", async ({
  page,
}) => {
  await login(page);
  await page.goto("/invitations");
  await page.getByRole("button", { name: "File", exact: true }).click();
  await page.getByRole("menuitem", { name: "Impor undangan" }).click();
  // The list's RSVP tabs also mark a current link; wait until the import page replaces them.
  await expect(
    page.getByRole("heading", { name: "Impor Undangan", exact: true }),
  ).toBeVisible();
  // The picker accepts CSV too, and the file step comes before the format help.
  await expect(
    page.locator("[data-dropzone]").getByText("Pilih file", { exact: true }),
  ).toBeVisible();
  const headings = page.getByRole("heading", { level: 2 });
  await expect(headings.nth(0)).toHaveText("Pilih dan periksa file");
  await expect(headings.nth(1)).toHaveText("Panduan file tamu");
  // Next's development tooling may own an IndexedDB database already.
  const databasesBefore = await page.evaluate(async () =>
    (await indexedDB.databases()).map((db) => db.name),
  );
  await expect(page.locator('nav a[aria-current="page"]')).toHaveText(
    "Undangan",
  );
  const download = page.waitForEvent("download");
  await page
    .getByRole("button", { name: "Format CSV dan XLSX lama", exact: true })
    .click();
  await page.getByRole("button", { name: "Unduh contoh CSV" }).click();
  const result = await download;
  expect(result.suggestedFilename()).toBe("invitation-import-template.csv");
  const csv = await readFile((await result.path())!, "utf8");
  expect(csv.startsWith(BASE_HEADERS.join(","))).toBe(true);
  expect(csv.trim().split(/\r?\n/)).toHaveLength(1);
  expect(csv).toContain("event:");
  await page.unroute(validatePath);
  const verifiedUpload = page.waitForResponse((r) =>
    r.url().endsWith("/imports/guest/validate"),
  );
  const upload = page.waitForRequest((r) =>
    r.url().endsWith("/imports/guest/validate"),
  );
  await validate(page);
  const request = await upload;
  const headers = await request.allHeaders();
  expect(request.method()).toBe("POST");
  expect(headers["content-type"]).toMatch(/^multipart\/form-data; boundary=/);
  expect(headers["x-csrf-token"]).toBeTruthy();
  expect(headers.cookie).toContain("admin_session=");
  // The mock HTTP receiver checks exact file bytes: Playwright's CDP request
  // inspection intentionally omits binary file contents from postDataBuffer.
  const uploadResponse = await verifiedUpload;
  expect(uploadResponse.status()).toBe(201);
  expect(uploadResponse.headers()["x-test-multipart-verified"]).toBe("true");
  await expect(page.getByText("2027-01-16 18:30")).toBeVisible();
  await expect(page.getByText("ceremony, reception")).toBeVisible();
  await page.getByText("Tamu (2) — baris 2", { exact: true }).click();
  await expect(page.getByText("Example Adult · ADULT · Parent")).toBeVisible();
  await expect(page.getByText("Example Child · CHILD")).toBeVisible();
  await expect(
    page.getByLabel("Pilih baris 5", { exact: true }),
  ).toBeDisabled();
  await expect(
    page.getByLabel("Pilih baris 8", { exact: true }),
  ).toBeDisabled();
  await page.getByLabel("Saya sudah memeriksa peringatan pada baris 5").check();
  await page.getByLabel("Pilih baris 5", { exact: true }).check();
  await page
    .getByLabel("Saya sudah memeriksa peringatan pada baris 5")
    .uncheck();
  await expect(
    page.getByLabel("Pilih baris 5", { exact: true }),
  ).not.toBeChecked();
  await page.getByLabel("Saya sudah memeriksa peringatan pada baris 5").check();
  await page.getByLabel("Pilih baris 5", { exact: true }).check();
  const posts: string[] = [];
  await page.route(commitPath, async (route) => {
    posts.push(route.request().postData()!);
    await new Promise((resolve) => setTimeout(resolve, 150));
    await json(route, receipt);
  });
  await page.getByRole("button", { name: "Periksa impor" }).click();
  await expect(page.getByRole("alertdialog")).toContainText(
    "2 undangan dipilih. 1 baris dengan peringatan telah diperiksa.",
  );
  await page
    .getByRole("button", { name: "Impor undangan", exact: true })
    .dblclick();
  await expect(
    page.getByRole("heading", { name: "Impor selesai" }),
  ).toBeVisible();
  // The outcome keeps focus; closing the dialog must not pull it back to the trigger.
  await expect(page.getByTestId("import-outcome")).toBeFocused();
  expect(posts).toHaveLength(1);
  expect(JSON.parse(posts[0]!)).toEqual({
    previewId: preview.previewId,
    includeRowNumbers: [2, 5],
    acknowledgedWarningRowNumbers: [5],
  });
  // The receipt shows counts only; batch ids and status codes are internals.
  await expect(page.getByText(receipt.importBatch.id)).toHaveCount(0);
  await expect(page.getByText("COMMITTED", { exact: true })).toHaveCount(0);
  expect(
    await page.evaluate(() => ({
      local: localStorage.length,
      session: sessionStorage.length,
    })),
  ).toEqual({ local: 0, session: 0 });
  expect(
    await page.evaluate(async () =>
      (await indexedDB.databases()).map((db) => db.name),
    ),
  ).toEqual(databasesBefore);
  await page.getByRole("link", { name: "Lihat undangan" }).click();
  await expect(
    page.getByRole("heading", { name: "Undangan", exact: true, level: 1 }),
  ).toBeVisible();
});
for (const mode of ["network", "500", "malformed"] as const)
  test(`${mode} uncertainty freezes selection and replays exact request explicitly`, async ({
    page,
  }) => {
    const bodies: string[] = [];
    await page.route(commitPath, async (route) => {
      bodies.push(route.request().postData()!);
      if (bodies.length > 1) return json(route, receipt);
      if (mode === "network") return route.abort("failed");
      return json(route, {}, mode === "500" ? 500 : 200);
    });
    await open(page);
    await validate(page);
    await confirm(page);
    await expect(
      page.getByRole("heading", { name: "Hasil impor belum terkonfirmasi" }),
    ).toBeVisible();
    expect(bodies).toHaveLength(1);
    await expect(page.locator('input[type="file"]')).toBeDisabled();
    await expect(
      page.getByLabel("Pilih baris 2", { exact: true }),
    ).toBeDisabled();
    await expect(
      page.getByRole("button", { name: "Mulai impor baru" }),
    ).toBeDisabled();
    await page.getByRole("button", { name: "Periksa hasil impor" }).dblclick();
    await expect(
      page.getByRole("heading", { name: "Impor selesai" }),
    ).toBeVisible();
    expect(bodies).toHaveLength(2);
    expect(bodies[1]).toBe(bodies[0]);
  });
for (const code of [
  "IMPORT_PREVIEW_STALE",
  "IMPORT_PREVIEW_EXPIRED",
  "IMPORT_PREVIEW_ALREADY_COMMITTED",
])
  test(`${code} requires a fresh explicit preview`, async ({ page }) => {
    let uploads = 0;
    await page.route(validatePath, (route) => {
      uploads++;
      return json(route, preview, 201);
    });
    await page.route(commitPath, (route) => error(route, code, 409));
    await open(page);
    await validate(page);
    await confirm(page);
    await expect(
      page.getByTestId("import-outcome").locator("[role=alert]"),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Pratinjau undangan" }),
    ).toHaveCount(0);
    expect(uploads).toBe(1);
    await page.getByRole("button", { name: "Periksa ulang file" }).click();
    await expect(
      page.getByRole("heading", { name: "Pratinjau undangan" }),
    ).toBeVisible();
    expect(uploads).toBe(2);
  });
for (const operation of ["validate", "commit"] as const)
  test(`${operation} CSRF refresh without POST replay and explicit retry`, async ({
    page,
  }) => {
    let posts = 0,
      reads = 0;
    const path = operation === "validate" ? validatePath : commitPath;
    await page.route(path, (route) => {
      posts++;
      return posts === 1
        ? error(route, "CSRF_INVALID", 403)
        : json(
            route,
            operation === "validate" ? preview : receipt,
            operation === "validate" ? 201 : 200,
          );
    });
    await open(page);
    page.on("request", (r) => {
      if (r.url().endsWith("/auth/me")) reads++;
    });
    if (operation === "validate") {
      await page.locator('input[type="file"]').setInputFiles(fixture);
      await page
        .getByRole("button", { name: "Periksa file", exact: true })
        .click();
    } else {
      await validate(page);
      await confirm(page);
    }
    await expect(
      page.getByText(
        /Halaman diperbarui\. Unggahan atau impor belum dijalankan/,
      ),
    ).toBeVisible();
    expect(posts).toBe(1);
    expect(reads).toBe(1);
    if (operation === "validate") {
      await page.getByRole("button", { name: "Periksa ulang file" }).click();
      await expect(
        page.getByRole("heading", { name: "Pratinjau undangan" }),
      ).toBeVisible();
    } else {
      await confirm(page);
      await expect(
        page.getByRole("heading", { name: "Impor selesai" }),
      ).toBeVisible();
    }
    expect(posts).toBe(2);
  });
test("CSRF rejection during uncertain recovery retains original request and frozen controls", async ({
  page,
}) => {
  const bodies: string[] = [];
  await page.route(commitPath, (route) => {
    bodies.push(route.request().postData()!);
    return bodies.length === 1
      ? route.abort()
      : bodies.length === 2
        ? error(route, "CSRF_INVALID", 403)
        : json(route, receipt);
  });
  await open(page);
  await validate(page);
  await confirm(page);
  await page.getByRole("button", { name: "Periksa hasil impor" }).click();
  await expect(
    page.getByText(/Halaman diperbarui\. Unggahan atau impor belum dijalankan/),
  ).toBeVisible();
  await expect(page.locator('input[type="file"]')).toBeDisabled();
  expect(bodies).toHaveLength(2);
  await page.getByRole("button", { name: "Periksa hasil impor" }).click();
  await expect(
    page.getByRole("heading", { name: "Impor selesai" }),
  ).toBeVisible();
  expect(new Set(bodies).size).toBe(1);
});
test("file policy, replacement reset, validate rejection and double validation", async ({
  page,
}) => {
  await open(page);
  await page.locator('input[type="file"]').setInputFiles({
    name: "bad.xls",
    mimeType: "application/octet-stream",
    buffer: Buffer.from("bad"),
  });
  await expect(page.getByText("Pilih file .csv atau .xlsx.")).toBeVisible();
  await page.locator('input[type="file"]').setInputFiles({
    name: "large.csv",
    mimeType: "text/csv",
    buffer: Buffer.alloc(5242881),
  });
  await expect(
    page.getByText(
      "Tidak dapat memakai file ini karena ukurannya melebihi 5 MB.",
    ),
  ).toBeVisible();
  let posts = 0;
  await page.route(validatePath, async (route) => {
    posts++;
    await new Promise((resolve) => setTimeout(resolve, 150));
    return posts === 1
      ? error(route, "VALIDATION_ERROR", 400)
      : json(route, preview, 201);
  });
  await page.locator('input[type="file"]').setInputFiles(fixture);
  await page
    .getByRole("button", { name: "Periksa file", exact: true })
    .dblclick();
  await expect(page.getByText(/Validasi ditolak/)).toBeVisible();
  expect(posts).toBe(1);
  await page.getByRole("button", { name: "Periksa ulang file" }).click();
  await expect(
    page.getByRole("heading", { name: "Pratinjau undangan" }),
  ).toBeVisible();
  await page.getByLabel("Saya sudah memeriksa peringatan pada baris 5").check();
  await page.getByLabel("Pilih baris 5", { exact: true }).check();
  await page.locator('input[type="file"]').setInputFiles({
    name: "replacement.xlsx",
    mimeType:
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    buffer: Buffer.from("synthetic mock bytes"),
  });
  await expect(
    page.getByRole("heading", { name: "Pratinjau undangan" }),
  ).toHaveCount(0);
  expect(posts).toBe(2);
  await page.getByRole("button", { name: "Periksa file", exact: true }).click();
  await expect(
    page.getByLabel("Saya sudah memeriksa peringatan pada baris 5"),
  ).not.toBeChecked();
});
for (const operation of ["validate", "commit"] as const)
  test(`${operation} session expiry opens in-place sign-in and keeps the page`, async ({
    page,
  }) => {
    await page.route(
      operation === "validate" ? validatePath : commitPath,
      async (route) => {
        await page.context().clearCookies();
        return error(route, "UNAUTHENTICATED", 401);
      },
    );
    await open(page);
    if (operation === "validate") {
      await page.locator('input[type="file"]').setInputFiles(fixture);
      await page
        .getByRole("button", { name: "Periksa file", exact: true })
        .click();
    } else {
      await validate(page);
      await confirm(page);
    }
    await expect(
      page.getByRole("alertdialog", { name: "Masuk kembali" }),
    ).toBeVisible();
    await expect(page).toHaveURL(/\/invitations\/import$/);
  });
test("protected route, logout and protected revisit", async ({ page }) => {
  await page.goto("/invitations/import");
  await expect(page).toHaveURL(/\/login(?:\?(?:session=ended|next=\S+))?$/);
  await open(page);
  await signOutFromMenu(page);
  await expect(page).toHaveURL(/\/login(?:\?(?:session=ended|next=\S+))?$/);
  await page.goto("/invitations/import");
  await expect(page).toHaveURL(/\/login(?:\?(?:session=ended|next=\S+))?$/);
  await expect(
    page.getByRole("heading", { name: "Pratinjau undangan" }),
  ).toHaveCount(0);
});
test("500 households retain independent selection and last-row keyboard details", async ({
  page,
}) => {
  const rows = Array.from({ length: 500 }, (_, i) => ({
    ...preview.rows[0]!,
    rowNumber: i + 2,
  }));
  await page.route(validatePath, (route) =>
    json(
      route,
      {
        ...preview,
        rows,
        summary: {
          totalRows: 500,
          validRows: 500,
          warningRows: 0,
          errorRows: 0,
        },
      },
      201,
    ),
  );
  await open(page);
  await validate(page);
  await expect(page.getByTestId("import-row")).toHaveCount(500);
  await page.getByLabel("Pilih baris 501", { exact: true }).uncheck();
  await expect(
    page.getByText("499 undangan · 998 tamu dipilih.", { exact: true }),
  ).toBeVisible();
  await page.getByText("Tamu (2) — baris 501", { exact: true }).focus();
  await page.keyboard.press("Enter");
  await expect(
    page.getByTestId("import-row").last().getByText("Example Child · CHILD"),
  ).toBeVisible();
});
for (const width of [320, 375, 412, 768, 1280])
  test(`responsive ${width}: template, preview, keyboard dialog, uncertainty and receipt`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width, height: 900 });
    let attempts = 0;
    await page.route(commitPath, (route) =>
      ++attempts === 1 ? route.abort() : json(route, receipt),
    );
    await open(page);
    await noOverflow(page);
    await page.screenshot({
      path: testInfo.outputPath("idle.png"),
      fullPage: true,
      caret: "initial",
    });
    await page
      .getByRole("button", { name: "Format CSV dan XLSX lama", exact: true })
      .click();
    await noOverflow(page);
    await validate(page);
    await page
      .getByLabel("Saya sudah memeriksa peringatan pada baris 5")
      .check();
    await page.getByLabel("Pilih baris 5", { exact: true }).check();
    await noOverflow(page);
    await page.screenshot({
      path: testInfo.outputPath("preview.png"),
      fullPage: true,
      caret: "initial",
    });
    await page.getByRole("button", { name: "Periksa impor" }).focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("alertdialog")).toBeVisible();
    expect(
      await page
        .getByRole("alertdialog")
        .evaluate((el) => el.contains(document.activeElement)),
    ).toBe(true);
    await noOverflow(page);
    await page.screenshot({
      path: testInfo.outputPath("confirmation.png"),
      caret: "initial",
    });
    await page.keyboard.press("Escape");
    await expect(
      page.getByRole("button", { name: "Periksa impor" }),
    ).toBeFocused();
    await confirm(page);
    await expect(
      page.getByRole("heading", { name: "Hasil impor belum terkonfirmasi" }),
    ).toBeVisible();
    await noOverflow(page);
    await page.screenshot({
      path: testInfo.outputPath("uncertain.png"),
      fullPage: true,
      caret: "initial",
    });
    await page.getByRole("button", { name: "Periksa hasil impor" }).focus();
    await page.keyboard.press("Enter");
    await expect(
      page.getByRole("heading", { name: "Impor selesai" }),
    ).toBeVisible();
    await noOverflow(page);
    await page.screenshot({
      path: testInfo.outputPath("success.png"),
      fullPage: true,
      caret: "initial",
    });
  });

test("malformed and unavailable previews remain explicit revalidation failures", async ({
  page,
}) => {
  await open(page);
  for (const mode of ["malformed", "network"]) {
    await page.route(validatePath, (route) =>
      mode === "network"
        ? route.abort()
        : json(route, { ...preview, rows: [{}] }, 201),
    );
    await page.locator('input[type="file"]').setInputFiles(fixture);
    await page
      .getByRole("button", { name: /^Periksa (?:ulang )?file$/ })
      .click();
    await expect(
      page.getByTestId("import-outcome").locator("[role=alert]"),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Pratinjau undangan" }),
    ).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: "Periksa ulang file" }),
    ).toBeEnabled();
  }
});
test("known expired preview cannot commit and permits explicit validation", async ({
  page,
}) => {
  await page.route(validatePath, (route) =>
    json(route, { ...preview, expiresAt: "2000-01-01T00:00:00.000Z" }, 201),
  );
  await open(page);
  await validate(page);
  await expect(
    page.getByText("Pratinjau sudah kedaluwarsa. Periksa kembali file."),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Periksa impor" }),
  ).toBeDisabled();
});
test("definite commit validation rejection preserves row choices", async ({
  page,
}) => {
  await page.route(commitPath, (route) =>
    error(route, "VALIDATION_ERROR", 400),
  );
  await open(page);
  await validate(page);
  await page.getByLabel("Saya sudah memeriksa peringatan pada baris 5").check();
  await page.getByLabel("Pilih baris 5", { exact: true }).check();
  await confirm(page);
  await expect(page.getByText(/Validasi ditolak/)).toBeVisible();
  await expect(page.getByLabel("Pilih baris 5", { exact: true })).toBeChecked();
  await expect(
    page.getByRole("button", { name: "Periksa impor" }),
  ).toBeEnabled();
});
test("forbidden recovery and failed CSRF refresh retain the uncertain payload", async ({
  page,
}) => {
  const bodies: string[] = [];
  await page.route(commitPath, (route) => {
    bodies.push(route.request().postData()!);
    return bodies.length === 1
      ? route.abort()
      : bodies.length === 2
        ? error(route, "FORBIDDEN", 403)
        : bodies.length === 3
          ? error(route, "CSRF_INVALID", 403)
          : json(route, receipt);
  });
  await open(page);
  await validate(page);
  await confirm(page);
  await page.getByRole("button", { name: "Periksa hasil impor" }).click();
  await expect(
    page.getByText("Anda tidak memiliki akses untuk melakukan tindakan ini."),
  ).toBeVisible();
  await page.route("**/api/admin/auth/me", (route) => route.abort());
  await page.getByRole("button", { name: "Periksa hasil impor" }).click();
  await expect(page.getByText(/Belum dapat memperbarui halaman/)).toBeVisible();
  await expect(page.locator('input[type="file"]')).toBeDisabled();
  expect(bodies).toHaveLength(3);
  await page.getByRole("button", { name: "Periksa hasil impor" }).click();
  await expect(
    page.getByRole("heading", { name: "Impor selesai" }),
  ).toBeVisible();
  expect(new Set(bodies).size).toBe(1);
});

test("owner import defaults, unresolved template mapping and a new template re-check the same file", async ({
  page,
}) => {
  const sent: Record<string, string>[] = [];
  await page.route(validatePath, async (route) => {
    const fields = await optionFields(route.request());
    sent.push(fields);
    await json(route, templatePreview(fields), 201);
  });
  await open(page, "msgtpl-import@example.com");
  await chooseOption(page, "Pihak bawaan", "Mempelai Wanita");
  await chooseOption(page, "Template bawaan", "Teman Kantor · Semua pihak");
  await expect(
    page.getByText("Hanya dipakai untuk baris yang kolomnya kosong."),
  ).toBeVisible();
  await page.locator('input[type="file"]').setInputFiles(fixture);
  await page.getByRole("button", { name: "Periksa file", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Pratinjau undangan" }),
  ).toBeVisible();
  expect(sent[0]).toEqual({
    defaultSide: "BRIDE",
    defaultMessageTemplateId: mockTemplateIds.friends,
  });

  const card = (name: string) =>
    page.locator("li").filter({ has: page.getByRole("heading", { name }) });
  await expect(
    card("Keluarga Cedar").getByTestId("import-row-template"),
  ).toHaveText("Template · Keluarga Pria (dari file)");
  await expect(
    card("Keluarga Birch").getByTestId("import-row-side"),
  ).toHaveText("Pihak · Mempelai Wanita");
  await expect(
    card("Keluarga Birch").getByTestId("import-row-template"),
  ).toHaveText("Template · Teman Kantor (template default impor)");

  const panel = page.getByTestId("unresolved-templates");
  const group = (name: string) =>
    panel.getByTestId("unresolved-template").filter({ hasText: name });
  await expect(panel).toContainText("2 nama template di file belum dikenali.");
  await expect(group("Keluarga Pria Lama")).toContainText("Baris 5.");
  await group("Keluarga Pria Lama")
    .getByRole("button", { name: "Pakai “Keluarga Pria”" })
    .click();
  await expect.poll(() => sent.length).toBe(2);
  expect(JSON.parse(sent[1]!.messageTemplateMappings!)).toEqual({
    "Keluarga Pria Lama": mockTemplateIds.family,
  });
  await expect(group("Keluarga Pria Lama")).toContainText("Sudah dipetakan.");
  await expect(group("Keluarga Pria Lama")).not.toContainText(
    "telah diganti namanya",
  );
  await expect(
    card("Keluarga Maple").getByTestId("import-row-template"),
  ).toHaveText("Template · Keluarga Pria (dari pemetaan)");

  // A wrong-side mapping fails again; correcting it clears that warning at once.
  await chooseOption(
    group("Kerabat Baru"),
    "Pakai template",
    "Keluarga Pria · Mempelai Pria",
  );
  await expect.poll(() => sent.length).toBe(3);
  await expect(group("Kerabat Baru")).toContainText(
    "tidak cocok dengan pihak undangannya.",
  );
  await expect(group("Kerabat Baru")).not.toContainText("Sudah dipetakan.");
  await expect(panel).toContainText("1 nama template di file belum dikenali.");
  await chooseOption(
    group("Kerabat Baru"),
    "Pakai template",
    "Kosongkan (pesan umum)",
  );
  await expect.poll(() => sent.length).toBe(4);
  expect(JSON.parse(sent[3]!.messageTemplateMappings!)).toMatchObject({
    "Kerabat Baru": null,
  });
  await expect(panel).toContainText("Semua nama template sudah dipetakan.");
  await expect(group("Kerabat Baru")).toContainText("Sudah dipetakan.");
  await expect(group("Kerabat Baru")).not.toContainText("tidak cocok");
  await expect(group("Kerabat Baru")).not.toContainText("tidak ditemukan");
  await expect(
    card("Keluarga Oak").getByTestId("import-row-template"),
  ).toHaveText("Template · Pesan umum (dari pemetaan)");

  // A template made from the panel is mapped at once and the file is checked again.
  await group("Kerabat Baru")
    .getByRole("button", { name: "Buat template" })
    .click();
  const dialog = page.getByRole("dialog", { name: "Buat template" });
  await expect(dialog.getByLabel("Nama template")).toHaveValue("Kerabat Baru");
  await dialog
    .getByLabel("Isi pesan")
    .fill("Halo [Nama], datang ya: [LINK UNDANGAN]");
  await dialog.getByRole("button", { name: "Simpan template" }).click();
  await expect(dialog).toBeHidden();
  await expect.poll(() => sent.length).toBe(5);
  const created = JSON.parse(sent[4]!.messageTemplateMappings!)["Kerabat Baru"];
  expect(created).toMatch(/^[0-9a-f-]{36}$/);
  await expect(
    card("Keluarga Oak").getByTestId("import-row-template"),
  ).toHaveText("Template · Kerabat Baru (dari pemetaan)");

  // A new file starts without the old mappings; the defaults stay.
  await page.getByRole("button", { name: "Mulai impor baru" }).click();
  await page.locator('input[type="file"]').setInputFiles(fixture);
  await page.getByRole("button", { name: "Periksa file", exact: true }).click();
  await expect.poll(() => sent.length).toBe(6);
  expect(sent[5]).toEqual({
    defaultSide: "BRIDE",
    defaultMessageTemplateId: mockTemplateIds.friends,
  });
});

test("a manager's import never sends template choices and sees ignored template cells", async ({
  page,
}) => {
  const sent: Record<string, string>[] = [];
  await page.route(validatePath, async (route) => {
    sent.push(await optionFields(route.request()));
    const { rows, ...rest } = templatePreview({});
    // JSON drops undefined keys, matching the manager DTO that omits template fields.
    const parsed = {
      ...rows[0]!.parsed,
      messageTemplate: undefined,
      messageTemplateSource: undefined,
    };
    await json(
      route,
      {
        ...rest,
        unresolvedMessageTemplates: [],
        summary: { totalRows: 1, validRows: 1, warningRows: 1, errorRows: 0 },
        rows: [
          {
            rowNumber: 2,
            status: "VALID_WITH_WARNINGS",
            errors: [],
            warnings: [
              {
                rowNumber: 2,
                column: "Templat Pesan",
                field: "messageTemplate",
                code: "MESSAGE_TEMPLATE_IGNORED",
                message:
                  "Kolom Template diabaikan; pemilik akun yang mengatur template.",
              },
            ],
            parsed,
          },
        ],
      },
      201,
    );
  });
  await page.goto("/login");
  await page
    .getByLabel("Email", { exact: true })
    .fill("msgtpl-manager@example.com");
  await page
    .getByLabel("Kata sandi", { exact: true })
    .fill("synthetic test password");
  await page.getByRole("button", { name: "Masuk", exact: true }).click();
  await expect(page).toHaveURL(/\/invitations$/);
  await page.goto("/invitations/import");
  await expect(
    page.getByRole("combobox", { name: "Pihak bawaan" }),
  ).toBeVisible();
  await expect(
    page.getByRole("combobox", { name: "Template bawaan" }),
  ).toHaveCount(0);
  await chooseOption(page, "Pihak bawaan", "Bersama");
  await page.locator('input[type="file"]').setInputFiles(fixture);
  await page.getByRole("button", { name: "Periksa file", exact: true }).click();
  await expect(
    page.getByText(
      "Kolom Template diabaikan; pemilik akun yang mengatur template.",
    ),
  ).toBeVisible();
  await expect(
    page.getByText("Periksa peringatan", { exact: true }),
  ).toBeVisible();
  await expect(page.getByTestId("import-row-template")).toHaveCount(0);
  await expect(page.getByTestId("unresolved-templates")).toHaveCount(0);
  expect(sent).toEqual([{ defaultSide: "SHARED" }]);
  await page.getByLabel("Saya sudah memeriksa peringatan pada baris 2").check();
  await expect(page.getByLabel("Sertakan undangan · baris 2")).toBeEnabled();
});
