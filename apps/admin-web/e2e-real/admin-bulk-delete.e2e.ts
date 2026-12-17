import { randomUUID } from "node:crypto";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { createWorkflowFixture } from "../../api/scripts/admin-workflow-fixture";
import { chooseRowAction } from "../e2e/helpers/row-menu";
import { runnerOrigins } from "./origins";

const origins = runnerOrigins();

async function signIn(page: Page, email: string, password: string) {
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Kata sandi", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Masuk", exact: true }).click();
  await expect(page).toHaveURL(`${origins.admin}/`);
}

const rowNamed = (scope: Page | Locator, name: string) =>
  scope.getByRole("row").filter({ hasText: name });

const toast = (page: Page, text: string) =>
  page.locator("[data-sonner-toast]").filter({ hasText: text });

function countPosts(page: Page, path: string) {
  const posts: string[] = [];
  page.on("request", (request) => {
    if (request.method() === "POST" && request.url().endsWith(path))
      posts.push(request.postData() ?? "");
  });
  return posts;
}

test("OWNER changes sides in bulk, preserves the inviter and exports their intersection on mobile", async ({
  page,
}) => {
  const fixture = await createWorkflowFixture();
  const code = randomUUID().slice(0, 8);
  try {
    const first = await fixture.household(`Inviter ${code} A`, {
      pending: true,
    });
    const second = await fixture.household(`Inviter ${code} B`, {
      pending: true,
    });
    await fixture.prisma.invitation.updateMany({
      where: { id: { in: [first.id, second.id] } },
      data: {
        side: "BRIDE",
        greetingName: "Keluarga Besar dengan Nama Sapaan yang Sangat Panjang",
      },
    });
    await signIn(page, fixture.owner.email, fixture.password);
    await page.goto(`/invitations?search=${code}&side=BRIDE`);
    await rowNamed(page, first.name).getByRole("checkbox").check();
    const open = page.getByRole("button", { name: "Ubah Pihak & Pengundang" });
    const dialog = page.getByRole("dialog", {
      name: "Ubah Pihak & Pengundang",
    });
    const save = dialog.getByRole("button", { name: "Simpan perubahan" });
    await open.click();
    await page.locator("#bulk-inviter").click();
    await page.getByRole("option", { name: "Ayah", exact: true }).click();
    await save.click();
    await expect(rowNamed(page, first.name)).toContainText("Ayah");
    const metadata = rowNamed(page, first.name)
      .getByTestId("invitation-name")
      .locator("..")
      .locator(":scope > span")
      .first();
    // The long greeting may be ellipsized. The side and inviter must stay visible.
    const label = "Mempelai Wanita · Ayah";
    await expect(metadata).toContainText(label);
    expect(
      await metadata.evaluate((element, text) => {
        const range = document.createRange();
        const start = element.textContent!.indexOf(text);
        const node = element.firstChild!;
        range.setStart(node, start);
        range.setEnd(node, start + text.length);
        return (
          range.getBoundingClientRect().right <=
          element.getBoundingClientRect().right
        );
      }, label),
    ).toBe(true);
    await page.setViewportSize({ width: 375, height: 667 });
    for (const item of [first, second])
      await rowNamed(page, item.name).getByRole("checkbox").check();
    await open.click();
    await expect(save).toBeDisabled();
    await dialog.getByRole("combobox", { name: "Pihak" }).click();
    await page.getByRole("option", { name: "Mempelai Wanita" }).click();
    await expect(save).toBeDisabled();
    await dialog.getByRole("combobox", { name: "Pihak" }).click();
    await page.getByRole("option", { name: "Mempelai Pria" }).click();
    await expect(dialog.getByRole("status")).toContainText("2 undangan");
    await save.click();
    await expect(
      toast(page, "Pihak diperbarui untuk 2 undangan."),
    ).toBeVisible();
    await expect(rowNamed(page, first.name)).toHaveCount(0);
    await page.goto(`/invitations?search=${code}&side=GROOM`);
    await expect(rowNamed(page, first.name)).toContainText(
      "Mempelai Pria · Ayah",
    );
    await expect(rowNamed(page, second.name)).toContainText("Mempelai Pria");
    await page.getByRole("button", { name: "Filter lainnya" }).click();
    await page.locator("#inviter").click();
    await page.getByRole("option", { name: "Ayah", exact: true }).click();
    await expect(page).toHaveURL(/inviter=FATHER/);
    await page.keyboard.press("Escape");
    await expect(rowNamed(page, second.name)).toHaveCount(0);
    await expect(rowNamed(page, first.name)).toBeVisible();
    await page.getByRole("button", { name: "File", exact: true }).click();
    await page.getByRole("menuitem", { name: "Unduh daftar (Excel)" }).click();
    await expect(page.locator("#messages-download-inviter")).toHaveText("Ayah");
    await expect(page.locator("#messages-download-side")).toHaveText(
      "Mempelai Pria",
    );
    await expect(page.getByTestId("messages-download-count")).toHaveText(
      "1 undangan aktif akan diunduh.",
    );
    const download = page.waitForEvent("download");
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "Unduh", exact: true })
      .click();
    expect((await download).suggestedFilename()).toBe("daftar-undangan.xlsx");
    await page.goto(`/invitations?search=${code}`);
    for (const item of [first, second])
      await rowNamed(page, item.name).getByRole("checkbox").check();
    const combined = countPosts(page, "/invitations/side-and-inviter");
    await open.click();
    await dialog.getByRole("combobox", { name: "Pihak" }).click();
    await page.getByRole("option", { name: "Mempelai Wanita" }).click();
    await dialog.getByRole("combobox", { name: "Pengundang" }).click();
    await page.getByRole("option", { name: "Ibu", exact: true }).click();
    await expect(dialog.getByRole("status")).toContainText("2 undangan");
    await expect(save).toBeInViewport();
    await save.click();
    await expect(dialog).toBeHidden();
    expect(combined).toHaveLength(1);
    await page.reload();
    for (const item of [first, second])
      await expect(rowNamed(page, item.name)).toContainText(
        "Mempelai Wanita · Ibu",
      );
  } finally {
    await fixture.cleanup();
  }
});

