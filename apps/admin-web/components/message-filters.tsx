"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  useEffect,
  useRef,
  useState,
  useTransition,
  type FormEvent,
} from "react";
import {
  messageListHref,
  parseMessageQuery,
  type MessageQuery,
} from "../src/messages/query";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { NativeSelect } from "./ui/native-select";
import { Field, FieldError, FieldLabel } from "./ui/field";
import { ListToolbar } from "./list-toolbar";

export function MessageFilters({ query }: { query: MessageQuery }) {
  const router = useRouter();
  const formRef = useRef<HTMLFormElement>(null);
  useEffect(() => {
    formRef.current?.reset();
  }, [query]);
  const [error, setError] = useState("");
  const [pending, startTransition] = useTransition();

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const next = parseMessageQuery(
      Object.fromEntries(
        [...form.entries()].map(([key, value]) => [key, String(value)]),
      ),
    );
    if (!next) {
      setError(
        "Periksa filter dan ID undangan. Tampilkan 1–100 hasil per halaman.",
      );
      return;
    }
    setError("");
    startTransition(() => router.push(messageListHref(next, 1)));
  }

  return (
    <form
      ref={formRef}
      className="mb-6 flex flex-col gap-2"
      onSubmit={submit}
      aria-label="Filter pesan tamu"
    >
      <input
        type="hidden"
        name="invitationId"
        value={query.invitationId ?? ""}
      />
      <ListToolbar>
        <Field className="min-w-48 flex-1">
          <FieldLabel htmlFor="hidden">Status moderasi</FieldLabel>
          <NativeSelect id="hidden" name="hidden" defaultValue={query.hidden}>
            <option value="all">Semua pesan</option>
            <option value="visible">Tidak disembunyikan</option>
            <option value="hidden">Hanya yang disembunyikan</option>
          </NativeSelect>
        </Field>
        <Field className="min-w-48 flex-1">
          <FieldLabel htmlFor="sortOrder">Urutan</FieldLabel>
          <NativeSelect
            id="sortOrder"
            name="sortOrder"
            defaultValue={query.sortOrder}
          >
            <option value="desc">Terbaru dahulu</option>
            <option value="asc">Terlama dahulu</option>
          </NativeSelect>
        </Field>
        <Field className="w-28">
          <FieldLabel htmlFor="pageSize">Per halaman</FieldLabel>
          <Input
            id="pageSize"
            name="pageSize"
            type="number"
            min={1}
            max={100}
            step={1}
            required
            defaultValue={query.pageSize}
          />
        </Field>
        <input type="hidden" name="sortBy" value="createdAt" />
        <Button disabled={pending}>
          {pending ? "Memuat…" : "Terapkan filter"}
        </Button>
        <Button asChild variant="secondary">
          <Link
            href={
              query.invitationId
                ? `/messages?invitationId=${query.invitationId}`
                : "/messages"
            }
            prefetch={false}
          >
            Atur ulang filter
          </Link>
        </Button>
      </ListToolbar>
      <FieldError id="message-filter-error">{error}</FieldError>
    </form>
  );
}
