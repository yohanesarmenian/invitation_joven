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
    <main className="flex min-h-svh items-center justify-center bg-muted p-4">
      <Card
        aria-labelledby="login-title"
        className="flex w-full max-w-sm flex-col gap-6"
      >
        <CardHeader>
          <p className="text-sm font-medium text-muted-foreground">
            Admin undangan pernikahan
          </p>
          <CardTitle asChild>
            <h1 id="login-title" className="text-2xl">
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
    </main>
  );
}
