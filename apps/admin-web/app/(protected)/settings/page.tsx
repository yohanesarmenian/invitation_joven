import { redirect } from "next/navigation";

// A typed /settings opens the first settings page; that page applies its own role check.
export default function SettingsPage() {
  redirect("/settings/rsvp");
}
