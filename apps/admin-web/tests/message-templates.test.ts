import { describe, expect, it, vi } from "vitest";
import { CSRF_STALE_EVENT } from "../src/auth/session-expiry";
import {
  AS_ASSIGNED,
  bulkAssignPlan,
  compatible,
  copyName,
  createMessageTemplate,
  formTemplateOptions,
  formTemplateProblem,
  formTemplateRequest,
  GENERAL_CHOICE,
  isMessageTemplateLibrary,
  resolveShare,
  shareChange,
  shareChoices,
  sideDefaultOptions,
  templateFilterOptions,
  templateOption,
  type BulkRow,
  type MessageTemplate,
  type ShareContext,
} from "../src/invitations/message-templates";
import { TANPA_RSVP_MESSAGE } from "../src/invitations/message-template";
import { exportQuery } from "../components/invitation-messages-download";
import { auth, failure, json } from "./fixtures";

const at = "2026-12-01T00:00:00.000Z";
const template = (
  id: string,
  side: MessageTemplate["side"],
  archived = false,
): MessageTemplate => ({
  id: `bbbbbbbb-bbbb-4bbb-8bbb-00000000000${id}`,
  name: `T${id}`,
  side,
  body: `body ${id}`,
  version: 1,
  archivedAt: archived ? at : null,
  assignedCount: 0,
  isDefaultFor: [],
  createdAt: at,
  updatedAt: at,
});
const groom = template("1", "GROOM");
const any = template("2", null);
const bride = template("3", "BRIDE");
const old = template("4", "GROOM", true);
const context = (over: Partial<ShareContext> = {}): ShareContext => ({
  name: "Budi",
  side: "GROOM",
  assigned: null,
  general: "general",
  templates: [groom, any, bride, old],
  ...over,
});
const assignedTo = (t: MessageTemplate) => ({
  id: t.id,
  name: t.name,
  side: t.side,
  archived: t.archivedAt !== null,
});

it("treats a side-less template or invitation as compatible with anything", () => {
  expect(compatible(null, "BRIDE")).toBe(true);
  expect(compatible("GROOM", null)).toBe(true);
  expect(compatible("GROOM", "GROOM")).toBe(true);
  expect(compatible("GROOM", "BRIDE")).toBe(false);
});

it("names a duplicate within the 80-character limit", () => {
  expect(copyName("Kerabat")).toBe("Salinan Kerabat");
  expect(copyName("x".repeat(80))).toHaveLength(80);
  expect(copyName(`${"x".repeat(71)} y`)).toBe(`Salinan ${"x".repeat(71)}`);
});

it("offers side defaults only from active compatible templates", () => {
  expect(sideDefaultOptions([groom, any, bride, old], "GROOM")).toEqual([
    groom,
    any,
  ]);
});

it("lists template filters with unassigned first, archived marked, and an unknown selection kept", () => {
  const options = [
    { id: groom.id, name: "Pria", archived: false, side: null },
    { id: old.id, name: "Lama", archived: true, side: null },
  ];
  expect(templateFilterOptions(options)).toEqual([
    ["UNASSIGNED", "Belum ada template (pesan umum)"],
    [groom.id, "Pria"],
    [old.id, "Lama (diarsipkan)"],
  ]);
  expect(templateFilterOptions(options, bride.id)[1]).toEqual([
    bride.id,
    "Template tidak tersedia",
  ]);
});

describe("sharing", () => {
  it("uses the assignment, even archived, else pesan umum", () => {
    expect(resolveShare(context(), AS_ASSIGNED)).toEqual({
      label: "Pesan umum",
      body: "general",
    });
    expect(
      resolveShare(context({ assigned: assignedTo(old) }), AS_ASSIGNED),
    ).toEqual({ label: "T4 (diarsipkan)", body: "body 4" });
  });

  it("offers pesan umum, active compatible templates and the assignment as one-time choices", () => {
    expect(
      shareChoices(context({ assigned: assignedTo(old) })).map(([id]) => id),
    ).toEqual([GENERAL_CHOICE, groom.id, any.id, old.id]);
    expect(resolveShare(context(), bride.id)).toBeNull();
    expect(resolveShare(context(), GENERAL_CHOICE)?.label).toBe("Pesan umum");
  });

  it("goes stale on a new link, a new assignment, a vanished choice or new content", () => {
    const before = { context: context(), link: "l", version: 1 };
    expect(shareChange(before, { ...before }, AS_ASSIGNED)).toBeNull();
    expect(shareChange(before, { ...before, version: 2 }, AS_ASSIGNED)).toBe(
      "link",
    );
    expect(
      shareChange(
        before,
        { ...before, context: context({ assigned: assignedTo(groom) }) },
        AS_ASSIGNED,
      ),
    ).toBe("assignment");
    expect(
      shareChange(
        before,
        { ...before, context: context({ templates: [any] }) },
        groom.id,
      ),
    ).toBe("choice");
    expect(
      shareChange(
        before,
        { ...before, context: context({ general: "changed" }) },
        AS_ASSIGNED,
      ),
    ).toBe("content");
  });
});

