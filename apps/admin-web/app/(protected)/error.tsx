"use client";

import { PageError } from "../../components/page-error";

export default function ProtectedError({ retry }: { retry: () => void }) {
  return (
    <PageError title="Belum dapat memuat halaman" retry={() => retry()}>
      Periksa koneksi Anda, lalu coba lagi.
    </PageError>
  );
}
