import { redirect } from "next/navigation";
import { getServerSession } from "../../src/auth/server-session";
import {
  AUTH_UNAVAILABLE,
  FORBIDDEN,
  returnPath,
} from "../../src/auth/auth-state";
import { LoginForm } from "../../components/login-form";
import { StandalonePage } from "../../components/standalone-page";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "../../components/ui/card";
export const metadata = { title: "Masuk" };

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ session?: string; next?: string }>;
}) {
  const session = await getServerSession();
  const query = await searchParams;
  const next = returnPath(query.next);
  if (session.kind === "authenticated") redirect(next ?? "/");
  return (
    <StandalonePage>
      <Card aria-labelledby="login-title" className="flex flex-col gap-6">
        <CardHeader className="text-center">
          <CardTitle asChild>
            <h1 id="login-title" className="text-xl">
              Masuk
            </h1>
          </CardTitle>
        </CardHeader>
        <CardContent>
          <LoginForm
            sessionEnded={query.session === "ended"}
            next={next}
            initialNotice={
              session.kind === "unavailable"
                ? AUTH_UNAVAILABLE
                : session.kind === "forbidden"
                  ? FORBIDDEN
                  : undefined
            }
          />
        </CardContent>
      </Card>
    </StandalonePage>
  );
}