it("validates the library response", () => {
  const library = {
    general: { template: "x" },
    templates: [groom],
    sideDefaults: { GROOM: groom.id, BRIDE: null, SHARED: null },
  };
  expect(isMessageTemplateLibrary(library)).toBe(true);
  expect(
    isMessageTemplateLibrary({ ...library, sideDefaults: { GROOM: "x" } }),
  ).toBe(false);
  expect(
    isMessageTemplateLibrary({
      ...library,
      templates: [{ ...groom, isDefaultFor: ["OTHER"] }],
    }),
  ).toBe(false);
});

it("never resends a write after a CSRF rejection, even if another account now holds the session", async () => {
  const otherAccount = { ...auth, user: { ...auth.user, id: "other-user" } };
  const fetchMock = vi
    .fn()
    .mockResolvedValueOnce(failure("CSRF_INVALID", 403))
    .mockResolvedValue(json(otherAccount));
  const stale = vi.fn();
  const page = new EventTarget();
  page.addEventListener(CSRF_STALE_EVENT, stale);
  vi.stubGlobal("window", page);
  vi.stubGlobal("fetch", fetchMock);
  vi.stubGlobal(
    "Request",
    class extends Request {
      constructor(input: RequestInfo | URL, init?: RequestInit) {
        super(
          typeof input === "string"
            ? new URL(input, "http://localhost:3001")
            : input,
          init,
        );
      }
    },
  );
  try {
    const result = await createMessageTemplate(
      { name: "Keluarga", side: null, body: "Halo [link undangan]" },
      "old",
    );
    expect(result).toEqual({ kind: "csrf" });
    // One POST, no session read and no resend: the session guard decides, per account.
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(stale).toHaveBeenCalledTimes(1);
  } finally {
    vi.unstubAllGlobals();
  }
});

it("builds one export query for the count and the download", () => {
  expect(exportQuery("", "")).toBe("");
  expect(exportQuery("BRIDE", "", "FATHER")).toBe("?side=BRIDE&inviter=FATHER");
  expect(exportQuery("UNASSIGNED", groom.id)).toBe(
    `?side=UNASSIGNED&messageTemplate=${groom.id}`,
  );
});

describe("bulk assignment", () => {
  const row = (n: number, over: Partial<BulkRow> = {}): BulkRow => ({
    id: `row-${n}`,
    name: `Undangan ${n}`,
    side: "GROOM",
    updatedAt: at,
    messageTemplate: null,
    ...over,
  });
  const opt = templateOption;

  it("counts replaced and unchanged rows for an assignment", () => {
    expect(
      bulkAssignPlan(
        [
          row(1),
          row(2, { messageTemplate: assignedTo(groom) }),
          row(3, { messageTemplate: assignedTo(any) }),
          row(4, { side: null, messageTemplate: assignedTo(old) }),
        ],
        opt(groom),
      ),
    ).toEqual({ kind: "ready", affected: 3, replaced: 2, unchanged: 1 });
  });

  it("counts cleared rows when emptying the template", () => {
    expect(
      bulkAssignPlan(
        [row(1), row(2, { messageTemplate: assignedTo(groom) })],
        null,
      ),
    ).toEqual({ kind: "ready", affected: 1, replaced: 1, unchanged: 1 });
  });

  it("blocks the whole selection instead of applying to a subset", () => {
    const misfit = bulkAssignPlan(
      [row(1), row(2, { side: "BRIDE" }), row(3, { side: null })],
      opt(groom),
    );
    expect(misfit.kind === "blocked" && misfit.reason).toContain(
      "khusus pihak Mempelai Pria, sedangkan 1 undangan terpilih pihak lain",
    );
    expect(bulkAssignPlan([row(1, { side: "BRIDE" })], opt(any)).kind).toBe(
      "ready",
    );
    expect(bulkAssignPlan([row(1)], opt(old)).kind).toBe("blocked");
    expect(bulkAssignPlan([], null).kind).toBe("blocked");
    expect(
      bulkAssignPlan(
        [row(1, { messageTemplate: assignedTo(groom) })],
        opt(groom),
      ),
    ).toEqual({
      kind: "blocked",
      reason: "Semua undangan terpilih sudah memakai T1.",
    });
  });
});

