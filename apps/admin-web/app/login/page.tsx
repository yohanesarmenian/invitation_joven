import { redirect } from "next/navigation";
import { getServerSession } from "../../src/auth/server-session";
import { AUTH_UNAVAILABLE, FORBIDDEN } from "../../src/auth/auth-state";
import { LoginForm } from "../../components/login-form";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "../../components/ui/card";
export const metadata = { title: "Masuk" };

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ session?: string }>;
}) {
  const session = await getServerSession();
  if (session.kind === "authenticated") redirect("/");
  const query = await searchParams;
  return (
    <main className="flex min-h-svh flex-col items-center justify-center gap-6 bg-muted p-6 md:p-10">
      <div className="flex w-full max-w-sm flex-col gap-6">
        <p className="flex items-center gap-2 self-center font-semibold">
          <span
            aria-hidden="true"
            className="flex size-8 items-center justify-center rounded-md bg-primary text-sm text-primary-foreground"
          >
            hj
          </span>
          heyjo.
        </p>
        <Card aria-labelledby="login-title" className="flex flex-col gap-6">
          <CardHeader className="text-center">
            <CardTitle asChild>
              <h1 id="login-title" className="text-xl">
                Masuk
              </h1>
            </CardTitle>
            <CardDescription>
              Masuk dengan akun pribadi Anda sebagai anggota tim pernikahan.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <LoginForm
              sessionEnded={query.session === "ended"}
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
      </div>
    </main>
  );
}
