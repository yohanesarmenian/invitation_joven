import type { InvitationQuery } from "../src/invitations/query";
import type { RsvpQuery } from "../src/rsvps/query";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Label } from "./ui/label";

export function ListPageSize({
  action,
  query,
}: {
  action: "/invitations" | "/rsvps";
  query: InvitationQuery | RsvpQuery;
}) {
  return (
    <form action={action} method="get" className="list-page-size">
      {Object.entries(query).map(([key, value]) =>
        key !== "page" && key !== "pageSize" && value !== undefined ? (
          <input key={key} type="hidden" name={key} value={value} />
        ) : null,
      )}
      <input type="hidden" name="page" value="1" />
      <Label htmlFor="pageSize">Per halaman</Label>
      <Input
        id="pageSize"
        name="pageSize"
        type="number"
        min={1}
        max={100}
        required
        defaultValue={query.pageSize}
      />
      <Button variant="secondary" type="submit">
        Tampilkan
      </Button>
    </form>
  );
}
