"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { SAVE_AGAIN } from "../src/auth/auth-state";
import { sessionEnded } from "../src/auth/session-expiry";
import {
  copyName,
  loadMessageTemplates,
  MAX_MESSAGE_TEMPLATES,
  updateMessageTemplate,
  type LibraryRead,
  type MessageTemplate,
  type TemplateMutation,
} from "../src/invitations/message-templates";
import { ActionFeedback } from "./action-feedback";
import { MessageTemplateForm } from "./message-template-form";
import { ArchiveTemplateDialog } from "./message-template-library";
import { PageHeader } from "./page-header";
import { homeLink, LoadError, PageError } from "./page-error";
import { CardsSkeleton, PageHeaderSkeleton } from "./skeletons";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";

const PAGE = "/settings/message-template";
const EDIT_TITLE = "Ubah Template Pesan";

/** Archive or restore failed; the editor has already re-read the library. */
function lifecycleProblem(
  result: Exclude<TemplateMutation<unknown>, { kind: "saved" }>,
) {
  if (result.kind === "csrf") return SAVE_AGAIN;
  if (result.kind === "forbidden")
    return "Masuk lagi sebagai pemilik untuk melanjutkan.";
  if (result.kind === "not-found") return "Template ini tidak ditemukan lagi.";
  if (result.kind === "conflict")
    return result.code === "MESSAGE_TEMPLATE_LOCK_BUSY"
      ? "Template sedang diperbarui oleh proses lain. Tunggu sebentar, lalu coba lagi."
      : "Data ini sudah berubah. Versi terbaru sudah dimuat; periksa, lalu coba lagi.";
  return "Perubahan mungkin sudah tersimpan. Versi terbaru sudah dimuat; periksa hasilnya sebelum mencoba lagi.";
}

/**
 * Loads the library for the create and edit pages. shortcut: the API has no GET by id, so the
 * editor reads the whole library (at most 200 templates); add GET /message-templates/:id if that grows.
 * The edit page header lives here because its h1 is the template name.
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
  const [pending, setPending] = useState(false);
  const [problem, setProblem] = useState<string>();
  const [archiving, setArchiving] = useState(false);
  const [edited, setEdited] = useState(false);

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

  async function setArchived(template: MessageTemplate, archived: boolean) {
    setPending(true);
    setProblem(undefined);
    const result = await updateMessageTemplate(
      template.id,
      { expectedVersion: template.version, archived },
      csrfToken,
    );
    if (result.kind === "session-ended") return sessionEnded();
    if (result.kind === "saved") {
      // Archive stays here: the page turns into the archived view with Pulihkan.
      setRead((current) =>
        current?.kind === "loaded"
          ? {
              ...current,
              data: {
                ...current.data,
                templates: current.data.templates.map((item) =>
                  item.id === template.id ? result.data : item,
                ),
              },
            }
          : current,
      );
      toast.success(
        `${template.name} ${archived ? "diarsipkan" : "dipulihkan"}.`,
      );
    } else {
      apply(await loadMessageTemplates());
      setProblem(lifecycleProblem(result));
    }
    setPending(false);
    setArchiving(false);
  }

  const header = (
    title: string,
    { badge, actions }: { badge?: ReactNode; actions?: ReactNode } = {},
  ) =>
    id && (
      <PageHeader
        title={title}
        description={
          badge ??
          "Perubahan berlaku untuk semua undangan yang memakai template ini."
        }
        actions={actions}
      />
    );

  if (!read)
    return (
      <CardsSkeleton
        label="Memuat template…"
        cards={[72]}
        header={id && <PageHeaderSkeleton description actions={1} />}
      />
    );
  if (read.kind !== "loaded")
    return (
      <>
        {header(EDIT_TITLE)}
        {read.kind === "forbidden" ? (
          <PageError title="Akses tidak tersedia" link={homeLink}>
            Hanya pemilik yang dapat mengelola template pesan.
          </PageError>
        ) : (
          <LoadError subject="template pesan" retry={load} />
        )}
      </>
    );

  const { templates } = read.data;
  const template = id ? templates.find((item) => item.id === id) : undefined;
  const source = from ? templates.find((item) => item.id === from) : undefined;
  const back = (
    <Button asChild variant="secondary" className="self-start">
      <Link href={PAGE}>Kembali ke daftar template</Link>
    </Button>
  );
  const notice = problem && (
    <ActionFeedback tone="warning" className="mb-4">
      {problem}
    </ActionFeedback>
  );

  if (id && !template)
    return (
      <>
        {header(EDIT_TITLE)}
        {notice}
        <div className="flex flex-col gap-3">
          <ActionFeedback tone="warning">
            Template ini tidak ditemukan. Mungkin alamatnya salah.
          </ActionFeedback>
          {back}
        </div>
      </>
    );
  if (template?.archivedAt)
    return (
      <>
        {header(template.name, {
          badge: <Badge variant="muted">Diarsipkan</Badge>,
        })}
        {notice}
        <ActionFeedback
          tone="info"
          action={
            <Button
              size="sm"
              variant="secondary"
              disabled={pending}
              onClick={() => void setArchived(template, false)}
            >
              {pending ? "Memulihkan…" : "Pulihkan template"}
            </Button>
          }
        >
          Template yang diarsipkan tidak dapat diubah atau dipilih untuk
          undangan. Pulihkan untuk mengubahnya di halaman ini.
        </ActionFeedback>
      </>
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
      {template &&
        header(template.name, {
          actions: (
            <Button
              variant="secondary"
              disabled={pending}
              onClick={() => setArchiving(true)}
            >
              Arsipkan
            </Button>
          ),
        })}
      {notice}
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
        onEditedChange={setEdited}
        onSaved={(saved) => {
          toast.success(
            template
              ? "Perubahan template disimpan."
              : `Template ${saved.name} dibuat.`,
          );
          router.push(`${PAGE}?saved=${saved.id}`);
          router.refresh();
        }}
        onCancel={() => router.push(PAGE)}
      />
      {archiving && template && (
        <ArchiveTemplateDialog
          template={template}
          pending={pending}
          onCancel={() => setArchiving(false)}
          onConfirm={() => void setArchived(template, true)}
        >
          {edited && <p>Perubahan yang belum disimpan akan hilang.</p>}
        </ArchiveTemplateDialog>
      )}
    </>
  );
}
