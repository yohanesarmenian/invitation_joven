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
import { Label } from "./ui/label";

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
      className="invitation-filters message-filters"
      onSubmit={submit}
      aria-label="Filter pesan tamu"
    >
      <input
        type="hidden"
        name="invitationId"
        value={query.invitationId ?? ""}
      />
      <div>
        <Label htmlFor="hidden">Status moderasi</Label>
        <NativeSelect id="hidden" name="hidden" defaultValue={query.hidden}>
          <option value="all">Semua pesan</option>
          <option value="visible">Tidak disembunyikan</option>
          <option value="hidden">Hanya yang disembunyikan</option>
        </NativeSelect>
      </div>
      <div>
        <Label htmlFor="sortOrder">Urutan</Label>
        <NativeSelect id="sortOrder" name="sortOrder" defaultValue={query.sortOrder}>
          <option value="desc">Terbaru dahulu</option>
          <option value="asc">Terlama dahulu</option>
        </NativeSelect>
      </div>
      <div>
        <Label htmlFor="pageSize">Per halaman</Label>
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
      </div>
      <input type="hidden" name="sortBy" value="createdAt" />
      <p
        id="message-filter-error"
        className="field-error"
        role={error ? "alert" : undefined}
      >
        {error}
      </p>
      <div className="invitation-actions">
        <Button disabled={pending}>
          {pending ? "Memuat…" : "Terapkan filter"}
        </Button>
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
      </div>
    </form>
  );
}
