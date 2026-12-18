"use client";
import { formatWib } from "../src/forms/wib-date-time";
import { ActionFeedback, type FeedbackTone } from "./action-feedback";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { Lock } from "lucide-react";
import type {
  AdminStaffListResponse,
  AdminStaffProvisionResponse,
} from "@wedding-invitation/api-client/src/index";
import * as api from "../src/staff/client";
import { sessionEnded } from "../src/auth/session-expiry";
import { FORBIDDEN } from "../src/auth/auth-state";
import { isOwner, roleLabels, type AdminRole } from "../src/auth/roles";
import { useHydrated } from "../src/invitations/use-hydrated";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Badge } from "./ui/badge";
import { Checkbox } from "./ui/checkbox";
import { FormSelect } from "./form-select";
import { Card, CardTitle } from "./ui/card";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "./ui/accordion";
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldError,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from "./ui/field";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "./ui/sheet";
import { PageHeader } from "./page-header";
import { LoadError } from "./page-error";
import { ActiveBadge } from "./status-badge";
import { ListFooter } from "./list-footer";
import { ListToolbar } from "./list-toolbar";
import { LoadingState } from "./skeletons";
import { Skeleton } from "./ui/skeleton";
import { ConfirmationDialog, focusOrigin } from "./confirmation-dialog";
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

type Staff = AdminStaffListResponse["items"][number];
type Filters = api.StaffFilters;
export type StaffViewer = { id: string; isPrimaryOwner: boolean };
type ActionKind = "reset" | "disable" | "activate" | "promote" | "revoke";
type Action = { staff: Staff; kind: ActionKind };

const allRoles = Object.keys(roleLabels) as AdminRole[];
const roleAccess: Record<AdminRole, string> = {
  OWNER:
    "Membuka seluruh dashboard: acara, RSVP, ucapan, laporan, pengaturan, dan staf.",
  INVITATION_MANAGER:
    "Membuat, mengubah, mengimpor, dan menyalin tautan undangan. Tidak melihat RSVP atau ucapan.",
  INVITATION_SENDER:
    "Mengirim undangan yang ditugaskan kepadanya lewat WhatsApp sendiri. Bisa digabung dengan Admin undangan.",
  GUEST_MANAGER:
    "Tidak lagi membuka halaman apa pun. Dapat dilepas, tidak dapat diberikan lagi.",
  CHECKIN_STAFF:
    "Tidak lagi membuka halaman apa pun. Dapat dilepas, tidak dapat diberikan lagi.",
};
const roleOptions = allRoles.map((role) => [role, roleLabels[role]] as const);
const statusOptions = [
  ["ACTIVE", "Aktif"],
  ["DISABLED", "Nonaktif"],
] as const;
const STALE =
  "Data ini sudah berubah. Daftar staf sudah dimuat ulang; ulangi perubahan Anda.";
const WRONG_PASSWORD = "Masukkan kata sandi akun Anda yang benar.";
const TOO_MANY = "Terlalu banyak percobaan kata sandi. Coba lagi nanti.";

const dialogCopy: Record<
  ActionKind,
  { heading: string; confirm: string; pending: string; toast: string }
> = {
  reset: {
    heading: "Atur ulang kata sandi?",
    confirm: "Atur ulang kata sandi",
    pending: "Mengatur ulang…",
    toast: "Kata sandi diatur ulang.",
  },
  disable: {
    heading: "Nonaktifkan akun?",
    confirm: "Nonaktifkan akun",
    pending: "Menonaktifkan…",
    toast: "Akun dinonaktifkan.",
  },
  activate: {
    heading: "Aktifkan akun?",
    confirm: "Aktifkan akun",
    pending: "Mengaktifkan…",
    toast: "Akun diaktifkan.",
  },
  promote: {
    heading: "Jadikan pemilik?",
    confirm: "Jadikan pemilik",
    pending: "Menyimpan…",
    toast: "Akun dijadikan pemilik tambahan.",
  },
  revoke: {
    heading: "Cabut kepemilikan?",
    confirm: "Cabut kepemilikan",
    pending: "Mencabut…",
    toast: "Kepemilikan dicabut.",
  },
};

/** Ownership changes need the acting owner's own password. */
function needsPassword({ staff, kind }: Action) {
  return kind === "promote" || kind === "revoke" || isOwner(staff.roles);
}

