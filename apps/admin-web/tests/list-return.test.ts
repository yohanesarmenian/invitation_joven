import { expect, it } from "vitest";
import { readListReturn, withListReturn } from "../lib/list-return";
import { breadcrumbTrail } from "../lib/navigation";

const id = "11111111-1111-4111-8111-111111111111";
const detail = `/invitations/${id}`;

it.each([
  [
    detail,
    "/invitations?page=2&pageSize=10&sortBy=displayName&sortOrder=asc&status=ACTIVE",
  ],
  [
    detail,
    "/messages?page=2&pageSize=5&sortBy=createdAt&sortOrder=asc&hidden=all",
  ],
  [`${detail}/edit`, "/pengiriman?search=a&status=PENDING"],
  [`/rsvps/${id}`, "/rsvps?page=2&pageSize=5&sortBy=status&sortOrder=asc"],
])("keeps the canonical list URL on %s", (pathname, back) => {
  expect(readListReturn(pathname, back)?.href).toBe(back);
});

it("rebuilds with the list's own builder, dropping notice flags", () => {
  expect(readListReturn(detail, "/invitations?created=1&page=3")).toEqual({
    section: "/invitations",
    href: "/invitations?page=3&pageSize=25&sortBy=createdAt&sortOrder=desc",
  });
  expect(readListReturn(detail, "/pengiriman?page=1")?.href).toBe(
    "/pengiriman",
  );
});

it.each([
  [detail, null],
  [detail, "https://evil.example/invitations"],
  [detail, "//evil.example/invitations"],
  [detail, "/\\evil.example/invitations"],
  [detail, "/\\["],
  [detail, "/\t/evil.example/invitations"],
  [detail, "/\t/["],
  [detail, "invitations"],
  [detail, "/invitations?unknown=1"],
  [detail, "/invitations?page=1&page=2"],
  [detail, "/invitations?page=0"],
  [detail, "/invitations#x"],
  [detail, "/settings/staff"],
  [detail, "/rsvps?page=2"],
  [`/rsvps/${id}`, "/invitations"],
  ["/settings/staff", "/invitations"],
])("drops %s ← %s", (pathname, back) => {
  expect(readListReturn(pathname, back)).toBeNull();
});

it("reads one browser `getAll` value and drops a repeated back like the server does", () => {
  const back =
    "/invitations?page=2&pageSize=10&sortBy=displayName&sortOrder=asc";
  expect(readListReturn(detail, [back])?.href).toBe(back);
  expect(readListReturn(detail, [])).toBeNull();
  expect(readListReturn(detail, [back, "/invitations"])).toBeNull();
});

it("encodes the return target and keeps a hash last", () => {
  expect(
    withListReturn(`${detail}#eligible-events-title`, "/pengiriman?search=a"),
  ).toBe(`${detail}?back=%2Fpengiriman%3Fsearch%3Da#eligible-events-title`);
  expect(withListReturn(`${detail}?updated=1`, undefined)).toBe(
    `${detail}?updated=1`,
  );
});

it("names the originating list in the trail and keeps it on the detail crumb", () => {
  const back =
    "/messages?page=2&pageSize=5&sortBy=createdAt&sortOrder=asc&hidden=all";
  expect(
    breadcrumbTrail(`${detail}/edit`, { section: "/messages", href: back }),
  ).toEqual([
    { label: "Tamu" },
    { label: "Ucapan", href: back },
    { label: "Detail", href: withListReturn(detail, back) },
    { label: "Ubah" },
  ]);
});
