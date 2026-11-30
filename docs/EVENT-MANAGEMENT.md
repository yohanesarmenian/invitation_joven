# Pengelolaan acara lokal

Slice 16 Oktober 2026: OWNER mengelola konfigurasi acara melalui **Events** (`/events`). Materi parkir/rundown tetap dikelola melalui **Event materials**, dengan draft dan publication terpisah.

## Pemakaian

1. Jalankan mode daily dan login sebagai OWNER. Buka Events, pilih acara existing atau New event.
2. Isi nama, slug, description, waktu mulai/selesai **WIB**, venue, alamat, Google Maps, urutan dan status aktif. Waktu/tempat yang belum diketahui boleh kosong; aplikasi tidak membuat tanggal atau lokasi pengganti.
3. **Save event** langsung menyimpan konfigurasi acara. Perubahan muncul pada undangan ketika tamu memuat ulang halaman; tab tamu yang sudah terbuka tidak menerima push update.
4. Slug dan display order harus unik. Untuk menukar urutan dua acara, gunakan nilai sementara yang belum dipakai, lalu simpan perubahan satu per satu. Belum ada operasi reorder massal yang atomik.
5. Jika ada konflik editor atau hasil simpan tidak diketahui, draft tetap terlihat dan tombol simpan dikunci. **Reload saved events** membaca keadaan backend; jika draft berubah, dialog meminta persetujuan untuk membuang draft. Tidak ada pengulangan simpan otomatis. Untuk create yang responsnya hilang, periksa daftar acara tersimpan sebelum membuat acara lain.

Description tersimpan dalam konfigurasi OWNER, belum menjadi bagian proyeksi undangan publik. Nama pasangan, foto, font, dress code dan konten Figma tidak diubah oleh editor ini. Jadwal rundown yang dipublikasikan juga tidak otomatis ditulis ulang ketika waktu Event berubah; OWNER perlu meninjau materi itu secara terpisah.

## Aturan perlindungan

| Kondisi                                                                              | Perubahan yang diizinkan                                                                                                    | Perubahan yang ditolak                                                                         |
| ------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| Belum ada link undangan/RSVP/check-in                                                | Semua field                                                                                                                 | Slug/order duplikat atau input tidak valid                                                     |
| Sudah ada salah satu referensi, termasuk undangan archived dan pilihan RSVP declined | Nama, description, venue, alamat, Maps, urutan, jadwal sebelum check-in; acara inactive yang dipertahankan dapat diaktifkan | Mengganti slug, atau menonaktifkan acara dengan undangan aktif yang masih terkait              |
| Sudah ada check-in                                                                   | Koreksi deskripsi/nama/tempat/Maps/urutan                                                                                   | Mengubah start/end atau slug. Penonaktifan memerlukan arsip atas semua undangan aktif terkait. |

Tidak ada endpoint atau tombol delete. Identitas Event UUID tetap. Penyimpanan tidak mereset RSVP, pass, QR, pesan, invitation eligibility atau catatan check-in. Event version berbeda dari EventContent version.

## Kontrak dan transaksi

- `GET /api/admin/event-management` → `{ items: ManagedEventOverviewDto[] }`, urut `displayOrder ASC, id ASC`. Setiap item menambahkan `overview` pada `ManagedEventDto`.
- `POST /api/admin/event-management` → `ManagedEventDto`, HTTP 200.
- `PUT /api/admin/event-management/{eventId}` → `ManagedEventDto`, HTTP 200; replacement penuh dengan `expectedVersion >= 1`.

Semua operasi OWNER-only, no-store, dengan enforcement session/forced-password/role existing. Mutasi memerlukan origin dan CSRF. `GET /api/admin/events` tetap memakai DTO katalog existing supaya picker invitation/import tidak berubah.

Field wajib pada create/replacement: `slug`, `name`, `description`, `startsAt`, `endsAt`, `venueName`, `address`, `googleMapsUrl`, `displayOrder`, `isActive`. Enam field description/waktu/tempat/alamat/Maps menerima null. Slug lowercase alfanumerik dengan pemisah `-`, maksimum 80; nama 200; description/alamat 2000; venue 300; Maps 2048 karakter. Display order integer 0–2147483647. Dates ISO dengan offset eksplisit atau Z; end harus sesudah start. Maps hanya HTTPS tanpa userinfo/custom port pada `google.com/maps`, `www.google.com/maps`, atau `maps.app.goo.gl/<path>`. Field asing, tanggal kalender invalid dan version invalid ditolak 400.

Respons berisi field di atas, `id`, `version`, dan `usage: { invitations, rsvps, checkins }`. Usage adalah jumlah referensi, bukan jumlah orang; preview UI bersifat snapshot. Backend selalu menghitung ulang setelah memperoleh lock saat simpan.

| Respons                      | Arti                                        |
| ---------------------------- | ------------------------------------------- |
| 409 `EVENT_VERSION_CONFLICT` | Versi sudah berubah, perlu reload eksplisit |
| 409 `EVENT_IN_USE`           | Slug/status dilindungi referensi            |
| 409 `EVENT_SCHEDULE_LOCKED`  | Check-in sudah ada                          |
| 409 `EVENT_UNIQUE_CONFLICT`  | Slug atau urutan duplikat                   |
| 400 `VALIDATION_ERROR`       | Input invalid                               |
| 404 `NOT_FOUND`              | UUID valid tetapi acara tidak ada           |

