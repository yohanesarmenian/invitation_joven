import type { ApiComponents } from "@wedding-invitation/api-client/src/index";

export type MusicSettings = ApiComponents["schemas"]["AdminInvitationMusicDto"];

export function musicSettings(value: unknown): MusicSettings {
  if (!value || typeof value !== "object") throw new Error("Invalid settings");
  const state = value as Partial<MusicSettings>;
  if (
    typeof state.enabled !== "boolean" ||
    typeof state.volume !== "number" ||
    !Number.isInteger(state.volume) ||
    state.volume < 0 ||
    state.volume > 100 ||
    (state.track !== "default" && state.track !== "uploaded") ||
    typeof state.version !== "number" ||
    !Number.isInteger(state.version) ||
    state.version < 1 ||
    (state.uploadedId !== null &&
      (typeof state.uploadedId !== "string" ||
        !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(
          state.uploadedId,
        ))) ||
    (state.track === "uploaded" && !state.uploadedId)
  )
    throw new Error("Invalid settings");
  return state as MusicSettings;
}

export const isMusicSettings = (value: unknown): value is MusicSettings => {
  try {
    musicSettings(value);
    return true;
  } catch {
    return false;
  }
};
