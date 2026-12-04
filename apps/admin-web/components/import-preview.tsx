import type { ImportState, ImportAction } from "../src/imports/state";

const previewTime = new Intl.DateTimeFormat("id-ID", {
  timeZone: "Asia/Jakarta",
  dateStyle: "medium",
  timeStyle: "short",
});

export function ImportPreview({
  state,
  dispatch,
}: {
  state: ImportState;
  dispatch: (action: ImportAction) => void;
}) {
  const preview = state.preview;
  if (!preview) return null;
  const workbook = preview.templateVersion === 2;
  const namedGuests = preview.rows.reduce(
    (count, row) => count + (row.parsed?.invitees.length ?? 0),
    0,
  );
  const sessionCounts = new Map<string, { name: string; count: number }>();
  let bothSessions = 0;
  if (workbook) {
    for (const { parsed } of preview.rows) {
      if (!parsed) continue;
      if (parsed.eligibleEventSlugs.length === 2) bothSessions++;
      for (const [index, slug] of parsed.eligibleEventSlugs.entries()) {
        const session = sessionCounts.get(slug);
        if (session) session.count++;
        else
          sessionCounts.set(slug, {
            name: parsed.eligibleEventNames?.[index] ?? slug,
            count: 1,
          });
      }
    }
  }
  const blankDeadline = workbook
    ? "Mengikuti batas waktu RSVP bawaan"
    : "Tanpa batas waktu";
  const editable = state.stage === "PREVIEW_READY";
  return (
    <section aria-labelledby="preview-title" className="import-preview">
      <h2 id="preview-title">Pratinjau keluarga</h2>
      <p>
        Periksa data di bawah. Undangan dibuat setelah Anda mengonfirmasi impor.
      </p>
      <dl className="import-summary">
        <div>
          <dt>{workbook ? "Jumlah undangan" : "Jumlah baris"}</dt>
          <dd>{preview.summary.totalRows}</dd>
        </div>
        <div>
          <dt>Valid (termasuk peringatan)</dt>
          <dd>{preview.summary.validRows}</dd>
        </div>
        <div>
          <dt>Baris dengan peringatan</dt>
          <dd>{preview.summary.warningRows}</dd>
        </div>
        <div>
          <dt>Baris bermasalah</dt>
          <dd>{preview.summary.errorRows}</dd>
        </div>
        {workbook && (
          <div>
            <dt>Tamu terdaftar pada baris valid</dt>
            <dd>{namedGuests}</dd>
          </div>
        )}
        <div>
          <dt>Keluarga terpilih</dt>
          <dd>{state.selected.length}</dd>
        </div>
      </dl>
      {workbook && sessionCounts.size > 0 && (
        <>
          <h3>Sesi pada baris valid</h3>
          <ul>
            {[...sessionCounts].map(([slug, session]) => (
              <li key={slug}>
                {session.name}: {session.count}
              </li>
            ))}
          </ul>
          <p>
            {bothSessions} undangan mencakup dua sesi. Setiap undangan dihitung di kedua sesi.
          </p>
        </>
      )}
      <p>
        Pratinjau berlaku hingga:{" "}
        <time dateTime={preview.expiresAt}>
          {previewTime.format(new Date(preview.expiresAt))} WIB
        </time>
        .
      </p>
      <ol className="import-rows" aria-label="Daftar keluarga dalam pratinjau">
        {preview.rows.map((row) => (
          <li
            key={row.rowNumber}
            className="import-row"
            aria-labelledby={`row-title-${row.rowNumber}`}
          >
            <header>
              <h3 id={`row-title-${row.rowNumber}`}>
                {workbook ? "Baris di lembar Invitations" : "Baris"} {row.rowNumber}
                {row.parsed ? ` — ${row.parsed.displayName}` : ""}
              </h3>
              <strong className={`import-status import-status-${row.status}`}>
                {row.status}
              </strong>
            </header>
            {row.parsed && (
              <>
                <dl className="import-settings">
                  <div>
                    <dt>Nama sapaan</dt>
                    <dd>{row.parsed.greetingName ?? "Belum diisi"}</dd>
                  </div>
                  <div>
                    <dt>Izinkan pendamping</dt>
                    <dd>{row.parsed.allowPlusOne ? "Ya" : "Tidak"}</dd>
                  </div>
                  <div>
                    <dt>Jumlah maksimal anak tambahan</dt>
                    <dd>{row.parsed.maxAdditionalChildren}</dd>
                  </div>
                  <div>
                    <dt>Batas waktu RSVP (WIB)</dt>
                    <dd>
                      {row.parsed.rsvpDeadlineAt ? (
                        <time dateTime={row.parsed.rsvpDeadlineAt}>
                          {row.parsed.rsvpDeadlineLocal}
                        </time>
                      ) : (
                        blankDeadline
                      )}
                    </dd>
                  </div>
                  <div>
                    <dt>
                      {workbook
                        ? "Sesi pernikahan yang dapat dihadiri"
                        : "Slug acara yang diizinkan"}
                    </dt>
                    <dd>
                      {(
                        row.parsed.eligibleEventNames ??
                        row.parsed.eligibleEventSlugs
                      ).join(", ") || "Tidak ada"}
                    </dd>
                  </div>
                </dl>
                <details>
                  <summary>
                    Tamu ({row.parsed.invitees.length}) — baris{" "}
                    {row.rowNumber}
                  </summary>
                  <ol>
                    {row.parsed.invitees.map((i, index) => (
                      <li key={index}>
                        {i.fullName} · {i.category}
                        {i.label !== null ? ` · ${i.label}` : ""}
                      </li>
                    ))}
                  </ol>
                </details>
              </>
            )}
            <div id={`issues-${row.rowNumber}`}>
              {row.errors.length > 0 && (
                <>
                  <h4>Kesalahan</h4>
                  <ul>
                    {row.errors.map((issue, index) => (
                      <li key={index}>
                        <strong>{issue.code}</strong>
                        {issue.column
                          ? ` · Kolom: ${issue.column}`
                          : " · Seluruh baris"}
                        {issue.field === "eventIds"
                          ? " · Sesi pernikahan"
                          : issue.field
                            ? ` · Kolom: ${issue.field}`
                            : ""}
                        : {issue.message}
                      </li>
                    ))}
                  </ul>
                </>
              )}
              {row.warnings.length > 0 && (
                <>
                  <h4>Peringatan</h4>
                  <ul>
                    {row.warnings.map((issue, index) => (
                      <li key={index}>
                        <strong>{issue.code}</strong>
                        {issue.column
                          ? ` · Kolom: ${issue.column}`
                          : " · Seluruh baris"}
                        {issue.field ? ` · Kolom: ${issue.field}` : ""}:{" "}
                        {issue.message}
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </div>
            {row.status === "VALID_WITH_WARNINGS" && (
              <div className="import-warning">
                {row.warnings.some((i) => i.code === "POSSIBLE_DUPLICATE") && (
                  <p>
                    Keluarga ini mungkin sudah terdaftar. Impor membuat undangan baru tanpa menggabungkan atau memperbarui data sebelumnya.
                  </p>
                )}
                <label className="checkbox-label">
                  <input
                    type="checkbox"
                    checked={state.acknowledged.includes(row.rowNumber)}
                    disabled={!editable}
                    aria-describedby={`issues-${row.rowNumber}`}
                    onChange={(e) =>
                      dispatch({
                        type: "acknowledge",
                        rowNumber: row.rowNumber,
                        checked: e.target.checked,
                      })
                    }
                  />
                  Saya sudah memeriksa peringatan pada baris {row.rowNumber}
                </label>
              </div>
            )}
            <label className="checkbox-label">
              <input
                type="checkbox"
                checked={state.selected.includes(row.rowNumber)}
                disabled={
                  !editable ||
                  row.status === "ERROR" ||
                  (row.status === "VALID_WITH_WARNINGS" &&
                    !state.acknowledged.includes(row.rowNumber))
                }
                aria-describedby={`issues-${row.rowNumber}`}
                onChange={(e) =>
                  dispatch({
                    type: "select",
                    rowNumber: row.rowNumber,
                    checked: e.target.checked,
                  })
                }
              />
              Pilih baris {row.rowNumber}
            </label>
          </li>
        ))}
      </ol>
    </section>
  );
}
