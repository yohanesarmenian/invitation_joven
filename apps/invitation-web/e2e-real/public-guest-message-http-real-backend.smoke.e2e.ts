import { createHash, randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import {
  readSmokeState,
  runFixtureCli,
  type SmokeMessageState,
} from "./smoke-fixture";

// Use the compiled API without opening the invitation: the retrieval smoke
// independently checks the exact change in its recorded open count.
const REAL_API_BASE_URL = "http://127.0.0.1:4000";

function wishes(credential: string, body?: unknown) {
  return fetch(
    `${REAL_API_BASE_URL}/api/public/invitations/${credential}/wishes`,
    body === undefined
      ? {}
      : {
          method: "PUT",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
        },
  );
}

function wish(expectedRevision: number, message: string) {
  return {
    expectedRevision,
    message,
    nameMode: "ANONYMOUS",
    submissionId: randomUUID(),
  };
}

function rows() {
  return runFixtureCli<SmokeMessageState>("message-state").messages;
}

test.beforeEach(() => {
  runFixtureCli("reset-messages");
});

test("real API: create, replay and edit leave one wish and one current card", async () => {
  const { publicCredential } = readSmokeState();
  const first = {
    ...wish(0, "  First line\nSecond line  "),
    nameMode: "CUSTOM",
    authorName: "  Smoke Author  ",
  };
  const initial = { own: null, multipleLegacy: false, cards: [] };
  expect(await (await wishes(publicCredential)).json()).toEqual(initial);
  const saved = await wishes(publicCredential, first);
  expect(saved.status).toBe(200);
  const card = {
    message: "First line\nSecond line",
    authorName: "Smoke Author",
  };
  const initialSave = {
    own: { ...card, revision: 1, published: true, nameMode: "CUSTOM" },
    multipleLegacy: false,
    cards: [card],
  };
  expect(await saved.json()).toEqual(initialSave);
  expect(await (await wishes(publicCredential, first)).json()).toEqual(
    initialSave,
  );
  const [original] = rows();
  expect(original?.messageSha256).toBe(
    createHash("sha256").update(card.message).digest("hex"),
  );
  const edit = wish(1, "A different wish");
  const anonymous = { message: edit.message, authorName: null };
  const edited = {
    own: { ...anonymous, nameMode: "ANONYMOUS", revision: 2, published: true },
    multipleLegacy: false,
    cards: [anonymous],
  };
  expect(await (await wishes(publicCredential, edit)).json()).toEqual(edited);
  expect((await wishes(publicCredential, wish(1, "Stale draft"))).status).toBe(
    409,
  );
  expect(
    (await wishes(publicCredential, { ...edit, message: "Changed replay" }))
      .status,
  ).toBe(409);
  expect(await (await wishes(publicCredential)).json()).toEqual(edited);
  expect(rows().map((row) => row.id)).toEqual([original!.id]);
});

test("real API: invalid input is rejected and Unicode limits count code points", async () => {
  const { publicCredential, invitationId } = readSmokeState();
  const valid = {
    ...wish(0, "😀".repeat(1000)),
    nameMode: "CUSTOM",
    authorName: "😀".repeat(100),
  };
  for (const invalid of [
    { ...valid, message: "   " },
    { ...valid, message: null },
    { ...valid, message: 42 },
    { ...valid, authorName: " " },
    { ...valid, invitationId },
    { ...valid, nameMode: null },
    { ...valid, message: valid.message + "😀" },
    { ...valid, authorName: valid.authorName + "😀" },
  ]) {
    const rejected = await wishes(publicCredential, invalid);
    expect(rejected.status).toBe(400);
  }
  expect(rows()).toHaveLength(0);
  expect((await wishes(publicCredential, valid)).status).toBe(200);
  expect(rows()).toMatchObject([
    { messageCodePoints: 1000, authorNameCodePoints: 100 },
  ]);
});

test("real API: unknown and archived invitation links have the same unavailable response", async () => {
  const { publicCredential } = readSmokeState();
  runFixtureCli("set-invitation-status", ["archived"]);
  try {
    for (const payload of [undefined, wish(0, "Synthetic wish")]) {
      const unknown = await wishes("Z".repeat(43), payload);
      const archived = await wishes(publicCredential, payload);
      expect(unknown.status).toBe(404);
      expect(archived.status).toBe(404);
      expect((await archived.json()).error).toEqual(
        (await unknown.json()).error,
      );
    }
    expect(rows()).toHaveLength(0);
  } finally {
    runFixtureCli("set-invitation-status", ["active"]);
  }
});

async function fetchRsvp(
  publicCredential: string,
): Promise<Record<string, unknown>> {
  const response = await fetch(
    `${REAL_API_BASE_URL}/api/public/invitations/${publicCredential}/rsvp`,
  );

  expect(response.status).toBe(200);

  return (await response.json()) as Record<string, unknown>;
}

async function putRsvp(
  publicCredential: string,
  body: unknown,
): Promise<Record<string, unknown>> {
  const response = await fetch(
    `${REAL_API_BASE_URL}/api/public/invitations/${publicCredential}/rsvp`,
    {
      body: JSON.stringify(body),
      headers: { "content-type": "application/json" },
      method: "PUT",
    },
  );

  expect(response.status).toBe(200);

  return (await response.json()) as Record<string, unknown>;
}

test("real API: the same wish stays editable after RSVP changes and the RSVP deadline", async () => {
  const { publicCredential, eventId, inviteeId } = readSmokeState();
  const saveRevision = async (revision: number) => {
    const response = await wishes(
      publicCredential,
      wish(revision, `RSVP-independent wish ${revision}`),
    );
    expect(response.status).toBe(200);
    expect((await response.json()).own.revision).toBe(revision + 1);
  };
  runFixtureCli("reset-rsvp");
  await saveRevision(0);
  // Accepted RSVP without a digital attendance credential.
  const accepted = await putRsvp(publicCredential, {
    attendees: [{ inviteeId, quantity: 1, type: "NAMED_INVITEE" }],
    dietaryNotes: "Smoke smoke-free household",
    eventSelections: [{ attending: true, eventId, expectedAttendeeCount: 1 }],
    expectedVersion: null,
    status: "ACCEPTED",
  });
  const acceptedRsvp = accepted.rsvp as Record<string, unknown>;
  expect(acceptedRsvp.status).toBe("ACCEPTED");
  expect(acceptedRsvp.version).toBe(1);
  expect(accepted.checkinPass).toBeNull();
  await saveRevision(1);
  const canonicalAfterAccept = await fetchRsvp(publicCredential);
  expect(canonicalAfterAccept.rsvp).toEqual(accepted.rsvp);
  expect(canonicalAfterAccept.checkinPass).toBeNull();

  const declined = await putRsvp(publicCredential, {
    attendees: [],
    dietaryNotes: null,
    eventSelections: [],
    expectedVersion: 1,
    status: "DECLINED",
  });

  expect((declined.rsvp as Record<string, unknown>).status).toBe("DECLINED");
  expect(declined.checkinPass).toBe(null);

  await saveRevision(2);

  const canonicalAfterDecline = await fetchRsvp(publicCredential);

  expect(canonicalAfterDecline.rsvp).toEqual(declined.rsvp);
  expect(canonicalAfterDecline.checkinPass).toBe(null);

  // Past RSVP deadline while the invitation stays ACTIVE: RSVP mutation closes,
  // guest messages do not.
  runFixtureCli<{ status: string }>("set-deadline", ["past"]);

  try {
    const closedResponse = await fetch(
      `${REAL_API_BASE_URL}/api/public/invitations/${publicCredential}/rsvp`,
      {
        body: JSON.stringify({
          attendees: [],
          dietaryNotes: null,
          eventSelections: [],
          expectedVersion: 2,
          status: "ACCEPTED",
        }),
        headers: { "content-type": "application/json" },
        method: "PUT",
      },
    );
    const closedBody = (await closedResponse.json()) as Record<string, unknown>;

    // The RSVP cutoff still closes RSVP mutation...
    expect(closedResponse.status).toBe(422);
    expect((closedBody.error as Record<string, unknown>).code).toBe(
      "RSVP_DEADLINE_PASSED",
    );

    await saveRevision(3);
  } finally {
    runFixtureCli<{ status: string }>("set-deadline", ["none"]);
  }

  expect(rows()).toHaveLength(1);
  runFixtureCli("reset-rsvp");
});
