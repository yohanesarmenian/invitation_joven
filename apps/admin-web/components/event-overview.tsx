import type { EventOverview, ManagedEvent } from "../src/events/client";

const wib = new Intl.DateTimeFormat("id-ID", {
  timeZone: "Asia/Jakarta",
  dateStyle: "medium",
  timeStyle: "short",
  hourCycle: "h23",
});
const materialLabels: Record<EventOverview["parking"], string> = {
  missing: "Belum diatur · opsional",
  draft: "Draf tersimpan · belum diterbitkan",
  published: "Sudah diterbitkan",
  changed: "Sudah diterbitkan · draf telah berubah",
  unavailable: "Tidak tersedia",
};

function materialLabel(state: EventOverview["parking"], isActive: boolean) {
  if (isActive) return materialLabels[state];
  if (state === "published")
    return "Versi terbit tersimpan · tersembunyi dari tamu";
  if (state === "changed")
    return "Versi terbit tersimpan · draf telah berubah · tersembunyi dari tamu";
  return materialLabels[state];
}

export function publishedMaterialVisibility(isActive: boolean) {
  return isActive
    ? "Tamu dengan undangan yang berlaku untuk sesi ini dapat melihat materi yang sudah diterbitkan."
    : "Versi terbit tetap tersimpan. Tamu tidak dapat melihat materi untuk acara yang tidak aktif ini.";
}

export function EventFacts({
  event,
  overview,
}: {
  event: ManagedEvent;
  overview?: EventOverview;
}) {
  return (
    <dl className="my-3 grid gap-2.5 [&_dt]:font-semibold">
      <div>
        <dt>Jadwal (WIB)</dt>
        <dd>
          {event.startsAt ? (
            <time dateTime={event.startsAt}>
              {wib.format(new Date(event.startsAt))}
            </time>
          ) : (
            "Waktu mulai belum diisi"
          )}
          {" → "}
          {event.endsAt ? (
            <time dateTime={event.endsAt}>
              {wib.format(new Date(event.endsAt))}
            </time>
          ) : (
            "Tanpa waktu selesai"
          )}
        </dd>
      </div>
      <div>
        <dt>Tempat</dt>
        <dd>
          {event.venueName || "Belum diisi"}
          {event.address ? (
            <>
              <br />
              {event.address}
            </>
          ) : (
            <>
              <br />
              Alamat belum diisi
            </>
          )}
        </dd>
      </div>
      <div>
        <dt>Google Maps</dt>
        <dd>
          {event.googleMapsUrl ? "Sudah diatur" : "Belum diisi · opsional"}
        </dd>
      </div>
      <div>
        <dt>Keluarga dengan undangan aktif untuk sesi ini</dt>
        <dd>{overview?.activeEligibleHouseholds ?? "Tidak tersedia"}</dd>
      </div>
      <div>
        <dt>Keluarga undangan yang mengonfirmasi hadir</dt>
        <dd>{overview?.acceptedHouseholds ?? "Tidak tersedia"}</dd>
      </div>
      <div>
        <dt>Tamu undangan yang mengonfirmasi hadir</dt>
        <dd>{overview?.confirmedPeople ?? "Tidak tersedia"}</dd>
      </div>
      <div>
        <dt>Parkir</dt>
        <dd>
          {materialLabel(overview?.parking ?? "unavailable", event.isActive)}
        </dd>
      </div>
      <div>
        <dt>Susunan acara</dt>
        <dd>
          {materialLabel(overview?.rundown ?? "unavailable", event.isActive)}
        </dd>
      </div>
    </dl>
  );
}

export function EventReadiness({
  event,
  overview,
}: {
  event: ManagedEvent;
  overview?: EventOverview;
}) {
  const states = [overview?.parking, overview?.rundown];
  const hasPublication =
    states.includes("published") || states.includes("changed");
  return (
    <section aria-label="Kesiapan acara">
      <h3>Kesiapan acara</h3>
      <ul className="list-disc ps-5">
        <li>
          Tanggal dan waktu mulai ·{" "}
          {event.startsAt ? "Sudah diatur" : "Belum diisi"}
        </li>
        <li>
          Tanggal dan waktu selesai ·{" "}
          {event.endsAt ? "Sudah diatur" : "Opsional"}
        </li>
        <li>Tempat · {event.venueName ? "Sudah diatur" : "Belum diisi"}</li>
        <li>Alamat · {event.address ? "Sudah diatur" : "Belum diisi"}</li>
        <li>
          Google Maps ·{" "}
          {event.googleMapsUrl ? "Sudah diatur" : "Belum diisi · opsional"}
        </li>
        <li>
          Parkir ·{" "}
          {materialLabel(overview?.parking ?? "unavailable", event.isActive)}
        </li>
        <li>
          Susunan acara ·{" "}
          {materialLabel(overview?.rundown ?? "unavailable", event.isActive)}
        </li>
      </ul>
      {hasPublication ? (
        <p>{publishedMaterialVisibility(event.isActive)}</p>
      ) : null}
      {states.includes("changed") ? (
        <p>Terbitkan kembali agar tamu dapat melihat perubahan draf.</p>
      ) : null}
    </section>
  );
}
