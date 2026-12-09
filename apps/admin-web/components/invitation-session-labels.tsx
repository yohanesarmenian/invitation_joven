import type { AdminInvitationListResponse } from "@wedding-invitation/api-client/src/index";

type Session =
  AdminInvitationListResponse["items"][number]["eligibleEvents"][number];

export function InvitationSessionLabels({
  sessions,
  empty,
}: {
  sessions: Session[];
  empty: string;
}) {
  if (!sessions.length) return <span>{empty}</span>;
  return (
    <ul className="m-0 flex list-none flex-wrap gap-1 p-0" aria-label="Acara">
      {sessions.map((session) => (
        <li
          key={session.id}
          className="max-w-full min-w-0 rounded-sm bg-muted px-1.5 py-0.5 text-[0.8125rem] wrap-anywhere"
        >
          {session.name}
          {!session.isActive && <span> · Tidak aktif</span>}
        </li>
      ))}
    </ul>
  );
}
