import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./globals.css";
import { sans } from "./fonts";
import { PointerFocus } from "../components/pointer-focus";

export const metadata: Metadata = {
  title: { default: "HeyJo — Admin Pernikahan", template: "%s · HeyJo" },
  description: "Pengelolaan undangan pernikahan Jo dan Venta.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: ReactNode;
}>) {
  return (
    // The font variable sits on <html> so :root tokens can reference it.
    <html lang="id" className={sans.variable}>
      <body>
        {children}
        <PointerFocus />
      </body>
    </html>
  );
}
