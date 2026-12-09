"use client";

import { Alert } from "../../components/ui/alert";
import { Button } from "../../components/ui/button";

export default function ProtectedError({ retry }: { retry: () => void }) {
  return (
    <Alert variant="error" className="flex flex-col items-start gap-2">
      <h2 className="text-base font-semibold">Halaman belum dapat dimuat</h2>
      <p>Coba lagi. Belum ada perubahan yang disimpan.</p>
      <Button variant="secondary" onClick={() => retry()}>
        Coba lagi
      </Button>
    </Alert>
  );
}
