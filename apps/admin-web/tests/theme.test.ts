import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const globals = readFileSync("app/globals.css", "utf8");
const root = globals.match(/:root\s*\{([^}]*)\}/)?.[1] ?? "";

describe("admin theme", () => {
  it("uses the neutral shadcn theme with the plum accent tokens", () => {
    const tokens: Record<string, string> = {
      primary: "#6B2D5C",
      "primary-foreground": "#FFFFFF",
      ring: "#6B2D5C",
      accent: "#F3E8EE",
      "accent-foreground": "#6B2D5C",
      "sidebar-primary": "#6B2D5C",
      "sidebar-accent": "#F3E8EE",
      "sidebar-accent-foreground": "#6B2D5C",
      "sidebar-ring": "#6B2D5C",
      "chart-1": "#6B2D5C",
      "chart-2": "#8A6A2F",
      "chart-3": "#71717A",
      "chart-4": "#D4D4D8",
      "muted-foreground": "oklch(0.5 0 0)",
      radius: "0.625rem",
    };
    for (const [name, value] of Object.entries(tokens))
      expect(root.toLowerCase(), name).toContain(
        `--${name}: ${value};`.toLowerCase(),
      );
  });

  it("keeps destructive distinct from primary", () => {
    const token = (name: string) =>
      root.match(new RegExp(`--${name}:\\s*([^;]+);`))?.[1];
    expect(token("destructive")).toBeTruthy();
    expect(token("destructive")).not.toBe(token("primary"));
  });

  it("has no dark mode", () => {
    expect(globals).not.toMatch(/\.dark\b/);
  });

  it("loads only Geist", () => {
    const fonts = readFileSync("app/fonts.ts", "utf8");
    expect(fonts).not.toMatch(/Spectral|TikTok_Sans/);
  });

  it("no longer loads the legacy editorial CSS", () => {
    expect(globals).not.toMatch(/admin-legacy\.css|editorial\.css/);
    expect(existsSync("app/admin-legacy.css")).toBe(false);
    expect(existsSync("app/editorial.css")).toBe(false);
  });

  it("uses no class that only the legacy CSS defined", () => {
    // Generated once from the selectors of app/admin-legacy.css and app/editorial.css; skip-link stays in globals.css.
    const legacy = new Set([
      "account-return",
      "action-feedback-anchor",
      "admin-account",
      "admin-main",
      "admin-shell",
      "admin-sidebar",
      "attendance-section",
      "attendance-table",
      "brand",
      "brand-couple",
      "brand-wordmark",
      "catering-panel",
      "checkbox-label",
      "checkin-account",
      "checkin-header",
      "checkin-page",
      "checkin-workspace",
      "create-columns",
      "create-deadline",
      "create-event-summary",
      "create-fields",
      "create-grid",
      "create-preview",
      "create-preview-copy",
      "create-recovery",
      "create-review",
      "create-sidebar",
      "create-step",
      "create-summary",
      "create-summary-empty",
      "creation-confirmation",
      "dashboard-columns",
      "dashboard-empty",
      "dashboard-error",
      "dashboard-heading",
      "dashboard-heading-copy",
      "dashboard-loading",
      "dashboard-primary",
      "dashboard-rsvp-section",
      "dashboard-section",
      "dashboard-sections",
      "dashboard-task-links",
      "dashboard-tasks",
      "detail-actions",
      "detail-cards",
      "detail-inline-link",
      "detail-list",
      "detail-section",
      "detail-table",
      "dialog-actions",
      "event-catalog",
      "event-catalog-card",
      "event-content-workspace",
      "event-facts",
      "event-management-workspace",
      "event-override-row",
      "event-readiness",
      "event-state",
      "event-summary",
      "event-workspace-actions",
      "eyebrow",
      "field",
      "field-error",
      "filter-search",
      "form-actions",
      "form-error",
      "greeting-name",
      "guest-import",
      "guest-list-example",
      "guest-list-family",
      "guest-message-text",
      "hint",
      "identity",
      "import-commit",
      "import-example",
      "import-outcome",
      "import-row",
      "import-rows",
      "import-settings",
      "import-status",
      "import-status-ERROR",
      "import-status-VALID_WITH_WARNINGS",
      "import-summary",
      "import-summary-line",
      "import-warning",
      "invitation-actions",
      "invitation-copy-link",
      "invitation-create",
      "invitation-created",
      "invitation-detail",
      "invitation-dialog-form",
      "invitation-edit",
      "invitation-eligibility-cell",
      "invitation-eligibility-filters",
      "invitation-eligibility-warning",
      "invitation-empty",
      "invitation-filters",
      "invitation-guest-group",
      "invitation-heading",
      "invitation-identity",
      "invitation-identity-link",
      "invitation-manage",
      "invitation-message-actions",
      "invitation-message-editor",
      "invitation-music-fields",
      "invitation-music-settings",
      "invitation-music-volume",
      "invitation-name",
      "invitation-overview",
      "invitation-overview-card",
      "invitation-overview-metrics",
      "invitation-overview-sessions",
      "invitation-pagination",
      "invitation-results",
      "invitation-row",
      "invitation-row-history",
      "invitation-row-sharing",
      "invitation-rsvp",
      "invitation-section",
      "invitation-section-nav",
      "invitation-session-labels",
      "invitation-share",
      "invitation-sharing",
      "invitation-sharing-cell",
      "invitation-sharing-controls",
      "invitation-sharing-flow",
      "invitation-table",
      "invitation-table--responsive",
      "invitee-management-table",
      "invitee-row",
      "lifecycle-actions",
      "lifecycle-section",
      "list-more",
      "list-more-fields",
      "list-page-size",
      "list-toolbar",
      "loading-grid",
      "login-card",
      "login-page",
      "logout",
      "management-heading",
      "message-action-notice",
      "message-moderation",
      "message-table",
      "metric",
      "metric-grid",
      "metric-grid--four",
      "mobile-current",
      "navigation-group",
      "navigation-group-label",
      "navigation-icon",
      "navigation-sheet",
      "navigation-toggle",
      "notice",
      "override-grid",
      "panel",
      "parking-map",
      "primary-navigation",
      "public-url-control",
      "record-delete",
      "report-table",
      "results-heading",
      "rsvp-metrics",
      "rsvp-override-form",
      "rsvp-queues",
      "rundown-list",
      "section-heading",
      "table-actions",
      "venue-admin-preview",
      "wedding-session-content",
      "wedding-session-count",
      "wedding-session-details",
      "wedding-session-grid",
      "wedding-session-option",
      "wedding-session-review",
      "wedding-session-state",
      "wedding-session-warning",
    ]);
    const sources = (dir: string): string[] =>
      readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
        const path = join(dir, entry.name);
        if (entry.isDirectory())
          return entry.name === "ui" ? [] : sources(path);
        return path.endsWith(".tsx") ? [path] : [];
      });
    const hits = ["components", "app"].flatMap((dir) =>
      sources(dir).flatMap((file) =>
        [
          ...readFileSync(file, "utf8").matchAll(
            /className=(?:"([^"]*)"|\{`([^`]*)`\})|cn\(\s*"([^"]*)"/g,
          ),
        ]
          .flatMap((match) =>
            match
              .slice(1)
              .join(" ")
              .split(/\s+/)
              .filter((name) => legacy.has(name)),
          )
          .map((name) => `${file}: ${name}`),
      ),
    );
    expect(hits).toEqual([]);
  });
});
