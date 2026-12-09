"use client";
import { ActionFeedback, type FeedbackTone } from "./action-feedback";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type {
  AdminStaffListResponse,
  AdminStaffProvisionResponse,
} from "@wedding-invitation/api-client/src/index";
import * as api from "../src/staff/client";
import { SESSION_ENDED_PATH } from "../src/auth/auth-state";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { NativeSelect } from "./ui/native-select";
import { Card } from "./ui/card";
import { Label } from "./ui/label";

type Action = {
  id: string;
  email: string;
  kind: "reset" | "disable" | "activate";
};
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
        setMessage(
          "Daftar staf belum dapat dimuat. Periksa akses dan koneksi, lalu muat ulang.",
        );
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
      setTone("success");
      if ("temporaryPassword" in result.data) setCredential(result.data);
      setEmail("");
      setAction(null);
      setReload((n) => n + 1);
      setMessage(
        create
          ? "Akun staf dibuat. Staf harus mengubah kata sandi saat pertama kali masuk."
          : action?.kind === "activate"
            ? "Akun staf diaktifkan."
            : "Akun staf diperbarui. Sesi yang terdampak sudah diakhiri.",
      );
    } else if (result.kind === "uncertain") {
      setTone("warning");
      setUncertain(true);
      setMessage(
        "Hasil perubahan belum terkonfirmasi. Muat ulang daftar untuk memeriksa akun. Jika kata sandi sementara hilang, atur ulang setelah memeriksa akun. Kata sandi sementara baru akan diterbitkan dan sesi sebelumnya diakhiri.",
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
          ? "Permintaan bertentangan dengan data akun. Muat ulang lalu periksa email dan status staf."
          : result.code === "FORBIDDEN"
            ? "Hanya pemilik yang dapat mengelola staf."
            : result.code === "CSRF_INVALID"
              ? "Verifikasi sesi gagal. Tindakan tidak diulang. Periksa sesi lalu coba lagi."
              : "Permintaan ditolak. Periksa email dan status akun.",
      );
    }
  }
  return (
    <div className="mt-6 flex flex-col gap-4">
      <p>
        Tamu menandatangani buku tamu fisik. Kedua peran staf dapat masuk dan
        mengubah kata sandi sendiri. Pencatatan kehadiran digital ditutup.
        Menonaktifkan akun atau mengatur ulang kata sandi mengakhiri seluruh
        sesinya.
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
          <Label className="flex flex-col gap-1.5">
            Peran penerima tamu
            <NativeSelect
              aria-label="Peran penerima tamu"
              value={staffRole}
              disabled={pending || uncertain}
              onChange={(event) =>
                setStaffRole(event.target.value as typeof staffRole)
              }
            >
              <option value="GUEST_MANAGER">Pengelola tamu</option>
              <option value="CHECKIN_STAFF">
                Petugas penerima tamu (peran lama)
              </option>
            </NativeSelect>
          </Label>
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
        <Label className="flex w-full flex-col gap-1.5">
          Status
          <NativeSelect
            value={status}
            disabled={pending}
            onChange={(e) => {
              setCredential(null);
              setData(null);
              setLoading(true);
              setPage(1);
              setStatus(e.target.value as typeof status);
            }}
          >
            <option value="">Semua status</option>
            <option value="ACTIVE">Aktif</option>
            <option value="DISABLED">Dinonaktifkan</option>
          </NativeSelect>
        </Label>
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
                        : "Petugas penerima tamu (peran lama)"}
                    </p>
                    <p>
                      {staff.status} ·{" "}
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
                Halaman sebelumnya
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
                Halaman berikutnya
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
              ? "Kata sandi sementara baru akan menggantikan kata sandi lama dan mengakhiri seluruh sesi aktif."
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