/** The API refuses promotion of an account that is off or still on a temporary password. */
function promotionBlocked(staff: Staff) {
  if (staff.status !== "ACTIVE")
    return "Aktifkan akun ini dulu sebelum memberinya peran Pemilik.";
  if (staff.mustChangePassword)
    return "Staf ini perlu mengganti kata sandi sementaranya dulu sebelum mendapat peran Pemilik.";
  return null;
}

function failure(code: string) {
  switch (code) {
    case "STAFF_STALE":
      return STALE;
    case "CONFLICT":
      return "Tidak dapat menjadikan pemilik karena akun ini nonaktif atau kata sandi sementaranya belum diubah.";
    case "FORBIDDEN":
      return FORBIDDEN;
    case "CSRF_INVALID":
      return "Halaman diperbarui. Ulangi tindakan Anda sekali lagi.";
    case "TOO_MANY_LOGIN_ATTEMPTS":
      return TOO_MANY;
    default:
      return "Belum dapat menyimpan perubahan akun. Coba lagi.";
  }
}

function DateValue({ value }: { value: string }) {
  return <time dateTime={value}>{formatWib(value)}</time>;
}

function RoleBadges({ staff, self }: { staff: Staff; self: boolean }) {
  return (
    <span className="mt-1 flex flex-wrap gap-1">
      {isOwner(staff.roles) ? (
        <Badge variant="secondary">
          {staff.isPrimaryOwner ? "Pemilik utama" : "Pemilik tambahan"}
        </Badge>
      ) : (
        staff.roles.map((role) => (
          <Badge key={role} variant="outline">
            {roleLabels[role]}
          </Badge>
        ))
      )}
      {self && <Badge variant="outline">Anda</Badge>}
      {/* Only the exception shows; most accounts have their own password. */}
      {staff.mustChangePassword && (
        <Badge variant="outline">Kata sandi sementara</Badge>
      )}
    </span>
  );
}

function RoleChoices({
  id,
  options,
  value,
  onChange,
  disabled,
  error,
}: {
  id: string;
  options: AdminRole[];
  value: AdminRole[];
  onChange: (roles: AdminRole[]) => void;
  disabled: boolean;
  error: string;
}) {
  return (
    <FieldSet
      disabled={disabled}
      aria-describedby={error ? `${id}-error` : undefined}
    >
      <FieldLegend variant="label">Peran</FieldLegend>
      {options.map((role) => {
        const key = `${id}-${role.toLowerCase().replaceAll("_", "-")}`;
        return (
          <Field key={role} orientation="horizontal">
            <Checkbox
              id={key}
              checked={value.includes(role)}
              disabled={disabled}
              aria-describedby={`${key}-description`}
              onCheckedChange={(checked) =>
                onChange(
                  checked === true
                    ? allRoles.filter((r) => r === role || value.includes(r))
                    : value.filter((r) => r !== role),
                )
              }
            />
            <FieldContent>
              <FieldLabel htmlFor={key}>{roleLabels[role]}</FieldLabel>
              <FieldDescription id={`${key}-description`}>
                {roleAccess[role]}
              </FieldDescription>
            </FieldContent>
          </Field>
        );
      })}
      {error && <FieldError id={`${id}-error`}>{error}</FieldError>}
    </FieldSet>
  );
}

