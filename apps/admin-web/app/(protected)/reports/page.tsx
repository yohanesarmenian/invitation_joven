import { redirect } from "next/navigation";
import { PageHeader } from "../../../components/page-header";
import { getServerSession } from "../../../src/auth/server-session";
import { isOwner } from "../../../src/auth/roles";
import { accountHome } from "../../../src/auth/navigation";
import { SESSION_ENDED_PATH } from "../../../src/auth/auth-state";
import { SessionUnavailable } from "../../../components/session-unavailable";
import { ReportsWorkspace } from "../../../components/reports-workspace";
import { CateringReports } from "../../../components/catering-reports";
import { RsvpPolicySettings } from "../../../components/rsvp-policy-settings";
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "../../../components/ui/tabs";
import { getReportsInitial } from "../../../src/reports/server-reports";
import { started } from "../../../src/started";
export const metadata = { title: "Laporan" };

// forceMount keeps filters and unsaved deadline edits when switching tabs.
const tabPanel =
  "flex min-w-0 flex-col gap-6 text-base data-[state=inactive]:hidden";

export default async function ReportsPage() {
  const read = started(getReportsInitial());
  const session = await getServerSession();
  if (session.kind === "unauthenticated") redirect(SESSION_ENDED_PATH);
  if (session.kind !== "authenticated")
    return <SessionUnavailable forbidden={session.kind === "forbidden"} />;
  if (session.auth.user.mustChangePassword) redirect("/account/password");
  if (!isOwner(session.auth.user.roles))
    redirect(accountHome(session.auth.user.roles));
  const initial = await read;
  return (
    <>
      <PageHeader title="Laporan" />
      <Tabs defaultValue="katering" className="gap-6">
        <TabsList variant="line" aria-label="Bagian laporan">
          <TabsTrigger value="katering">Katering</TabsTrigger>
          <TabsTrigger value="rsvp">RSVP</TabsTrigger>
        </TabsList>
        <TabsContent value="katering" forceMount className={tabPanel}>
          <CateringReports
            csrfToken={session.auth.csrfToken}
            initial={initial.catering}
          />
        </TabsContent>
        <TabsContent value="rsvp" forceMount className={tabPanel}>
          <RsvpPolicySettings
            csrfToken={session.auth.csrfToken}
            initial={initial.policy}
          />
          <ReportsWorkspace initial={initial.rsvp} />
        </TabsContent>
      </Tabs>
    </>
  );
}