describe("invitation form template choice", () => {
  const all = [groom, any, bride, old].map(templateOption);

  it("offers active templates for the side and keeps the current one", () => {
    expect(formTemplateOptions(all, "GROOM", null)).toEqual([
      [groom.id, "T1"],
      [any.id, "T2"],
    ]);
    expect(formTemplateOptions(all, null, null).map(([id]) => id)).toEqual([
      groom.id,
      any.id,
      bride.id,
    ]);
    expect(formTemplateOptions(all, "BRIDE", assignedTo(old))).toEqual([
      [any.id, "T2"],
      [bride.id, "T3"],
      [old.id, "T4 (diarsipkan)"],
    ]);
    // A side change keeps the unsaved choice listed so its error has something to point at.
    expect(
      formTemplateOptions(all, "BRIDE", null, groom.id).map(([id]) => id),
    ).toEqual([groom.id, any.id, bride.id]);
  });

  it("explains an incompatible choice instead of clearing it", () => {
    expect(formTemplateProblem(all, "BRIDE", groom.id, null)).toBe(
      "T1 khusus pihak Mempelai Pria. Pilih template lain atau pesan umum.",
    );
    expect(formTemplateProblem(all, "GROOM", groom.id, null)).toBeNull();
    expect(formTemplateProblem(all, "BRIDE", "", null)).toBeNull();
    expect(
      formTemplateProblem(all, "GROOM", old.id, assignedTo(old)),
    ).toBeNull();
    expect(formTemplateProblem(all, "GROOM", old.id, null)).toBe(
      "T4 sudah diarsipkan. Pilih template lain.",
    );
  });

  it("sends a template only when it was chosen from a loaded list", () => {
    // Unavailable (null) or manager (undefined): nothing is sent, so the saved assignment stays.
    expect(formTemplateRequest(null, "GROOM", "", assignedTo(groom))).toEqual({
      problem: null,
    });
    expect(formTemplateRequest(undefined, "BRIDE", "", null)).toEqual({
      problem: null,
    });
    // Unchanged is left out; a change (also to pesan umum) is sent.
    expect(
      formTemplateRequest(all, "GROOM", groom.id, assignedTo(groom)),
    ).toEqual({ problem: null });
    expect(formTemplateRequest(all, "GROOM", "", assignedTo(groom))).toEqual({
      problem: null,
      messageTemplateId: null,
    });
    expect(formTemplateRequest(all, "GROOM", any.id, null)).toEqual({
      problem: null,
      messageTemplateId: any.id,
    });
    expect(formTemplateRequest(all, "BRIDE", "", null)).toEqual({
      problem: null,
    });
    expect(formTemplateRequest(all, "BRIDE", groom.id, null).problem).toBe(
      formTemplateProblem(all, "BRIDE", groom.id, null),
    );
  });
});

it("shares the recorded answer instead of any template once the family has answered", () => {
  const answered = context({
    assigned: assignedTo(groom),
    recorded: { label: "Konfirmasi kehadiran", template: "Halo [nama]" },
  });
  for (const choice of [AS_ASSIGNED, GENERAL_CHOICE, any.id])
    expect(resolveShare(answered, choice)).toEqual({
      label: "Konfirmasi kehadiran",
      body: "Halo [nama]",
    });
  expect(
    resolveShare(
      context({
        assigned: assignedTo(groom),
        recorded: {
          label: "Undangan tanpa RSVP",
          template: TANPA_RSVP_MESSAGE,
        },
      }),
      AS_ASSIGNED,
    ),
  ).toEqual({ label: "Undangan tanpa RSVP", body: TANPA_RSVP_MESSAGE });
  const share = { context: answered, link: "l", version: 1 };
  expect(
    shareChange(
      share,
      {
        ...share,
        context: {
          ...answered,
          recorded: {
            label: "Konfirmasi kehadiran",
            template: "Halo lagi [nama]",
          },
        },
      },
      AS_ASSIGNED,
    ),
  ).toBe("content");
});
