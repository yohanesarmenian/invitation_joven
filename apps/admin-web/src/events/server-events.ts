import "server-only";
import { cookies } from "next/headers";
import { createInvitationApiClient } from "@wedding-invitation/api-client/src/index";
import { getAdminApiBaseUrl } from "../auth/api-config";
import { logReadFailure } from "../server-read-log";
import { isEventCatalog, type ManagedEventOverview } from "./contract";

export type EventCatalogResult =
  | { kind: "ready"; items: ManagedEventOverview[] }
  | { kind: "unauthenticated" | "forbidden" | "unavailable" };

export async function getEventCatalog(): Promise<EventCatalogResult> {
  try {
    const name =
      process.env.NODE_ENV === "production"
        ? "__Host-admin_session"
        : "admin_session";
    const cookie = (await cookies()).get(name);
    const client = createInvitationApiClient({ baseUrl: getAdminApiBaseUrl() });
    const { data, response } = await client.GET("/api/admin/event-management", {
      cache: "no-store",
      redirect: "error",
      headers: cookie ? { Cookie: `${name}=${cookie.value}` } : {},
    });
    if (response.status === 401) return { kind: "unauthenticated" };
    if (response.status === 403) return { kind: "forbidden" };
    return response.status === 200 && isEventCatalog(data)
      ? { kind: "ready", items: data.items }
      : { kind: "unavailable" };
  } catch (error) {
    logReadFailure("getEventCatalog", error);
    return { kind: "unavailable" };
  }
}
