"use client";

import { LoadError } from "../../components/page-error";

export default function ProtectedError({ retry }: { retry: () => void }) {
  return <LoadError subject="halaman" retry={() => retry()} />;
}