test("OWNER archives a page of active invitations in one confirmed request and keeps the other page", async ({
  page,
}) => {
  const fixture = await createWorkflowFixture();
  const code = randomUUID().slice(0, 8);
  try {
    const items = [];
    for (const n of [1, 2, 3, 4])
      items.push(
        await fixture.household(`Archive ${code} ${n}`, { pending: true }),
      );
    const posts = countPosts(page, "/api/admin/invitations/bulk-archive");
    const deletes = countPosts(page, "/api/admin/invitations/bulk-delete");
    await signIn(page, fixture.owner.email, fixture.password);
    await page.goto(
      `/invitations?search=${code}&status=ACTIVE&pageSize=2&page=2`,
    );
    const results = page.getByRole("region", { name: "Tabel undangan" });
    await expect(results.locator("tbody tr")).toHaveCount(2);
    const chosen = [];
    for (const item of items)
      if (await rowNamed(results, item.name).count()) chosen.push(item.id);
    expect(chosen).toHaveLength(2);
    await results
      .getByRole("checkbox", { name: "Pilih semua di halaman ini" })
      .check();
    const bar = page.getByRole("region", { name: "Pilihan undangan" });
    const open = bar.getByRole("button", { name: "Arsipkan…" });
    await open.click();
    const dialog = page.getByRole("alertdialog", {
      name: "Arsipkan 2 undangan?",
    });
    await expect(dialog).toContainText("Riwayatnya tetap tersedia");
    await dialog.getByRole("button", { name: "Batal" }).click();
    await expect(dialog).toHaveCount(0);
    expect(posts).toHaveLength(0);
    await open.click();
    await dialog
      .getByRole("button", { name: "Arsipkan 2 undangan" })
      .dblclick();
    await expect(toast(page, "2 undangan diarsipkan.")).toBeVisible();
    await expect(page).toHaveURL(/[?&]page=1(&|$)/);
    const params = new URL(page.url()).searchParams;
    expect(params.get("status")).toBe("ACTIVE");
    expect(params.get("search")).toBe(code);
    expect(params.get("pageSize")).toBe("2");
    await expect(bar).toHaveCount(0);
    expect(posts).toHaveLength(1);
    expect(JSON.parse(posts[0]!).ids.sort()).toEqual(chosen.sort());
    expect(deletes).toHaveLength(0);
    for (const item of items) {
      const row = await fixture.prisma.invitation.findUniqueOrThrow({
        where: { id: item.id },
      });
      expect(row.status).toBe(chosen.includes(item.id) ? "ARCHIVED" : "ACTIVE");
    }
    await page.goto(`/invitations?search=${code}&status=ARCHIVED`);
    await expect(results.locator("tbody tr")).toHaveCount(2);
    await results
      .getByRole("checkbox", { name: "Pilih semua di halaman ini" })
      .check();
    await expect(
      bar.getByRole("button", { name: "Hapus permanen…" }),
    ).toBeVisible();
    await expect(open).toHaveCount(0);
  } finally {
    await fixture.cleanup();
  }
});

