"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { sessionEnded } from "../src/auth/session-expiry";
import {
  copyName,
  loadMessageTemplates,
  MAX_MESSAGE_TEMPLATES,
  type LibraryRead,
} from "../src/invitations/message-templates";
import { ActionFeedback } from "./action-feedback";
import { MessageTemplateForm } from "./message-template-form";
import { homeLink, PageError } from "./page-error";
import { CardsSkeleton } from "./skeletons";
import { Button } from "./ui/button";

const PAGE = "/settings/message-template";

/**
 * Loads the library for the create and edit pages. shortcut: the API has no GET by id, so the
 * editor reads the whole library (at most 200 templates); add GET /message-templates/:id if that grows.
 */
export function MessageTemplateEditor({
  csrfToken,
  id,
  from,
}: {
  csrfToken: string;
  /** Edit this template. */
  id?: string;
  /** Create a copy of this template. */
  from?: string;
}) {
  const router = useRouter();
  const [read, setRead] = useState<LibraryRead>();

  function apply(next: LibraryRead) {
    if (next.kind === "session-ended") sessionEnded();
    else setRead(next);
  }

  function load() {
    setRead(undefined);
    void loadMessageTemplates().then(apply);
  }

  useEffect(() => {
    const request = new AbortController();
    void loadMessageTemplates(request.signal).then((next) => {
      if (!request.signal.aborted) apply(next);
    });
    return () => request.abort();
  }, []);

  if (!read) return <CardsSkeleton label="Memuat template…" cards={[72]} />;
  if (read.kind !== "loaded")
    return read.kind === "forbidden" ? (
      <PageError title="Akses tidak tersedia" link={homeLink}>
        Hanya pemilik yang dapat mengelola template pesan.
      </PageError>
    ) : (
      <PageError title="Belum dapat memuat template pesan" retry={load}>
        Periksa koneksi Anda, lalu coba lagi.
      </PageError>
    );

  const { templates } = read.data;
  const template = id ? templates.find((item) => item.id === id) : undefined;
  const source = from ? templates.find((item) => item.id === from) : undefined;
  const back = (
    <Button asChild variant="secondary" className="self-start">
      <Link href={PAGE}>Kembali ke daftar template</Link>
    </Button>
  );

  if (id && !template)
    return (
      <div className="flex flex-col gap-3">
        <ActionFeedback tone="warning">
          Template ini tidak ditemukan. Mungkin alamatnya salah.
        </ActionFeedback>
        {back}
      </div>
    );
  if (template?.archivedAt)
    return (
      <div className="flex flex-col gap-3">
        <ActionFeedback tone="info">
          {template.name} sudah diarsipkan. Pulihkan dari daftar template untuk
          mengubahnya.
        </ActionFeedback>
        {back}
      </div>
    );
  if (!id && templates.length >= MAX_MESSAGE_TEMPLATES)
    return (
      <div className="flex flex-col gap-3">
        <ActionFeedback tone="warning">
          Sudah ada {MAX_MESSAGE_TEMPLATES} template, termasuk yang diarsipkan.
          Ubah template yang ada sebagai gantinya.
        </ActionFeedback>
        {back}
      </div>
    );

  return (
    <>
      {from && !source && (
        <ActionFeedback tone="info" className="mb-4">
          Template yang ingin diduplikat tidak ditemukan. Mulai dari template
          kosong.
        </ActionFeedback>
      )}
      <MessageTemplateForm
        csrfToken={csrfToken}
        template={template}
        initial={
          source
            ? {
                name: copyName(source.name),
                side: source.side,
                body: source.body,
              }
            : undefined
        }
        onSaved={(saved) => {
          toast.success(
            template ? "Perubahan template disimpan." : `${saved.name} dibuat.`,
          );
          router.push(PAGE);
          router.refresh();
        }}
        onCancel={() => router.push(PAGE)}
      />
    </>
  );
}