Migration `20261016090000_event_management` menambah `events.version INTEGER NOT NULL DEFAULT 1`. Update mendapat Event `FOR UPDATE`, memeriksa version/usage, lalu increment version dalam transaksi yang sama. Creation/eligibility/import dan confirmation check-in mengambil Event `FOR SHARE` sebelum membaca fakta event yang mutable. Event locks diurut UUID; writer existing memegang invitation lock lebih dahulu jika diperlukan. Management/content tidak mengambil invitation lock. Import mengunci semua event terpilih sebelum membangun graph. RSVP tidak membutuhkan lock baru: relasi undangan aktif atau pilihan RSVP aktif terkait mencegah penonaktifan. Referensi historis tetap melindungi slug.

Tanggal besar undangan menggunakan tanggal acara eligible paling awal dalam WIB. Masing-masing kartu juga menampilkan tanggalnya, sehingga acara beda hari tidak tersamarkan. Countdown tetap memilih acara valid berikutnya dan menghilang ketika semuanya selesai/tanpa tanggal. Kalender menggunakan start/end backend. Tidak ada fallback tanggal pernikahan statis.

## Verifikasi dan batas

Jalankan berurutan setelah `pnpm local:down`: `pnpm local:build`, lalu `pnpm local:verify:events`. Runner menerapkan migrasi pending pada database daily miliknya, membuat database QA random, menjalankan suite PostgreSQL dan empat kasus browser, memeriksa data daily tetap sama selama rehearsal, lalu menghapus hanya QA miliknya. Private diagnostics berada di `.local-daily`; jangan membagikan file mentahnya.

Kasus utama: auth/CSRF, CRUD yang diizinkan, nullable fields, invalid payload atomik, uniqueness, dua editor bersamaan, referensi archived, schedule setelah check-in, PostgreSQL lock wait yang diamati melalui `pg_blocking_pids`, create invitation melawan deactivate, management melawan commit link, confirmation staff melawan event lock; browser create/edit/WIB/date/countdown/calendar, stale draft, respons simpan hilang tanpa replay, staff denial dan mobile overflow.

Detail hasil aktual dicatat di `EVENT-MANAGEMENT-VERIFICATION.md`. Pengujian Android fisik, target produksi/HTTPS, materi final dan OWNER daily nyata tetap belum diselesaikan oleh slice ini.

## Event overview and connected workspaces

Use `/events?eventId=<uuid>` to open a saved session directly. The catalog includes active and inactive sessions and allows creating a new session explicitly. An invalid or unknown selection leaves the editor unselected. Schedule summaries show full start and end dates in Asia/Jakarta, including across midnight.

Configuration readiness describes saved values. An end time, Google Maps link, parking guide and rundown are optional. Missing values prompt configuration without changing activation rules. See [Event Materials](EVENT-CONTENT-ADMIN.md) for the publication lifecycle. Changes to a saved schedule may warrant a rundown review. Event saves leave the rundown and all material versions intact.

The invitation shortcut applies `status=ACTIVE&eligibility=includes&eventId=<uuid>`. Its existing Invitations result includes active linked walk-ins and is broader than the planned invitation count. The RSVP shortcut uses the existing `eventId` reference filter. That filter includes any saved selection for the session, including non-attending selections, and has a broader scope than the attending RSVP totals.

The overview counts active eligible households, active households with an accepted attending RSVP selection, and the sum of those selections’ expected attendee counts. Check-in records shown in the editor count records, including historical references. Session totals overlap when one household has multiple sessions. They describe saved RSVP attendance, independent of walk-ins, reception adjustments, catering and actual arrivals.

Unsaved input requires explicit discard confirmation when switching or leaving. Application navigation, including the current sidebar link, is blocked during save and while recovery is required. Browsers control explicit close, refresh and external navigation and may omit their unload prompt. After an uncertain create, reload saved events and inspect the matching unique slug if present. A matching slug identifies a saved row for review without attesting which request created it.

`admin:signout` signals intent. Credential-bearing views can clear secrets immediately. Events and Event Materials clear drafts and stop accepting delayed results at confirmed logout or authoritative expiry. A rejected or unconfirmed request leaves drafts in memory and never replays an editor operation.

## Pensiunkan acara uji dan kelola riwayat

1. Buka acara lama di **Events**, lalu buka daftar undangan aktif terkait. Tinjau setiap rumah tangga. Pilih **Archive invitation** pada detail hanya untuk undangan yang sudah dipastikan sebagai data uji. Arsip menonaktifkan tautan undangan dan mempertahankan data.
2. Kembali ke editor acara, nonaktifkan **Active event**, lalu pilih **Save event** dan konfirmasi. API memeriksa kembali undangan aktif yang terkait melalui eligibility, RSVP, check-in, atau tindakan reception. Jika masih ada referensi aktif, simpan ditolak.
3. Unduh ulang template Excel dan buka laporan default. Acara nonaktif keluar dari pilihan undangan baru, template, dan ringkasan aktif. Laporan historis tersedia melalui cakupan arsip atau sesi tertentu. Snapshot yang sudah disimpan tetap bisa dibaca dan diekspor.

| Data              | Tindakan OWNER                                                                                                            |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------- |
| Undangan          | Arsip dari detail undangan, dengan konfirmasi sebelum tautan dinonaktifkan.                                               |
| Tamu              | Edit atau hapus nama melalui detail undangan jika aturan dependensi mengizinkan.                                          |
| RSVP              | Gunakan koreksi OWNER dengan alasan dan riwayat perubahan.                                                                |
| Materi acara      | Sembunyikan publikasi atau hapus aset yang sudah tidak dirujuk, melalui dialog konfirmasi yang tersedia.                  |
| Staf              | Nonaktifkan akun atau reset kata sandi dari pengelolaan staf.                                                             |
| Snapshot katering | Ekspor atau bandingkan versi. Buat versi baru untuk pembaruan angka resmi dan pertahankan versi sebelumnya sebagai audit. |
