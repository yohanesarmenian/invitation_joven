import { redirect } from "next/navigation";
import { getDashboard } from "../src/dashboard/server-dashboard";
import { SESSION_ENDED_PATH } from "../src/auth/auth-state";
import { Dashboard, DashboardError } from "./dashboard";

export async function DashboardContent({
  read = getDashboard(),
}: {
  read?: ReturnType<typeof getDashboard>;
} = {}) {
  const result = await read;
  if (result.kind === "unauthenticated") redirect(SESSION_ENDED_PATH);
  if (result.kind !== "ready")
    return <DashboardError forbidden={result.kind === "forbidden"} />;
  return <Dashboard data={result.data} />;
}
