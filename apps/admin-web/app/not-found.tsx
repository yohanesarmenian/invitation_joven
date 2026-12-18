import Link from "next/link";
import { AdminShell } from "../components/admin-shell";
import { StandalonePage } from "../components/standalone-page";
import { Button } from "../components/ui/button";
import {
  Card,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "../components/ui/card";
import { accountHome } from "../src/auth/navigation";
import { accessArea } from "../src/auth/roles";
import { getServerSession } from "../src/auth/server-session";

export const metadata = { title: "Halaman Tidak Ditemukan" };

/** Every unknown admin URL. Signed-in staff keep the shell; everyone else gets the login frame. */
export default async function NotFound() {
  const session = await getServerSession();
  const user = session.kind === "authenticated" ? session.auth.user : null;
  const area = user ? accessArea(user.roles) : "none";
  const card = (
    <Card aria-labelledby="not-found-title" className="flex flex-col gap-6">
      <CardHeader>
        <CardTitle asChild>
          <h1 id="not-found-title" className="text-xl">
            Halaman Tidak Ditemukan
          </h1>
        </CardTitle>
        <CardDescription>
          Alamat ini tidak ada atau sudah dipindahkan.
        </CardDescription>
      </CardHeader>
      <CardFooter>
        <Button asChild>
          {/* The role home, or the password page it redirects to first. */}
          <Link href={user ? accountHome(user.roles) : "/login"}>
            {user ? "Buka halaman utama" : "Masuk"}
          </Link>
        </Button>
      </CardFooter>
    </Card>
  );
  return session.kind === "authenticated" &&
    area !== "none" &&
    !session.auth.user.mustChangePassword ? (
    <AdminShell
      email={session.auth.user.email}
      area={area}
      csrfToken={session.auth.csrfToken}
    >
      <div className="mx-auto w-full max-w-sm py-10">{card}</div>
    </AdminShell>
  ) : (
    <StandalonePage>{card}</StandalonePage>
  );
}
