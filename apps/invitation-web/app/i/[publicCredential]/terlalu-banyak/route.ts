import { isPublicLinkSegment } from "@/src/server/public-invitation";

// The invitation page redirects here when the API throttles the guest, because a
// Next page cannot answer 429 itself.
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ publicCredential: string }> },
) {
  const { publicCredential } = await params;
  // Only a valid link segment ([a-z0-9_-]) is echoed, so it needs no escaping.
  const retry = isPublicLinkSegment(publicCredential)
    ? `<p><a href="/i/${publicCredential}">Coba lagi</a></p>`
    : "";
  return new Response(
    `<!doctype html>
<html lang="id">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Terlalu banyak percobaan</title>
</head>
<body>
<main>
<h1>Terlalu banyak percobaan. Coba lagi beberapa menit lagi.</h1>
${retry}
</main>
</body>
</html>
`,
    {
      status: 429,
      headers: {
        "Cache-Control": "no-store",
        "Content-Type": "text/html; charset=utf-8",
        "X-Robots-Tag": "noindex",
      },
    },
  );
}
