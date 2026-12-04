import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./globals.css";
import "./editorial.css";
import { editorial, interfaceFont } from "./fonts";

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
    <html lang="id">
      <body className={`${editorial.variable} ${interfaceFont.variable}`}>
        {children}
      </body>
    </html>
  );
}