test("OWNER deletes one invitation from its row menu and archived ones in bulk", async ({
  page,
}) => {
  const fixture = await createWorkflowFixture();
  const code = randomUUID().slice(0, 8);
  try {
    const active = await fixture.household(`Bulk active ${code}`, {
      pending: true,
    });
    const single = await fixture.household(`Bulk single ${code}`, {
      pending: true,
    });
    const archived = [];
    for (const n of [1, 2, 3, 4, 5])
      archived.push(
        await fixture.household(`Bulk archived ${code} ${n}`, {
          pending: true,
        }),
      );
    await fixture.prisma.invitation.updateMany({
      where: { id: { in: archived.map((item) => item.id) } },
      data: { status: "ARCHIVED", archivedAt: new Date() },
    });
    await fixture.prisma.guestMessage.create({
      data: { invitationId: archived[0]!.id, message: `Bulk wish ${code}` },
    });
    const exists = (id: string) =>
      fixture.prisma.invitation.count({ where: { id } });
    const posts = countPosts(page, "/api/admin/invitations/bulk-delete");

    await signIn(page, fixture.owner.email, fixture.password);
    await page.goto(`/invitations?search=${code}`);
    const results = page.getByRole("region", {
      name: "Hasil pencarian undangan",
    });

    // Single delete from the row menu, after the sharing items.
    await chooseRowAction(rowNamed(results, single.name), "Hapus…");
    const singleDialog = page.getByRole("alertdialog", {
      name: "Hapus undangan permanen?",
    });
    await expect(singleDialog).toContainText(single.name);
    await expect(
      singleDialog.getByRole("button", { name: "Batal" }),
    ).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(singleDialog).toHaveCount(0);
    expect(await exists(single.id)).toBe(1);
    await chooseRowAction(rowNamed(results, single.name), "Hapus…");
    await singleDialog
      .getByRole("button", { name: "Hapus undangan permanen" })
      .click();
    await expect(toast(page, "Undangan dihapus.")).toBeVisible();
    await expect(rowNamed(results, single.name)).toHaveCount(0);
    await expect(page).toHaveURL(`${origins.admin}/invitations?search=${code}`);
    expect(await exists(single.id)).toBe(0);

    const activeBox = rowNamed(results, active.name).getByRole("checkbox");
    await expect(activeBox).toBeEnabled();
    for (const item of archived.slice(0, 2))
      await results
        .getByRole("checkbox", { name: `Pilih ${item.name}`, exact: true })
        .check();
    await expect(activeBox).toBeDisabled();
    const bar = page.getByRole("region", { name: "Pilihan undangan" });
    await expect(bar).toContainText("2 dipilih");
    const open = () =>
      bar.getByRole("button", { name: "Hapus permanen…" }).click();
    const dialog = page.getByRole("alertdialog", {
      name: "Hapus 2 undangan permanen?",
    });
    await open();
    await expect(dialog).toContainText("2 undangan");
    await expect(dialog).toContainText("tidak dapat dibatalkan");
    await expect(dialog.getByRole("button", { name: "Batal" })).toBeFocused();
    await page.screenshot({ path: "test-results/bulk-delete-dialog-1280.png" });
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    expect(posts).toHaveLength(0);
    expect(await exists(archived[0]!.id)).toBe(1);

    await page.setViewportSize({ width: 375, height: 812 });
    await open();
    await expect(dialog.getByRole("button", { name: "Batal" })).toBeFocused();
    await page.screenshot({ path: "test-results/bulk-delete-dialog-375.png" });
    await dialog
      .getByRole("button", { name: "Hapus 2 undangan permanen" })
      .dblclick();
    await expect(toast(page, "2 undangan dihapus.")).toBeVisible();
    await expect(bar).toHaveCount(0);
    await page.setViewportSize({ width: 1280, height: 720 });
    for (const item of archived.slice(0, 2)) {
      await expect(rowNamed(results, item.name)).toHaveCount(0);
      expect(await exists(item.id)).toBe(0);
    }
    expect(posts).toHaveLength(1);
    expect(
      await fixture.prisma.guestMessage.count({
        where: { invitationId: archived[0]!.id },
      }),
    ).toBe(0);
    expect(await exists(active.id)).toBe(1);

    // Emptying the last page returns to the previous one with the filters kept.
    await page.goto(
      `/invitations?search=${code}&status=ARCHIVED&pageSize=2&page=2`,
    );
    await expect(results.getByRole("row")).toHaveCount(2);
    await results
      .getByRole("checkbox", { name: "Pilih semua di halaman ini" })
      .check();
    await bar.getByRole("button", { name: "Hapus permanen…" }).click();
    await page
      .getByRole("alertdialog", { name: "Hapus 1 undangan permanen?" })
      .getByRole("button", { name: "Hapus 1 undangan permanen" })
      .click();
    await expect(toast(page, "1 undangan dihapus.")).toBeVisible();
    await expect(page).toHaveURL(/[?&]page=1(&|$)/);
    const url = new URL(page.url());
    expect(url.searchParams.get("search")).toBe(code);
    expect(url.searchParams.get("status")).toBe("ARCHIVED");
    expect(url.searchParams.get("pageSize")).toBe("2");
    await expect(results.getByRole("row")).toHaveCount(3);
    expect(
      await fixture.prisma.invitation.count({
        where: { id: { in: archived.map((item) => item.id) } },
      }),
    ).toBe(2);

    // The last-page bulk delete removed exactly one of the remaining archived invitations.
    const lastPage = [];
    for (const item of archived.slice(2))
      if (!(await exists(item.id))) lastPage.push(item.id);
    expect(lastPage).toHaveLength(1);

    await page.goto("/settings/activity");
    const deleted = page
      .getByRole("region", { name: "Tabel aktivitas" })
      .getByRole("row")
      .filter({ hasText: "Menghapus undangan" })
      .filter({ hasText: fixture.owner.email });
    // One event per deleted invitation: the row-menu delete and both bulk deletes.
    await expect(deleted).toHaveCount(4);
    // The rows read "Undangan sudah dihapus"; each ID stays one click away.
    const ids: string[] = [];
    for (const row of await deleted.all()) {
      await row
        .getByRole("button", { name: "ID undangan" })
        .filter({ visible: true })
        .click();
      const tip = page.getByRole("dialog", { name: "ID undangan" });
      ids.push((await tip.innerText()).trim());
      await page.keyboard.press("Escape");
      await expect(tip).toBeHidden();
    }
    expect(ids.sort()).toEqual(
      [single.id, archived[0]!.id, archived[1]!.id, ...lastPage].sort(),
    );
  } finally {
    await fixture.cleanup();
  }
});

