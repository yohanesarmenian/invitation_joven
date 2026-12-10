import { expect, it } from "vitest";
import {
  messageListHref,
  messageQueryString,
  parseMessageQuery,
} from "../src/messages/query";
import { messageItem } from "./message-fixtures";

it("parses default message list query", () => {
  expect(parseMessageQuery({})).toEqual({
    page: 1,
    pageSize: 25,
    sortBy: "createdAt",
    sortOrder: "desc",
    hidden: "all",
  });
});

it("preserves supported filters and scoped invitation id", () => {
  const query = parseMessageQuery({
    page: "2",
    pageSize: "10",
    sortBy: "createdAt",
    sortOrder: "asc",
    hidden: "hidden",
    invitationId: messageItem.invitation.id,
  });
  expect(query).toMatchObject({
    page: 2,
    pageSize: 10,
    sortBy: "createdAt",
    sortOrder: "asc",
    hidden: "hidden",
    invitationId: messageItem.invitation.id,
  });
  expect(messageQueryString(query!, { scopedPath: true })).not.toContain(
    "invitationId",
  );
  expect(messageListHref(query!, 3)).toContain("page=3");
});

it("accepts the post-delete notice flag without keeping it in links", () => {
  const query = parseMessageQuery({ deleted: "1", hidden: "hidden" });
  expect(query).toMatchObject({ hidden: "hidden" });
  expect(messageListHref(query!, 1)).not.toContain("deleted");
});

it.each([
  { hidden: "maybe" },
  { invitationId: "not-a-uuid" },
  { sortBy: "message" },
  { pageSize: "101" },
  { page: "0" },
  { search: "x".repeat(101) },
  { q: "guest" },
  { unknown: "1" },
])("rejects unsupported message query %#", (params) => {
  expect(parseMessageQuery(params)).toBeNull();
});

it("keeps a trimmed search in list links and drops an empty one", () => {
  const query = parseMessageQuery({ search: "  Budi  " });
  expect(query).toMatchObject({ search: "Budi" });
  expect(messageListHref(query!, 1)).toContain("search=Budi");
  expect(parseMessageQuery({ search: "  " })).not.toHaveProperty("search");
});

it("counts search length in characters, not UTF-16 units", () => {
  expect(parseMessageQuery({ search: "😀".repeat(100) })).toMatchObject({
    search: "😀".repeat(100),
  });
});
