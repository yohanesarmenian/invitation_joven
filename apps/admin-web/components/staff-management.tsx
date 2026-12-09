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

export function StaffManagement({ csrfToken }: { csrfToken: string }) {
  const router = useRouter(),
    lock = useRef(false);
  const [staffRole, setStaffRole] = useState<"GUEST_MANAGER" | "CHECKIN_STAFF">(
    "GUEST_MANAGER",
  );
  const [tone, setTone] = useState<FeedbackTone>("info");
  const [csrf, setCsrf] = useState(csrfToken),
    [data, setData] = useState<AdminStaffListResponse | null>(null),
    [page, setPage] = useState(1),
    [status, setStatus] = useState<"" | "ACTIVE" | "DISABLED">(""),
    [reload, setReload] = useState(0),
    [loading, setLoading] = useState(true),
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
  useEffect(() => {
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
  }, [page, status, reload, router]);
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
  return (
    <div className="mt-6 flex flex-col gap-4">
      <p>
        Kedua peran staf dapat masuk dan mengubah kata sandi sendiri. Check-in
        digital ditutup, jadi tamu menandatangani buku tamu fisik.
      </p>
      <ActionFeedback tone={tone}>{message}</ActionFeedback>
      {credential && (
        <Card
          variant="paper"
          aria-label="Akses sementara"
          className="flex flex-col items-start gap-3"
        >
          <h2 className="text-lg font-semibold">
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
        <h2 className="text-lg font-semibold">Tambah staf</h2>
        <form
          className="grid grid-cols-1 gap-3"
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
      <Card variant="paper" className="flex flex-col items-start gap-3">
        <h2 className="text-lg font-semibold">Daftar akun</h2>
        <div className="flex w-full flex-col gap-1.5">
          <Label htmlFor="staff-status">Status</Label>
          <FormSelect
            id="staff-status"
            value={status}
            disabled={pending}
            emptyLabel="Semua status"
            options={statusOptions}
            onValueChange={(next) => {
              setCredential(null);
              setData(null);
              setLoading(true);
              setPage(1);
              setStatus(next as typeof status);
            }}
          />
        </div>
        <Button variant="secondary" disabled={pending} onClick={refresh}>
          Muat ulang daftar staf
        </Button>
        {loading ? (
          <p>Memuat daftar staf…</p>
        ) : !data ? (
          <p>Daftar staf tidak tersedia.</p>
        ) : (
          <>
            {data.items.length === 0 ? (
              <p>Belum ada akun staf.</p>
            ) : (
              <ul className="grid w-full gap-3">
                {data.items.map((staff) => (
                  <li
                    key={staff.id}
                    className="flex flex-col items-start gap-2 border-t pt-3"
                  >
                    <h3>{staff.email}</h3>
                    <p>
                      {staff.role === "GUEST_MANAGER"
                        ? "Pengelola tamu"
                        : "Penerima tamu"}
                    </p>
                    <p>
                      {staff.status === "ACTIVE" ? "Aktif" : "Nonaktif"} ·{" "}
                      {staff.mustChangePassword
                        ? "Kata sandi harus diubah"
                        : "Kata sandi sudah diatur"}
                    </p>
                    <p>
                      Dibuat: {staff.createdAt} · Terakhir masuk:{" "}
                      {staff.lastLoginAt ?? "Belum pernah"}
                    </p>
                    <Button
                      variant={
                        staff.status === "ACTIVE"
                          ? "destructive-outline"
                          : "secondary"
                      }
                      disabled={pending || uncertain}
                      onClick={() => {
                        setCredential(null);
                        setAction({
                          id: staff.id,
                          email: staff.email,
                          kind:
                            staff.status === "ACTIVE" ? "disable" : "activate",
                        });
                      }}
                    >
                      {staff.status === "ACTIVE" ? "Nonaktifkan" : "Aktifkan"}{" "}
                      {staff.email}
                    </Button>
                    <Button
                      variant="destructive-outline"
                      disabled={pending || uncertain}
                      onClick={() => {
                        setCredential(null);
                        setAction({
                          id: staff.id,
                          email: staff.email,
                          kind: "reset",
                        });
                      }}
                    >
                      Atur ulang kata sandi untuk {staff.email}
                    </Button>
                  </li>
                ))}
              </ul>
            )}
            <p>
              Halaman {data.page.number} dari{" "}
              {Math.max(1, data.page.totalPages)} · {data.page.totalItems} akun
            </p>
            <div className="flex flex-wrap gap-2">
              <Button
                variant="secondary"
                disabled={pending || page <= 1}
                onClick={() => {
                  setLoading(true);
                  setCredential(null);
                  setPage((n) => n - 1);
                }}
              >
                Sebelumnya
              </Button>
              <Button
                variant="secondary"
                disabled={pending || page >= data.page.totalPages}
                onClick={() => {
                  setLoading(true);
                  setCredential(null);
                  setPage((n) => n + 1);
                }}
              >
                Berikutnya
              </Button>
            </div>
          </>
        )}
      </Card>
      {action && !uncertain && (
        <Card
          variant="paper"
          aria-label="Konfirmasi perubahan akun staf"
          className="flex flex-col items-start gap-3"
        >
          <h2 className="text-lg font-semibold">
            {action.kind === "reset"
              ? "Atur ulang kata sandi?"
              : action.kind === "disable"
                ? "Nonaktifkan akun staf?"
                : "Aktifkan akun staf?"}
          </h2>
          <p>{action.email}</p>
          <p>
            {action.kind === "reset"
              ? "Kata sandi sementara baru akan menggantikan kata sandi lama, dan staf perlu masuk lagi."
              : action.kind === "disable"
                ? "Staf ini akan langsung kehilangan akses."
                : "Staf ini dapat masuk kembali menggunakan kata sandinya saat ini."}
          </p>
          <Button
            variant={action.kind === "activate" ? "default" : "destructive"}
            disabled={pending}
            onClick={() => void perform()}
          >
            Konfirmasi perubahan akun staf
          </Button>
          <Button
            variant="secondary"
            disabled={pending}
            onClick={() => setAction(null)}
          >
            Batal
          </Button>
        </Card>
      )}
    </div>
  );
}
