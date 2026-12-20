import type { ApiComponents } from "@wedding-invitation/api-client/src/index";

export type EventFields = ApiComponents["schemas"]["EventFieldsDto"];
export type ManagedEvent = ApiComponents["schemas"]["ManagedEventDto"];
export type ManagedEventOverview =
  ApiComponents["schemas"]["ManagedEventOverviewDto"];
export type EventOverview = ApiComponents["schemas"]["EventOverviewDto"];

const object = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v);
const nullableText = (v: unknown) => v === null || typeof v === "string";
const integer = (v: unknown) => Number.isSafeInteger(v) && Number(v) >= 0;
export function isManagedEvent(v: unknown): v is ManagedEvent {
  return (
    object(v) &&
    typeof v.id === "string" &&
    /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(v.id) &&
    typeof v.slug === "string" &&
    typeof v.name === "string" &&
    [v.description, v.venueName, v.address, v.googleMapsUrl].every(
      nullableText,
    ) &&
    [v.startsAt, v.endsAt].every(
      (t) =>
        t === null || (typeof t === "string" && Number.isFinite(Date.parse(t))),
    ) &&
    integer(v.displayOrder) &&
    integer(v.version) &&
    Number(v.version) > 0 &&
    typeof v.isActive === "boolean" &&
    typeof v.rsvpRequired === "boolean" &&
    object(v.usage) &&
    [v.usage.invitations, v.usage.rsvps, v.usage.checkins].every(integer)
  );
}
export function isEventCatalog(
  v: unknown,
): v is { items: ManagedEventOverview[] } {
  return (
    object(v) &&
    Array.isArray(v.items) &&
    v.items.every((item: unknown) => {
      if (!object(item)) return false;
      const overview = item.overview;
      return (
        isManagedEvent(item) &&
        object(overview) &&
        [
          overview.activeEligibleHouseholds,
          overview.acceptedHouseholds,
          overview.confirmedPeople,
        ].every(integer) &&
        [overview.parking, overview.rundown].every((state) =>
          ["missing", "draft", "published", "changed", "unavailable"].includes(
            typeof state === "string" ? state : "",
          ),
        )
      );
    })
  );
}