export function StaffManagement({
  csrfToken,
  initial,
  initialFilters,
  viewer,
}: {
  csrfToken: string;
  /** Server-read page 1; without it the list reads in the browser. */
  initial?: AdminStaffListResponse;
  initialFilters: Filters;
  viewer: StaffViewer;
}) {
  const hydrated = useHydrated();
  const lock = useRef(false),
    createButton = useRef<HTMLButtonElement>(null),
    returnTo = useRef<HTMLElement | null>(null),
    passwordInput = useRef<HTMLInputElement>(null);
  const [tone, setTone] = useState<FeedbackTone>("info");
  const [csrf, setCsrf] = useState(csrfToken),
    [data, setData] = useState<AdminStaffListResponse | null>(initial ?? null),
    [page, setPage] = useState(1),
    [filters, setFilters] = useState<Filters>(initialFilters),
    [reload, setReload] = useState(0),
    [loading, setLoading] = useState(!initial),
    [pending, setPending] = useState(false),
    [message, setMessage] = useState(""),
    [action, setAction] = useState<Action | null>(null),
    [password, setPassword] = useState(""),
    [passwordError, setPasswordError] = useState(""),
    // The roles sheet edits one account; the create sheet has no target.
    [sheet, setSheet] = useState<
      { kind: "create" } | { kind: "roles"; staff: Staff } | null
    >(null),
    [email, setEmail] = useState(""),
    [emailError, setEmailError] = useState(""),
    [roles, setRoles] = useState<AdminRole[]>([]),
    [rolesError, setRolesError] = useState(""),
    [sheetMessage, setSheetMessage] = useState(""),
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
  const readKey = `${page}|${filters.status ?? ""}|${filters.role ?? ""}|${reload}`;
  // Holds the key of the server-read list so the first effect run (twice under StrictMode) skips the browser read.
  const skip = useRef(initial ? readKey : "");
  useEffect(() => {
    if (readKey === skip.current) return;
    skip.current = "";
    let live = true;
    void api.listStaff(page, filters).then((result) => {
      if (!live) return;
      setLoading(false);
      if (result.kind === "ok") setData(result.data);
      else if (result.kind === "error" && result.code === "UNAUTHENTICATED")
        sessionEnded();
      else setData(null);
    });
    return () => {
      live = false;
    };
  }, [page, filters, readKey]);
  function refresh() {
    setLoading(true);
    setCredential(null);
    setReload((n) => n + 1);
  }
  const filtered = Boolean(filters.status || filters.role);
  const assignable = data?.assignableRoles ?? [];

  /** Page-level outcome of a failed change, once its dialog or sheet has closed. */
  function settle(result: api.StaffResult<unknown>) {
    if (result.kind === "uncertain") {
      setTone("warning");
      setUncertain(true);
      setMessage(
        "Perubahan akun belum dapat dipastikan. Periksa status akun staf, lalu atur ulang kata sandi jika kata sandi sementara tidak terlihat.",
      );
      return;
    }
    if (result.kind !== "error") return;
    if (result.csrfToken) setCsrf(result.csrfToken);
    if (result.code === "UNAUTHENTICATED") {
      setCredential(null);
      sessionEnded();
      return;
    }
    setTone("error");
    setMessage(failure(result.code));
    // Someone else's change or a lost right: show the list as it is now.
    if (["STAFF_STALE", "FORBIDDEN", "CONFLICT"].includes(result.code))
      refresh();
  }

  async function confirmAction() {
    if (!action || lock.current || uncertain) return;
    const withPassword = needsPassword(action);
    if (withPassword && !password) {
      setPasswordError("Masukkan kata sandi akun Anda.");
      passwordInput.current?.focus();
      return;
    }
    lock.current = true;
    setPending(true);
    setMessage("");
    setPasswordError("");
    const { staff, kind } = action;
    const decision = {
      expectedAccessVersion: staff.accessVersion,
      ...(withPassword ? { confirmationPassword: password } : {}),
    };
    const result =
      kind === "reset"
        ? await api.resetStaff(staff.id, decision, csrf)
        : kind === "promote" || kind === "revoke"
          ? await api.updateStaffRoles(
              staff.id,
              {
                ...decision,
                roles: kind === "promote" ? ["OWNER"] : ["INVITATION_MANAGER"],
              },
              csrf,
            )
          : await api.changeStaffStatus(
              staff.id,
              {
                ...decision,
                status: kind === "disable" ? "DISABLED" : "ACTIVE",
              },
              csrf,
            );
    lock.current = false;
    setPending(false);
    if (result.kind === "ok") {
      if ("temporaryPassword" in result.data) setCredential(result.data);
      closeAction();
      setReload((n) => n + 1);
      toast.success(dialogCopy[kind].toast);
      return;
    }
    // A wrong or throttled password keeps the dialog: the session is still valid.
    if (
      result.kind === "error" &&
      (result.code === "REAUTH_FAILED" ||
        result.code === "TOO_MANY_LOGIN_ATTEMPTS")
    ) {
      setPasswordError(
        result.code === "REAUTH_FAILED" ? WRONG_PASSWORD : TOO_MANY,
      );
      requestAnimationFrame(() => passwordInput.current?.select());
      return;
    }
    // The dialog would hide the reason; the menu reopens it for a retry.
    closeAction();
    settle(result);
  }

  function closeAction() {
    setAction(null);
    setPassword("");
    setPasswordError("");
  }

  async function submitSheet(event: FormEvent) {
    event.preventDefault();
    if (!sheet || lock.current || uncertain) return;
    const address = email.trim().toLowerCase();
    const badEmail =
      sheet.kind !== "create"
        ? ""
        : !address
          ? "Masukkan email staf."
          : !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address)
            ? "Isi email yang valid, misalnya nama@contoh.com."
            : "";
    const noRoles = roles.length ? "" : "Pilih setidaknya satu peran.";
    if (badEmail || noRoles) {
      setEmailError(badEmail);
      setRolesError(noRoles);
      // The first marked control takes focus, as on the sign-in form.
      (event.currentTarget as HTMLFormElement)
        .querySelector<HTMLElement>(
          badEmail ? "#staff-email" : 'button[role="checkbox"]:not(:disabled)',
        )
        ?.focus();
      return;
    }
    lock.current = true;
    setPending(true);
    setMessage("");
    setSheetMessage("");
    setEmailError("");
    setRolesError("");
    const result =
      sheet.kind === "create"
        ? await api.createStaff(address, roles, csrf)
        : await api.updateStaffRoles(
            sheet.staff.id,
            { roles, expectedAccessVersion: sheet.staff.accessVersion },
            csrf,
          );
    lock.current = false;
    setPending(false);
    if (result.kind === "ok") {
      if ("temporaryPassword" in result.data) setCredential(result.data);
      setSheet(null);
      setReload((n) => n + 1);
      toast.success(
        sheet.kind === "create"
          ? "Akun staf dibuat. Staf perlu mengubah kata sandi saat pertama kali masuk."
          : "Peran staf disimpan.",
      );
      return;
    }
    if (result.kind === "error" && result.csrfToken) setCsrf(result.csrfToken);
    // Errors the owner can fix in place keep the sheet and its input.
    if (result.kind === "error" && sheet.kind === "create") {
      if (result.code === "CONFLICT")
        return setEmailError(
          "Email ini sudah dipakai akun lain. Gunakan email lain.",
        );
      if (result.code === "VALIDATION_ERROR")
        return setSheetMessage(
          "Belum dapat membuat akun. Periksa email dan peran, lalu coba lagi.",
        );
    }
    if (
      result.kind === "error" &&
      [
        "CSRF_INVALID",
        "NETWORK_ERROR",
        "REJECTED",
        "VALIDATION_ERROR",
      ].includes(result.code)
    )
      return setSheetMessage(failure(result.code));
    setSheet(null);
    settle(result);
  }

  function openSheet(next: NonNullable<typeof sheet>) {
    returnTo.current = next.kind === "roles" ? focusOrigin() : null;
    setCredential(null);
    setMessage("");
    setSheetMessage("");
    setEmail("");
    setEmailError("");
    setRolesError("");
    setRoles(
      next.kind === "roles"
        ? next.staff.roles
        : assignable.filter((role) => role === "INVITATION_MANAGER"),
    );
    setSheet(next);
  }

  function filter(next: Filters) {
    setCredential(null);
    setData(null);
    setLoading(true);
    setPage(1);
    setFilters(next);
    const query = new URLSearchParams({
      ...(next.role ? { role: next.role } : {}),
      ...(next.status ? { status: next.status } : {}),
    }).toString();
    window.history.replaceState(
      window.history.state,
      "",
      query ? `?${query}` : window.location.pathname,
    );
  }
  function turn(step: number) {
    setLoading(true);
    setCredential(null);
    setPage((n) => n + step);
  }
  function choose(staff: Staff, kind: ActionKind) {
    setCredential(null);
    setPassword("");
    setPasswordError("");
    setAction({ staff, kind });
  }

  /** Why a row offers no actions, or null when it does. */
  function protectedReason(staff: Staff) {
    if (staff.isPrimaryOwner) return "Akun utama dilindungi.";
    if (staff.id === viewer.id) return "Akun Anda tidak dapat diubah di sini.";
    if (isOwner(staff.roles) && !viewer.isPrimaryOwner)
      return "Hanya pemilik utama dapat mengubah akun ini.";
    return null;
  }

  const roleSheetOptions =
    sheet?.kind === "roles"
      ? allRoles.filter(
          (role) =>
            role !== "OWNER" &&
            (assignable.includes(role) || sheet.staff.roles.includes(role)),
        )
      : allRoles.filter((role) => assignable.includes(role));
  const rolesUnchanged =
    sheet?.kind === "roles" &&
    roles.length === sheet.staff.roles.length &&
    roles.every((role) => sheet.staff.roles.includes(role));
  const blocked = action?.kind === "promote" && promotionBlocked(action.staff);

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <PageHeader
        title="Staf"
        description="Atur siapa yang dapat masuk ke dashboard dan bagian mana yang dapat dibuka."
        actions={
          <Button
            ref={createButton}
            type="button"
            disabled={!hydrated || pending || uncertain || !data}
            onClick={() => openSheet({ kind: "create" })}
          >
            Tambah staf
          </Button>
        }
      />
      <ActionFeedback
        tone={tone}
        action={
          uncertain && (
            <Button
              size="sm"
              variant="secondary"
              type="button"
              onClick={() => {
                setUncertain(false);
                setMessage("");
                closeAction();
                refresh();
              }}
            >
              Periksa status akun staf
            </Button>
          )
        }
      >
        {message}
      </ActionFeedback>
      {credential && (
        <Card
          aria-label="Akses sementara"
          className="flex flex-col items-start gap-3"
        >
          <CardTitle asChild>
            <h2 className="text-base">
              Kata sandi sementara (hanya ditampilkan sekali)
            </h2>
          </CardTitle>
          <p className="max-w-full wrap-anywhere">{credential.staff.email}</p>
          <code className="max-w-full wrap-anywhere">
            {credential.temporaryPassword}
          </code>
          <p>
            Sampaikan secara pribadi kepada pemilik akun ini. Kata sandi akan
            hilang saat ditutup, halaman dimuat ulang, atau halaman
            disembunyikan.
          </p>
          <Button variant="secondary" onClick={() => setCredential(null)}>
            Tutup kata sandi sementara
          </Button>
        </Card>
      )}
      <section
        aria-labelledby="staff-list-title"
        className="flex flex-col gap-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <CardTitle asChild>
            <h2 id="staff-list-title" className="text-base">
              Daftar akun
            </h2>
          </CardTitle>
          <ListToolbar>
            <FormSelect
              id="staff-role-filter"
              aria-label="Peran"
              className="w-auto min-w-40"
              value={filters.role ?? ""}
              disabled={pending}
              emptyLabel="Semua peran"
              options={roleOptions}
              onValueChange={(role) =>
                filter({
                  ...filters,
                  role: (role || undefined) as Filters["role"],
                })
              }
            />
            <FormSelect
              id="staff-status"
              aria-label="Status"
              className="w-auto min-w-36"
              value={filters.status ?? ""}
              disabled={pending}
              emptyLabel="Semua status"
              options={statusOptions}
              onValueChange={(status) =>
                filter({
                  ...filters,
                  status: (status || undefined) as Filters["status"],
                })
              }
            />
          </ListToolbar>
        </div>
        {loading ? (
          <LoadingState label="Memuat daftar staf…">
            <Skeleton className="h-40 w-full" />
          </LoadingState>
        ) : !data ? (
          <LoadError subject="daftar staf" retry={refresh} />
        ) : data.items.length === 0 ? (
          <Empty className="border">
            <EmptyHeader>
              <EmptyTitle>
                <h3>
                  {filtered
                    ? "Tidak ada akun yang cocok"
                    : "Belum ada akun staf"}
                </h3>
              </EmptyTitle>
              <EmptyDescription>
                {filtered
                  ? "Coba peran atau status lain, atau hapus filter."
                  : "Akun yang Anda tambahkan akan muncul di sini."}
              </EmptyDescription>
            </EmptyHeader>
            {filtered && (
              <EmptyContent>
                <Button variant="secondary" onClick={() => filter({})}>
                  Hapus filter
                </Button>
              </EmptyContent>
            )}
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
                {data.items.map((staff) => {
                  const reason = protectedReason(staff);
                  const owner = isOwner(staff.roles);
                  const busy = pending || uncertain;
                  return (
                    <TableRow key={staff.id} role="row">
                      <TableHead
                        scope="row"
                        role="rowheader"
                        className="py-2 font-normal whitespace-normal"
                      >
                        <span className="block font-medium wrap-anywhere">
                          {staff.email}
                        </span>
                        <RoleBadges
                          staff={staff}
                          self={staff.id === viewer.id}
                        />
                        {/* The sign-in column is hidden below lg; keep it as a second line. */}
                        <span className="mt-1 block text-xs text-muted-foreground lg:hidden">
                          Terakhir masuk:{" "}
                          {staff.lastLoginAt ? (
                            <DateValue value={staff.lastLoginAt} />
                          ) : (
                            "belum pernah"
                          )}
                        </span>
                        {reason && (
                          <span className="mt-1 flex items-start gap-1 text-xs text-muted-foreground">
                            <Lock
                              aria-hidden="true"
                              className="mt-0.5 size-3 shrink-0"
                            />
                            {reason}
                          </span>
                        )}
                      </TableHead>
                      <TableCell role="cell">
                        <ActiveBadge active={staff.status === "ACTIVE"} />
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
                        {reason ? null : (
                          <RowActions label={`Aksi untuk ${staff.email}`}>
                            {owner ? (
                              <DropdownMenuItem
                                disabled={busy}
                                onSelect={() => choose(staff, "revoke")}
                              >
                                Cabut kepemilikan
                              </DropdownMenuItem>
                            ) : (
                              <>
                                <DropdownMenuItem
                                  disabled={busy}
                                  onSelect={() =>
                                    openSheet({ kind: "roles", staff })
                                  }
                                >
                                  Ubah peran
                                </DropdownMenuItem>
                                {viewer.isPrimaryOwner && (
                                  <DropdownMenuItem
                                    disabled={busy}
                                    onSelect={() => choose(staff, "promote")}
                                  >
                                    Jadikan pemilik
                                  </DropdownMenuItem>
                                )}
                              </>
                            )}
                            <DropdownMenuItem
                              disabled={busy}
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
                              disabled={busy}
                              onSelect={() => choose(staff, "reset")}
                            >
                              Atur ulang kata sandi
                            </DropdownMenuItem>
                          </RowActions>
                        )}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
            <ListFooter
              label="Navigasi halaman akun"
              noun="akun"
              page={data.page}
              shown={data.items.length}
              disabled={pending}
              onPage={(n) => turn(n - page)}
            />
          </>
        )}
      </section>
      {/* The list comes first; the role dictionary is reference, opened on demand. */}
      <Accordion type="single" collapsible className="rounded-lg border px-4">
        <AccordionItem value="peran">
          <AccordionTrigger className="py-3 text-base">
            Tentang peran dan akses
          </AccordionTrigger>
          <AccordionContent className="flex flex-col gap-3 pb-4 text-sm">
            <dl className="grid gap-3 md:grid-cols-3">
              {(
                ["OWNER", "INVITATION_MANAGER", "INVITATION_SENDER"] as const
              ).map((role) => (
                <div key={role} className="flex flex-col gap-0.5">
                  <dt className="font-medium">{roleLabels[role]}</dt>
                  <dd className="text-muted-foreground">{roleAccess[role]}</dd>
                </div>
              ))}
            </dl>
            <p className="text-muted-foreground">
              Pemilik utama dilindungi. Hanya pemilik utama yang dapat menambah,
              mengubah, atau mencabut pemilik tambahan.
            </p>
          </AccordionContent>
        </AccordionItem>
      </Accordion>
      <Sheet
        open={sheet !== null}
        onOpenChange={(open) => {
          if (!open && !pending) setSheet(null);
        }}
      >
        <SheetContent
          className="w-full gap-0 p-0 sm:max-w-lg"
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            (returnTo.current ?? createButton.current)?.focus();
          }}
        >
          <SheetHeader className="border-b">
            <SheetTitle className="text-lg font-semibold">
              {sheet?.kind === "roles" ? "Ubah peran" : "Tambah staf"}
            </SheetTitle>
            <SheetDescription className="wrap-anywhere">
              {sheet?.kind === "roles"
                ? sheet.staff.email
                : "Staf masuk dengan kata sandi sementara, lalu menggantinya saat pertama kali masuk."}
            </SheetDescription>
          </SheetHeader>
          <form
            className="flex flex-1 flex-col"
            aria-busy={pending}
            noValidate
            onSubmit={(event) => void submitSheet(event)}
          >
            <div className="flex flex-1 flex-col gap-6 p-4">
              <ActionFeedback tone="error">{sheetMessage}</ActionFeedback>
              {sheet?.kind === "create" && (
                <Field data-invalid={emailError ? true : undefined}>
                  <FieldLabel htmlFor="staff-email">Email staf</FieldLabel>
                  <Input
                    id="staff-email"
                    type="email"
                    maxLength={254}
                    autoComplete="off"
                    value={email}
                    disabled={pending}
                    aria-invalid={emailError ? true : undefined}
                    aria-describedby={
                      emailError ? "staff-email-error" : undefined
                    }
                    onChange={(e) => {
                      setEmail(e.target.value);
                      setEmailError("");
                    }}
                  />
                  {emailError && (
                    <FieldError id="staff-email-error">{emailError}</FieldError>
                  )}
                </Field>
              )}
              <RoleChoices
                id={sheet?.kind === "roles" ? "staff-edit-role" : "staff-role"}
                options={roleSheetOptions}
                value={roles}
                disabled={pending}
                error={rolesError}
                onChange={(next) => {
                  setRoles(next);
                  setRolesError("");
                }}
              />
            </div>
            <SheetFooter>
              <Button
                type="button"
                variant="secondary"
                disabled={pending}
                onClick={() => setSheet(null)}
              >
                Batal
              </Button>
              <Button type="submit" disabled={pending || rolesUnchanged}>
                {sheet?.kind === "roles"
                  ? pending
                    ? "Menyimpan…"
                    : "Simpan peran"
                  : pending
                    ? "Membuat…"
                    : "Buat akun staf"}
              </Button>
            </SheetFooter>
          </form>
        </SheetContent>
      </Sheet>
      {action && !uncertain && (
        <ConfirmationDialog
          id="staff-action-title"
          describedBy="staff-action-description"
          heading={dialogCopy[action.kind].heading}
          confirmLabel={dialogCopy[action.kind].confirm}
          pendingLabel={dialogCopy[action.kind].pending}
          // Only actions that remove access get the quiet red; promote and activate stay primary.
          destructive={["disable", "revoke", "reset"].includes(action.kind)}
          mutedDestructive={["disable", "revoke", "reset"].includes(
            action.kind,
          )}
          confirmDisabled={Boolean(blocked)}
          pending={pending}
          onCancel={closeAction}
          onConfirm={() => void confirmAction()}
        >
          <p className="wrap-anywhere">
            <strong>{action.staff.email}</strong>
          </p>
          <p>
            {blocked ||
              {
                reset:
                  "Kata sandi sementara baru akan menggantikan kata sandi lama, dan pemilik akun perlu masuk lagi.",
                disable: "Akun ini akan langsung kehilangan akses.",
                activate:
                  "Akun ini dapat masuk kembali menggunakan kata sandinya saat ini.",
                promote:
                  "Pemilik tambahan dapat membuka seluruh dashboard dan mengelola staf, tetapi tidak dapat mengubah akun pemilik.",
                revoke:
                  "Akun ini kembali menjadi Admin undangan dan langsung keluar dari dashboard.",
              }[action.kind]}
          </p>
          {needsPassword(action) && !blocked && (
            <form
              noValidate
              onSubmit={(event) => {
                event.preventDefault();
                void confirmAction();
              }}
            >
              <Field data-invalid={passwordError ? true : undefined}>
                <FieldLabel htmlFor="staff-confirm-password">
                  Kata sandi Anda
                </FieldLabel>
                <Input
                  ref={passwordInput}
                  id="staff-confirm-password"
                  type="password"
                  autoComplete="current-password"
                  value={password}
                  disabled={pending}
                  aria-invalid={passwordError ? true : undefined}
                  aria-describedby={
                    passwordError
                      ? "staff-confirm-password-error"
                      : "staff-confirm-password-description"
                  }
                  onChange={(e) => {
                    setPassword(e.target.value);
                    setPasswordError("");
                  }}
                />
                {passwordError ? (
                  <FieldError id="staff-confirm-password-error">
                    {passwordError}
                  </FieldError>
                ) : (
                  <FieldDescription id="staff-confirm-password-description">
                    Perubahan akun pemilik perlu dikonfirmasi dengan kata sandi
                    Anda.
                  </FieldDescription>
                )}
              </Field>
            </form>
          )}
        </ConfirmationDialog>
      )}
    </div>
  );
}
