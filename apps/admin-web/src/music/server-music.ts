import "server-only";
import { clientForRead } from "../invitations/server-invitations";
import { optionalRead } from "../server-read-log";
import { isMusicSettings } from "./contract";

export async function getMusicInitial() {
  return optionalRead(
    "invitationMusic",
    clientForRead().then((client) => client.GET("/api/admin/invitation-music")),
    isMusicSettings,
  );
}
