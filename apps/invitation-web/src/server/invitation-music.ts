import "server-only";
import {
  getInvitationApiBaseUrl,
  guestAddressHeaders,
} from "./public-invitation";

export const musicApiPath = (credential: string) =>
  `/api/public/invitations/${encodeURIComponent(credential)}/music`;

export function isMusicTrack(value: unknown): value is string {
  return (
    typeof value === "string" &&
    (value === "default" ||
      /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(value))
  );
}

export async function retrieveInvitationMusic(credential: string) {
  try {
    const response = await fetch(
      new URL(musicApiPath(credential), getInvitationApiBaseUrl()),
      {
        headers: await guestAddressHeaders(),
        cache: "no-store",
        redirect: "error",
        signal: AbortSignal.timeout(1_500),
      },
    );
    if (!response.ok) return undefined;
    const { track, volume } = await response.json();
    if (
      !isMusicTrack(track) ||
      !Number.isInteger(volume) ||
      volume < 0 ||
      volume > 100
    )
      return undefined;
    return {
      src: `/i/${encodeURIComponent(credential)}/music/${track}`,
      volume: volume as number,
    };
  } catch {
    return undefined;
  }
}
