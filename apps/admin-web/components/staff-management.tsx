"use client";
import { ActionFeedback, type FeedbackTone } from "./action-feedback";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { useRouter } from "next/navigation";
import type {
  AdminStaffListResponse,
  AdminStaffProvisionResponse,
} from "@wedding-invitation/api-client/src/index";
import * as api from "../src/staff/client";
import { SESSION_ENDED_PATH } from "../src/auth/auth-state";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { FormSelect } from "./form-select";
import { Card } from "./ui/card";
import { Label } from "./ui/label";
import { Badge } from "./ui/badge";
import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react";
import { ConfirmationDialog } from "./confirmation-dialog";
import { InfoTip } from "./info-tip";
import { RowActions } from "./row-actions";
import { DropdownMenuItem } from "./ui/dropdown-menu";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "./ui/empty";
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "./ui/table";

type Action = {
  id: string;
  email: string;
  kind: "reset" | "disable" | "activate";
};
const roleOptions = [
  ["GUEST_MANAGER", "Pengelola tamu"],
  ["CHECKIN_STAFF", "Penerima tamu"],
] as const;
const statusOptions = [
  ["ACTIVE", "Aktif"],
  ["DISABLED", "Nonaktif"],
] as const;

const dateFormat = new Intl.DateTimeFormat("id-ID", {
  timeZone: "Asia/Jakarta",
  day: "2-digit",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

function DateValue({ value }: { value: string }) {
  return <time dateTime={value}>{dateFormat.format(new Date(value))}</time>;
}

export function StaffManagement({
  csrfToken,
  initial,
}: {
  csrfToken: string;
  /** Server-read page 1; without it the list reads in the browser. */
  initial?: AdminStaffListResponse;
}) {
  const router = useRouter(),
    lock = useRef(false);
  const [staffRole, setStaffRole] = useState<"GUEST_MANAGER" | "CHECKIN_STAFF">(
    "GUEST_MANAGER",
  );
  const [tone, setTone] = useState<FeedbackTone>("info");
  const [csrf, setCsrf] = useState(csrfToken),
    [data, setData] = useState<AdminStaffListResponse | null>(initial ?? null),
    [page, setPage] = useState(1),
    [status, setStatus] = useState<"" | "ACTIVE" | "DISABLED">(""),
    [reload, setReload] = useState(0),
    [loading, setLoading] = useState(!initial),
    [pending, setPending] = useState(false),
    [email, setEmail] = useState(""),
    [message, setMessage] = useState(""),
    [action, setAction] = useState<Action | null>(null),
    [credential, setCredential] = useState<AdminStaffProvisionResponse | null>(
      null,
    ),
    [uncertain, setUncertain] = useState(false);
  useEffect(() => {
    const hide = () => setCredential(null);
    window.addEventListener("pagehide", hide);
    window.addEventListener("admin:signout", hide);
    document.addEventListener("visibilitychange", hide);
    return () => {
      window.removeEventListener("pagehide", hide);
      window.removeEventListener("admin:signout", hide);
      document.removeEventListener("visibilitychange", hide);
    };
  }, []);
  const readKey = `${page}|${status}|${reload}`;
  // Holds the key of the server-read list so the first effect run (twice under StrictMode) skips the browser read.
  const skip = useRef(initial ? readKey : "");
  useEffect(() => {
    if (readKey === skip.current) return;
    skip.current = "";
    let live = true;
    void api.listStaff(page, status || undefined).then((result) => {
      if (!live) return;
      setLoading(false);
      if (result.kind === "ok") setData(result.data);
      else if (result.kind === "error" && result.code === "UNAUTHENTICATED")
        router.replace(SESSION_ENDED_PATH);
      else {
        setData(null);
        setTone("error");
        setMessage("Belum dapat memuat daftar staf. Coba lagi.");
      }
    });
    return () => {
      live = false;
    };
  }, [page, status, reload, readKey, router]);
  function refresh() {
    setLoading(true);
    setCredential(null);
    setReload((n) => n + 1);
  }
  async function perform(create = false) {
    if (lock.current || uncertain) return;
    lock.current = true;
    setPending(true);
    setTone("info");
    setMessage("");
    setCredential(null);
    const result = create
      ? await api.createStaff(email.trim().toLowerCase(), csrf, staffRole)
      : action?.kind === "reset"
        ? await api.resetStaff(action.id, csrf)
        : action
          ? await api.changeStaffStatus(
              action.id,
              action.kind === "disable" ? "DISABLED" : "ACTIVE",
              csrf,
            )
          : null;
    lock.current = false;
    setPending(false);
    if (!result) return;
    if (result.kind === "ok") {
      if ("temporaryPassword" in result.data) setCredential(result.data);
      setEmail("");
      setAction(null);
      setReload((n) => n + 1);
      toast.success(
        create
          ? "Akun staf dibuat. Staf perlu mengubah kata sandi saat pertama kali masuk."
          : action?.kind === "activate"
            ? "Akun staf diaktifkan."
            : action?.kind === "disable"
              ? "Akun staf dinonaktifkan."
              : "Kata sandi diatur ulang.",
      );
    } else if (result.kind === "uncertain") {
      setTone("warning");
      setUncertain(true);
      setMessage(
        "Perubahan akun belum dapat dipastikan. Periksa status akun staf, lalu atur ulang kata sandi jika kata sandi sementara tidak terlihat.",
      );
    } else {
      setTone("error");
      // The dialog would hide the reason; the menu reopens it for a retry.
      setAction(null);
      if (result.csrfToken) setCsrf(result.csrfToken);
      if (result.code === "UNAUTHENTICATED") {
        setCredential(null);
        router.replace(SESSION_ENDED_PATH);
        return;
      }
      setMessage(
        result.code === "CONFLICT"
          ? "Tidak dapat menyimpan karena email sudah dipakai atau akun baru diubah. Muat ulang, lalu periksa daftar staf."
          : result.code === "FORBIDDEN"
            ? "Hanya pemilik yang dapat mengelola staf."
            : result.code === "CSRF_INVALID"
              ? "Halaman diperbarui. Ulangi tindakan Anda sekali lagi."
              : "Belum dapat menyimpan perubahan akun. Periksa email staf, lalu coba lagi.",
      );
    }
  }
  function filter(next: "" | "ACTIVE" | "DISABLED") {
    setCredential(null);
    setData(null);
    setLoading(true);
    setPage(1);
    setStatus(next);
  }
  function turn(step: number) {
    setLoading(true);
    setCredential(null);
    setPage((n) => n + step);
  }
  function choose(staff: { id: string; email: string }, kind: Action["kind"]) {
    setCredential(null);
    setAction({ id: staff.id, email: staff.email, kind });
  }
  return (
    <div className="flex flex-col gap-4">
      <ActionFeedback tone={tone}>{message}</ActionFeedback>
      {credential && (
        <Card
          variant="paper"
          aria-label="Akses sementara"
          className="flex flex-col items-start gap-3"
        >
          <h2 className="text-base font-semibold">
            Kata sandi sementara (hanya ditampilkan sekali)
          </h2>
          <p>{credential.staff.email}</p>
          <code>{credential.temporaryPassword}</code>
          <p>
            Sampaikan secara pribadi kepada staf ini. Kata sandi akan hilang
            saat ditutup, halaman dimuat ulang, atau halaman disembunyikan.
          </p>
          <Button variant="secondary" onClick={() => setCredential(null)}>
            Tutup kata sandi sementara
          </Button>
        </Card>
      )}
      {uncertain && (
        <Button
          variant="secondary"
          onClick={() => {
            setUncertain(false);
            setAction(null);
            refresh();
          }}
        >
          Periksa status akun staf
        </Button>
      )}
      <Card variant="paper" className="flex flex-col gap-3">
        <h2 className="text-base font-semibold">Tambah staf</h2>
        <form
          className="grid max-w-md grid-cols-1 gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            void perform(true);
          }}
        >
          <Label htmlFor="staff-email">Email staf</Label>
          <Input
            id="staff-email"
            type="email"
            maxLength={254}
            required
            autoComplete="off"
            value={email}
            disabled={pending || uncertain}
            onChange={(e) => setEmail(e.target.value)}
          />
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="staff-role">Peran</Label>
            <FormSelect
              id="staff-role"
              value={staffRole}
              disabled={pending || uncertain}
              options={roleOptions}
              onValueChange={(role) => setStaffRole(role as typeof staffRole)}
            />
          </div>
          <Button
            className="justify-self-start"
            disabled={pending || uncertain || loading}
          >
            Buat akun staf
          </Button>
        </form>
      </Card>
      <section
        aria-labelledby="staff-list-title"
        className="flex flex-col gap-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="staff-list-title" className="text-base font-semibold">
            Daftar akun
          </h2>
          <FormSelect
            id="staff-status"
            aria-label="Status"
            className="w-auto min-w-36"
            value={status}
            disabled={pending}
            emptyLabel="Semua status"
            options={statusOptions}
            onValueChange={(next) => filter(next as typeof status)}
          />
        </div>
        {loading ? (
          <p className="text-sm text-muted-foreground">Memuat daftar staf…</p>
        ) : !data ? (
          <p className="text-sm text-muted-foreground">
            Daftar staf tidak tersedia.
          </p>
        ) : data.items.length === 0 ? (
          <Empty className="border">
            <EmptyHeader>
              <EmptyTitle>
                <h3>
                  {status ? "Tidak ada akun yang cocok" : "Belum ada akun staf"}
                </h3>
              </EmptyTitle>
              <EmptyDescription>
                {status
                  ? "Coba status lain atau hapus filter."
                  : "Akun yang Anda buat di atas akan muncul di sini."}
              </EmptyDescription>
            </EmptyHeader>
            <EmptyContent>
              <Button
                variant="secondary"
                onClick={() =>
                  status
                    ? filter("")
                    : document.getElementById("staff-email")?.focus()
                }
              >
                {status ? "Hapus filter" : "Tambah staf"}
              </Button>
            </EmptyContent>
          </Empty>
        ) : (
          <>
            <Table
              containerClassName="rounded-lg border"
              containerProps={{
                role: "region",
                "aria-label": "Tabel akun staf",
                tabIndex: 0,
              }}
              role="table"
            >
              <TableCaption className="sr-only">
                Akun staf, peran, dan status
              </TableCaption>
              <TableHeader role="rowgroup">
                <TableRow role="row" className="hover:bg-transparent">
                  <TableHead scope="col" role="columnheader">
                    Email
                  </TableHead>
                  <TableHead scope="col" role="columnheader" className="w-28">
                    Status
                  </TableHead>
                  <TableHead
                    scope="col"
                    role="columnheader"
                    className="hidden w-36 md:table-cell"
                  >
                    Kata sandi
                  </TableHead>
                  <TableHead
                    scope="col"
                    role="columnheader"
                    className="hidden w-44 lg:table-cell"
                  >
                    <span className="inline-flex items-center gap-1">
                      Terakhir masuk
                      <InfoTip
                        label="Tentang waktu akun"
                        text="Waktu dalam WIB."
                      />
                    </span>
                  </TableHead>
                  <TableHead
                    scope="col"
                    role="columnheader"
                    className="hidden w-44 xl:table-cell"
                  >
                    Dibuat
                  </TableHead>
                  <TableHead scope="col" role="columnheader" className="w-10">
                    <span className="sr-only">Aksi</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody role="rowgroup">
                {data.items.map((staff) => (
                  <TableRow key={staff.id} role="row">
                    <TableHead
                      scope="row"
                      role="rowheader"
                      className="py-2 font-normal whitespace-normal"
                    >
                      <span className="block font-medium wrap-anywhere">
                        {staff.email}
                      </span>
                      <span className="block text-xs text-muted-foreground">
                        {staff.role === "GUEST_MANAGER"
                          ? "Pengelola tamu"
                          : "Penerima tamu"}
                      </span>
                    </TableHead>
                    <TableCell role="cell">
                      {staff.status === "ACTIVE" ? (
                        <Badge variant="outline">Aktif</Badge>
                      ) : (
                        <Badge variant="muted">Nonaktif</Badge>
                      )}
                    </TableCell>
                    <TableCell role="cell" className="hidden md:table-cell">
                      {staff.mustChangePassword
                        ? "Harus diubah"
                        : "Sudah diatur"}
                    </TableCell>
                    <TableCell
                      role="cell"
                      className="hidden whitespace-nowrap tabular-nums lg:table-cell"
                    >
                      {staff.lastLoginAt ? (
                        <DateValue value={staff.lastLoginAt} />
                      ) : (
                        "Belum pernah"
                      )}
                    </TableCell>
                    <TableCell
                      role="cell"
                      className="hidden whitespace-nowrap tabular-nums xl:table-cell"
                    >
                      <DateValue value={staff.createdAt} />
                    </TableCell>
                    <TableCell role="cell">
                      <RowActions label={`Aksi untuk ${staff.email}`}>
                        <DropdownMenuItem
                          disabled={pending || uncertain}
                          onSelect={() =>
                            choose(
                              staff,
                              staff.status === "ACTIVE"
                                ? "disable"
                                : "activate",
                            )
                          }
                        >
                          {staff.status === "ACTIVE"
                            ? "Nonaktifkan"
                            : "Aktifkan"}
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          disabled={pending || uncertain}
                          onSelect={() => choose(staff, "reset")}
                        >
                          Atur ulang kata sandi
                        </DropdownMenuItem>
                      </RowActions>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            {data.page.totalPages > 1 && (
              <div className="flex items-center justify-between gap-3">
                <p className="text-sm text-muted-foreground tabular-nums">
                  Halaman {data.page.number} dari {data.page.totalPages} ·{" "}
                  {data.page.totalItems} akun
                </p>
                <div className="flex items-center gap-1">
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label="Sebelumnya"
                    disabled={pending || page <= 1}
                    onClick={() => turn(-1)}
                  >
                    <ChevronLeftIcon aria-hidden="true" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label="Berikutnya"
                    disabled={pending || page >= data.page.totalPages}
                    onClick={() => turn(1)}
                  >
                    <ChevronRightIcon aria-hidden="true" />
                  </Button>
                </div>
              </div>
            )}
          </>
        )}
      </section>
      {action && !uncertain && (
        <ConfirmationDialog
          id="staff-action-title"
          describedBy="staff-action-description"
          heading={
            action.kind === "reset"
              ? "Atur ulang kata sandi?"
              : action.kind === "disable"
                ? "Nonaktifkan akun staf?"
                : "Aktifkan akun staf?"
          }
          confirmLabel={
            action.kind === "reset"
              ? "Atur ulang kata sandi"
              : action.kind === "disable"
                ? "Nonaktifkan akun"
                : "Aktifkan akun"
          }
          destructive={action.kind !== "activate"}
          pending={pending}
          onCancel={() => setAction(null)}
          onConfirm={() => void perform()}
        >
          <p>
            <strong>{action.email}</strong>
          </p>
          <p>
            {action.kind === "reset"
              ? "Kata sandi sementara baru akan menggantikan kata sandi lama, dan staf perlu masuk lagi."
              : action.kind === "disable"
                ? "Staf ini akan langsung kehilangan akses."
                : "Staf ini dapat masuk kembali menggunakan kata sandinya saat ini."}
          </p>
        </ConfirmationDialog>
      )}
    </div>
  );
}