test("OWNER deletes visible and hidden Ucapan together", async ({ page }) => {
  const fixture = await createWorkflowFixture();
  const code = randomUUID().slice(0, 8);
  try {
    const household = await fixture.household(`Bulk wishes ${code}`, {
      pending: true,
    });
    const create = (message: string, isHidden = false) =>
      fixture.prisma.guestMessage.create({
        data: { invitationId: household.id, message, isHidden },
      });
    const visible = await create(`Visible wish ${code}`);
    const hidden = await create(`Hidden wish ${code}`, true);
    const kept = await create(`Kept wish ${code}`);
    const posts = countPosts(page, "/api/admin/messages/bulk-delete");

    await signIn(page, fixture.owner.email, fixture.password);
    await page.goto(`/messages?invitationId=${household.id}`);
    const table = page.getByRole("region", { name: "Tabel ucapan tamu" });
    for (const message of [visible, hidden])
      await rowNamed(table, message.message).getByRole("checkbox").check();
    const bar = page.getByRole("region", { name: "Pilihan ucapan" });
    await expect(bar).toContainText("2 dipilih");
    await bar.getByRole("button", { name: "Hapus permanen…" }).click();
    const dialog = page.getByRole("alertdialog", {
      name: "Hapus 2 ucapan permanen?",
    });
    await expect(dialog).toContainText("tersembunyi");
    await expect(dialog.getByRole("button", { name: "Batal" })).toBeFocused();
    await dialog
      .getByRole("button", { name: "Hapus 2 ucapan permanen" })
      .dblclick();
    await expect(toast(page, "2 ucapan dihapus.")).toBeVisible();
    await expect(table.getByRole("row")).toHaveCount(2);
    await expect(rowNamed(table, kept.message)).toBeVisible();
    expect(posts).toHaveLength(1);
    expect(
      await fixture.prisma.guestMessage.findMany({
        where: { invitationId: household.id },
        select: { id: true },
      }),
    ).toEqual([{ id: kept.id }]);

    await page.goto("/settings/activity");
    const entry = page
      .getByRole("region", { name: "Tabel aktivitas" })
      .getByRole("row")
      .filter({ hasText: "Menghapus 2 ucapan" })
      .filter({ hasText: fixture.owner.email });
    await expect(entry).toHaveCount(1);
    const text = await page.locator("main").innerText();
    expect(text.includes(code)).toBe(false);
  } finally {
    await fixture.cleanup();
  }
});
