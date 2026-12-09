import type { InvitationQuery } from "../src/invitations/query";
import type { RsvpQuery } from "../src/rsvps/query";
import { Button } from "./ui/button";
import { Field, FieldLabel } from "./ui/field";
import { Input } from "./ui/input";
import { ListToolbar } from "./list-toolbar";

export function ListPageSize({
  action,
  query,
}: {
  action: "/invitations" | "/rsvps";
  query: InvitationQuery | RsvpQuery;
}) {
  return (
    <form action={action} method="get">
      {Object.entries(query).map(([key, value]) =>
        key !== "page" && key !== "pageSize" && value !== undefined ? (
          <input key={key} type="hidden" name={key} value={value} />
        ) : null,
      )}
      <input type="hidden" name="page" value="1" />
      <ListToolbar>
        <Field className="w-28">
          <FieldLabel htmlFor="pageSize">Per halaman</FieldLabel>
          <Input
            id="pageSize"
            name="pageSize"
            type="number"
            min={1}
            max={100}
            required
            defaultValue={query.pageSize}
          />
        </Field>
        <Button variant="secondary" type="submit">
          Tampilkan
        </Button>
      </ListToolbar>
    </form>
  );
}
