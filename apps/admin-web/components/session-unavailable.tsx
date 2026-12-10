import { AUTH_UNAVAILABLE, FORBIDDEN } from "../src/auth/auth-state";
import { Button } from "./ui/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "./ui/empty";

export function SessionUnavailable({ forbidden }: { forbidden: boolean }) {
  return (
    <main className="flex min-h-svh items-center justify-center bg-muted p-4">
      <Empty className="max-w-md flex-none border bg-background">
        <EmptyHeader>
          <EmptyTitle>
            <h1 className="text-2xl font-semibold tracking-tight">
              Akses tidak tersedia
            </h1>
          </EmptyTitle>
          <EmptyDescription role="alert">
            {forbidden ? FORBIDDEN : AUTH_UNAVAILABLE}
          </EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          <Button asChild variant="secondary">
            <a href="/login">Kembali untuk masuk</a>
          </Button>
        </EmptyContent>
      </Empty>
    </main>
  );
}
