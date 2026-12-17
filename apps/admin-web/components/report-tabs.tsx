"use client";

import { useState, type ReactNode } from "react";
import { PageHeader } from "./page-header";
import { Tabs, TabsList, TabsTrigger } from "./ui/tabs";

export function ReportTabs({
  initialTab,
  children,
}: {
  initialTab: "katering" | "rsvp";
  children: ReactNode;
}) {
  const [tab, setTab] = useState<string>(initialTab);
  return (
    <>
      <PageHeader
        title={tab === "rsvp" ? "Laporan dan batas RSVP" : "Laporan"}
      />
      <Tabs value={tab} onValueChange={setTab} className="gap-6">
        <TabsList variant="line" aria-label="Bagian laporan">
          <TabsTrigger value="katering">Katering</TabsTrigger>
          <TabsTrigger value="rsvp">RSVP</TabsTrigger>
        </TabsList>
        {children}
      </Tabs>
    </>
  );
}
