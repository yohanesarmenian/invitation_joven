"use client";

import { useState, type ReactNode } from "react";
import { RsvpRequestUpdate } from "./invitation-opening-context";

/** The reply request and deadline disappear once the form holds a saved or locked answer. */
export function RsvpRequestScope({
  initiallyOpen,
  heading,
  request,
  children,
}: {
  initiallyOpen: boolean;
  heading: ReactNode;
  request: ReactNode;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(initiallyOpen);
  return (
    <RsvpRequestUpdate value={setOpen}>
      <div className="rsvp-section-copy">
        {heading}
        {open ? request : null}
      </div>
      {children}
    </RsvpRequestUpdate>
  );
}
