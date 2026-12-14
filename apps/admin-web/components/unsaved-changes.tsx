"use client";

import { createContext, useContext, useRef, useState } from "react";
import { ConfirmationDialog } from "./confirmation-dialog";

type UnsavedChanges = {
  /** Editors register a live check; drafts include native inputs read at call time. */
  register: (isDirty: () => boolean) => () => void;
  /** Runs `proceed` now, or after the admin confirms discarding a draft. */
  guard: (proceed: () => void) => void;
  /** True while any registered editor holds unsaved work. */
  isDirty: () => boolean;
};

const Context = createContext<UnsavedChanges>({
  register: () => () => {},
  guard: (proceed) => proceed(),
  isDirty: () => false,
});

export const useUnsavedChanges = () => useContext(Context);

export function UnsavedChangesProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const checks = useRef(new Set<() => boolean>());
  const [pending, setPending] = useState<(() => void) | null>(null);
  const [value] = useState<UnsavedChanges>(() => ({
    isDirty: () => [...checks.current].some((isDirty) => isDirty()),
    register: (isDirty) => {
      checks.current.add(isDirty);
      return () => checks.current.delete(isDirty);
    },
    guard: (proceed) => {
      if ([...checks.current].some((isDirty) => isDirty()))
        setPending(() => proceed);
      else proceed();
    },
  }));
  return (
    <Context.Provider value={value}>
      {children}
      {pending && (
        <ConfirmationDialog
          id="discard-changes-title"
          describedBy="discard-changes-description"
          heading="Buang perubahan yang belum disimpan?"
          confirmLabel="Buang perubahan"
          destructive
          pending={false}
          onCancel={() => setPending(null)}
          onConfirm={() => {
            setPending(null);
            pending();
          }}
        >
          <p>Perubahan di halaman ini akan hilang.</p>
        </ConfirmationDialog>
      )}
    </Context.Provider>
  );
}
