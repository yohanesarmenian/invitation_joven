# Glosarium & Pedoman Teks Admin (admin-web)

Status: DISETUJUI OWNER 2026-12-09 (keputusan A = Ucapan, B = Dashboard (OWNER 2026-12-09, reverses Ringkasan)). Aturan huruf §1 diubah OWNER 2026-12-13: judul halaman, menu, breadcrumb, dan judul dokumen memakai Title Case. Audit bahasa OWNER 2026-12-16 menambah istilah template pesan, contoh Excel, pesan umum, dan file, serta pola kondisi di §3. Berlaku untuk admin-web saja; invitation-web (halaman tamu) dan template WhatsApp untuk tamu tidak ikut diubah.

Sumber: inventaris 1.176 teks unik (dibuat Mind di luar repo, 23 inkonsistensi). Worker menerapkan aturan di bawah ke **semua** teks admin. Tabel "Lama → Baru" di bagian 5 wajib diikuti persis. Teks lain ditulis ulang mengikuti bagian 1–4.

## 1. Suara & nada

- **Sapaan.** Pakai "Anda" (huruf A besar). Kalimat perintah langsung, tanpa "Silakan" atau "Mohon". Pengecualian: saat menunggu, tulis "Tunggu sebentar…".
- **Huruf.** (OWNER 2026-12-13) Judul halaman (h1), tujuan navigasi (item sidebar, menu NavUser seperti "Ubah Kata Sandi"), item breadcrumb, dan judul dokumen (`metadata.title`) memakai *Title Case*: setiap kata kapital, kecuali kata tugas (dan, di, ke, dari, untuk, yang, atau, dengan, pada) yang bukan kata pertama; singkatan tetap (RSVP, WIB). Contoh: "Buat Undangan", "Materi Acara", "Ubah Kata Sandi". Semua teks lain, termasuk heading bagian (h2/CardTitle), deskripsi, teks bantuan, tombol, dan label aksi, memakai *sentence case*: hanya huruf pertama yang kapital, misalnya tombol "Buat undangan". H1 dinamis (nama undangan) ditulis apa adanya. Nama halaman yang disebut di tengah kalimat ditulis sama persis dengan menu, misalnya "di halaman Acara". Diuji oleh `tests/route-metadata.test.ts`.
- **Pendek.** Satu pesan berisi paling banyak dua kalimat: apa yang terjadi, lalu satu langkah berikutnya. Jangan menumpuk "Muat ulang… Coba lagi… Hubungi…".
- **Tanpa jargon teknis.** Jangan tampilkan nama enum (OWNER, CHECKIN_STAFF), kode HTTP, "token", atau "CSRF". Satuan memakai MB, bukan MiB atau bita.
- **Bahasa Indonesia penuh.** Bahasa Inggris hanya untuk istilah di daftar §2: RSVP, WhatsApp, Excel, CSV, MP3, Dashboard, file, template, filter, dan nama produk.

## 2. Kamus istilah

| Konsep | Pakai | Jangan pakai |
|---|---|---|
| Satu rekaman undangan (satu rumah tangga atau keluarga, bisa berisi beberapa orang) | **undangan** | keluarga, penerima undangan, rumah tangga |
| Orang di dalam undangan | **tamu** | anggota, invitee |
| Nama yang tampil di undangan | **Nama undangan** | Nama tampilan, Nama di undangan, Nama keluarga, Nama undangan / keluarga |
| Panggilan di salam pembuka | **Sapaan** | Nama sapaan |
| Slot pernikahan (pemberkatan, resepsi, dst.) | **acara** | sesi, sesi pernikahan, sesi acara |
| Seluruh hari pernikahan | **pernikahan** | acara pernikahan |
| Status login | jangan disebut; tulis akibatnya, misalnya "Anda perlu masuk lagi" | sesi, sesi admin, sesi OWNER |
| Jawaban tamu soal kehadiran | **RSVP** (kata benda); kata kerjanya **menjawab RSVP** | tanggapan, jawaban, konfirmasi kehadiran |
| Status RSVP | **Hadir · Tidak hadir · Belum menjawab** | Menerima, Menolak, Pending |
| Orang tambahan yang dibawa tamu | **pendamping** | plus-one, Plus-one quantity |
| Pemilik akun utama | **pemilik** | admin, OWNER, Akun pemilik (lihat §5) |
| Akun pembantu | **staf**; nama perannya **Pengelola tamu** dan **Penerima tamu** | petugas, peran lama |
| Status akun atau acara yang dimatikan | **Nonaktif** (label); tombolnya **Nonaktifkan** / **Aktifkan** | Tidak aktif, (nonaktif), Dinonaktifkan |
| Undangan yang disimpan, tidak dipakai | **Diarsipkan**; tombolnya **Arsipkan** / **Pulihkan** | — |
| Ucapan yang tidak boleh tampil di galeri | label **Tersembunyi** / **Tampil** (status moderasi saja, bukan janji tayang di galeri); tombolnya **Sembunyikan** / **Tampilkan** | Disembunyikan / Tidak disembunyikan (sebagai label), Hapus tanda sembunyi, Ditampilkan |
| Menghapus permanen | **Hapus** | — |
| Mengosongkan isi kolom | **Kosongkan** | Hapus (untuk isi kolom) |
| Tautan ke halaman tamu | **tautan undangan** | tautan publik, tautan undangan publik, tautan terbaru |
| Ucapan atau doa dari tamu | **ucapan** | pesan (untuk ucapan tamu) |
| Teks yang dikirim ke tamu lewat WhatsApp | **pesan WhatsApp** | pesan pribadi, pesan undangan pribadi |
| Isi pesan WhatsApp bernama yang disimpan pemilik | **template pesan** (menu dan judul: **Template Pesan**); pilihan per pihak saat impor: **template default** | templat, templat bernama, templat bawaan |
| Pesan yang dipakai undangan tanpa template | **pesan umum** | Templat umum, template umum |
| File untuk mengisi daftar tamu | **contoh Excel** (atau contoh CSV) | templat Excel, templat Daftar tamu, template (untuk file impor) |
| Nama kolom dan sheet di file impor | tulis persis: kolom **Templat Pesan**, sheet **Pilihan templat** (dibaca oleh API) | Template Pesan (untuk nama kolom) |
| Batas waktu jawaban | **batas waktu RSVP**; nilai bawaannya **batas waktu umum** | batas waktu awal, daring, batas akhir perubahan, bawaan pernikahan |
| Pihak keluarga | label **Pihak** dengan pilihan **Mempelai Pria · Mempelai Wanita · Bersama · Belum ditentukan** | Pihak tamu, Pria/Wanita saja |
| Dokumen yang diunggah atau diunduh | **file** (file Excel, CSV, MP3) | berkas |
| Halaman utama admin | **Dashboard** | Dasbor, Ringkasan |
| Jumlah orang di semua undangan | **Tamu diundang** | Tamu terdaftar, Jumlah tamu |
| Jumlah orang yang menjawab RSVP "Hadir" | **Akan hadir** | Perkiraan kehadiran, Tamu yang mengonfirmasi hadir |
| Jumlah orang yang tercatat datang di lokasi | **Sudah datang** | Tamu tercatat hadir, Jumlah tamu hadir |
| Pencatatan kedatangan di lokasi | **check-in** | pencatatan kehadiran (digital), catatan kehadiran |

## 3. Pola komponen

| Komponen | Pola | Contoh |
|---|---|---|
| Tombol utama | Kata kerja + objek. Satu tombol utama per layar. | Buat undangan · Simpan acara · Impor tamu |
| Tombol simpan pada form ubah | Simpan perubahan | — |
| Tombol batal | Batal | — |
| Breadcrumb | Grup / halaman / daun. Daun: Impor, Buat, Detail, Ubah. Breadcrumb menggantikan tautan "Kembali ke …" di kepala halaman. | Tamu / Undangan / Impor |
| Tombol saat proses | Kata kerja + "…" | Menyimpan… · Mengimpor… · Sedang keluar… |
| Toast sukses | Objek + kata kerja pasif + titik. Tanpa tanda seru. | Acara disimpan. · Undangan diarsipkan. · Ucapan disembunyikan. |
| Error yang bisa dicoba lagi (Alert) | "Belum dapat {aksi}." + satu langkah pemulihan | Belum dapat menyimpan acara. Coba lagi. |
| Error yang permanen atau soal izin | "Tidak dapat {aksi} karena {alasan}." | Tidak dapat menghapus acara karena masih dipakai 3 undangan. |
| Hasil yang belum pasti | "{Objek} mungkin sudah tersimpan." + cara memeriksa sebelum mencoba lagi. Jangan mendorong admin mengulang tindakan yang mungkin sudah berhasil. | Pengaturan mungkin sudah tersimpan. Muat ulang pengaturan untuk memeriksanya sebelum mencoba lagi. |
| Konflik dengan perubahan lain | "Data ini sudah berubah." + langkahnya; sebut apakah isian masih ada | Data ini sudah berubah. Muat ulang untuk melihat versi terbaru, lalu ulangi perubahan Anda. |
| Error di kolom | Tulis apa yang benar, bukan apa yang salah | Isi nama undangan. · Pilih setidaknya satu acara. |
| Empty state | Judul: "Belum ada {objek}". Deskripsi: satu kalimat manfaat. Tombol: aksi utama. | Belum ada undangan · Buat undangan pertama atau impor dari Excel. · [Buat undangan] |
| Hasil filter kosong | "Tidak ada {objek} yang cocok" + [Hapus filter] | Tidak ada undangan yang cocok |
| Opsi gagal dimuat | Bedakan dari daftar kosong. Sebut daftar yang gagal + [Coba lagi]. | Daftar template gagal dimuat. · [Coba lagi] |
| Koneksi terputus | Hanya bila kondisi offline diketahui. Jika sumbernya belum pasti, sebut data yang gagal dimuat. | Koneksi terputus. Coba lagi saat kembali online. |
| Dialog konfirmasi hapus | Judul: "Hapus {objek}?". Isi: akibatnya dalam satu kalimat. Tombol: "Hapus {objek}" (destructive) dan "Batal". | Hapus acara? · Acara ini akan dihapus permanen. |
| Hapus permanen massal | Judul menyebut jumlah sebenarnya dan "permanen"; isi: tidak bisa dikembalikan. Arsipkan berbeda: bisa dipulihkan. | Hapus 3 ucapan permanen? · Ketiga ucapan ini tidak bisa dikembalikan. |
| Kirim lewat WhatsApp | **Buka WhatsApp** hanya membuka pesan. Status **Ditandai terkirim** dicatat setelah admin mengonfirmasi dengan **Tandai terkirim**. Di antrean, bila undangan berikutnya punya nomor, **Tandai terkirim & buka berikutnya** menyimpan tanda itu lalu langsung membuka WhatsApp untuk undangan berikutnya. **Tunda di sesi ini** hanya menunda di browser; **Tandai dilewati** menyimpan status. | Buka WhatsApp · Tandai terkirim & lanjut · Tandai terkirim & buka berikutnya |
| Menu aksi baris | aria-label "Aksi untuk {nama}". Item berupa kata kerja: Lihat, Ubah, Salin tautan, Arsipkan, Hapus | — |
| Pagination | Sebelumnya · Berikutnya. aria-label: "Halaman sebelumnya" / "Halaman berikutnya" | — |
| Urutan | Label "Urutkan". Opsi "Terbaru" / "Terlama" (atau "Nama A–Z") | — |
| Loading halaman | "Memuat {objek}…" | Memuat undangan… |
| Toolbar filter daftar | Filter langsung diterapkan saat dipilih (pencarian setelah jeda mengetik); tanpa tombol "Terapkan". Tombol kembali ke bawaan: **Hapus filter** (bukan Reset / Atur ulang). Filter tambahan di tombol **Filter** (aria-label "Filter lainnya"). | Hapus filter · Filter lainnya, 2 aktif |
| Waktu | Zona WIB, ditulis "WIB", bukan "Asia/Jakarta (UTC+07:00)" | 12 Des 2026, 18.00 WIB |

## 4. Terjemahan bawaan komponen ui

| Bawaan (Inggris) | Baru |
|---|---|
| Toggle Sidebar | Buka/tutup menu |
| Go to previous page | Halaman sebelumnya |
| Go to next page | Halaman berikutnya |
| More pages | Halaman lainnya |
| More | Lainnya |
| Loading | Memuat |
| Close | Tutup |
| Menu | Menu |

## 5. Lama → Baru (wajib persis)

| Lokasi | Lama | Baru |
|---|---|---|
| Nav / h1 / metadata | Dasbor / Ringkasan | Dashboard |
| Nav grup | Tamu | Tamu |
| Nav grup | Perencanaan | (dihapus; Laporan masuk grup Tamu) |
| Nav | Pesan | Ucapan |
| Nav / h1 | Musik Undangan | Nav "Musik", h1 dan metadata "Musik Undangan" |
| Nav | Staf | Staf (h1 "Akun staf" → "Staf") |
| Nav / h1 / metadata | Laporan dan batas RSVP (tab RSVP Laporan) | Aturan RSVP (grup Pengaturan, `/settings/rsvp`); h1 Laporan tetap "Laporan" |
| Nav footer | Akun pemilik | (diganti NavUser: email + menu "Ubah Kata Sandi", "Keluar") |
| Eyebrow halaman | Pengelolaan tamu | (dihapus; diganti breadcrumb) |
| h1 impor | Impor daftar tamu (metadata "Impor undangan") | Impor Undangan (h1 dan metadata) |
| Kalimat | Memuat Dashboard… | Memuat ringkasan… |
| Tautan | Kembali ke Ringkasan | Kembali ke Dashboard |
| Heading | Akses Dashboard tidak tersedia / Akses admin tidak tersedia | Akses tidak tersedia |
| Pesan logout | Sesi Anda sudah diperbarui. Pilih Keluar sekali lagi untuk melanjutkan. | Pilih Keluar sekali lagi untuk keluar. |
| Pesan login berakhir | Sesi admin telah berakhir | Anda perlu masuk lagi. |
| Simpan ulang | Sesi diperbarui. Simpan versi resmi sekali lagi. | Halaman diperbarui. Simpan sekali lagi. |
| Izin | Sesi OWNER perlu diperbarui | Masuk lagi sebagai pemilik untuk melanjutkan. |
| Label form | Nama tampilan (wajib) / Nama undangan / keluarga (opsional) / Nama di undangan / Nama keluarga (opsional) | Nama undangan |
| Label form | Nama sapaan | Sapaan |
| Label RSVP | Plus-one quantity | Jumlah pendamping |
| Import | Pratinjau keluarga | Pratinjau undangan |
| Import | Keluarga terpilih | Undangan terpilih |
| Filter undangan | Semua RSVP | Semua RSVP |
| Tab RSVP | Semua tanggapan | Semua RSVP |
| Toast | Tanggapan tersimpan | RSVP disimpan. |
| Filter laporan | Semua sesi | Semua acara |
| Kolom laporan | Sesi | Acara |
| Kolom | Acara yang dihadiri | Acara |
| Form | Pilih maksimal 2 sesi pernikahan | Pilih maksimal 2 acara. |
| Form legend | Sesi pernikahan | Acara |
| Riwayat RSVP | Jawaban pertama / Pengiriman RSVP pertama | RSVP pertama |
| Riwayat RSVP | Perubahan oleh tamu / Tamu memperbarui RSVP | Diubah oleh tamu |
| Riwayat RSVP | Perubahan oleh pemilik / Dikirim oleh admin | Diubah oleh pemilik |
| Riwayat RSVP | RSVP di lokasi | RSVP di lokasi |
| Detail aksi | Tautan publik | Tautan undangan |
| Bagikan | Pesan pribadi / Pesan undangan pribadi | Pesan WhatsApp |
| Status | Tidak aktif / (tidak aktif) / (nonaktif) / Dinonaktifkan | Nonaktif |
| Kolom | Hapus batas waktu RSVP / Hapus waktu mulai | Kosongkan batas waktu RSVP / Kosongkan waktu mulai |
| Bantuan form | Asia/Jakarta (UTC+07:00). Clear the explicit deadline to use the wedding default in Reports. | Waktu dalam WIB. Kosongkan untuk mengikuti batas waktu umum. |
| Form | Bawaan pernikahan (lihat Laporan) | Ikuti batas waktu umum; pemilik melihat tautan "Ubah batas umum" ke Aturan RSVP |
| Musik | Periksa pilihan track… / Piano & strings bawaan | Periksa pilihan lagu… / Piano & gesek bawaan |
| Sel laporan | Manual | Dicatat pemilik |
| Unggah | 5 MiB / bita | 5 MB |
| Unggah musik | berkas MP3 | file MP3 |
| Laporan | Berkas Excel/CSV | File Excel/CSV |
| Urutan pesan | Urutan · Terbaru dahulu / Terlama dahulu | Urutkan · Terbaru / Terlama |
| Urutan list | Baru dibuat / Lama dibuat | Terbaru / Terlama |
| Pagination laporan/staf | Halaman sebelumnya / Halaman berikutnya (teks tombol) | Sebelumnya / Berikutnya |
| Ringkasan | Tamu terdaftar / Jumlah tamu | Tamu diundang |
| Ringkasan | Perkiraan kehadiran / Tamu yang mengonfirmasi hadir | Akan hadir |
| Ringkasan | Tamu tercatat hadir / Jumlah tamu hadir | Sudah datang |
| Filter | Pihak tamu | Pihak |
| Staf | Petugas penerima tamu (peran lama) / Akun petugas | Penerima tamu / Akun staf |
| Halaman | Meja penerima tamu | Penerima Tamu (metadata); nama peran tetap "Penerima tamu" |
| Aksi ucapan | Sembunyikan ucapan / Hapus tanda sembunyi (tombol baris) | Sembunyikan / Tampilkan (menu baris; judul dialog "Sembunyikan ucapan" / "Tampilkan ucapan") |
| Badge ucapan | Tidak disembunyikan / Disembunyikan | Tampil / Tersembunyi |
| Kolom ucapan | Penerima undangan | Undangan |
| Filter ucapan | Hanya yang disembunyikan / Tidak disembunyikan | Tersembunyi / Tampil |
| Toast ucapan | (catatan di bawah tabel) | Ucapan disembunyikan. · Ucapan tidak lagi disembunyikan. |
| Template Pesan | Templat bernama · Templat bawaan per pihak · Templat umum | Daftar template · Template default untuk impor · Pesan umum |
| Semua teks | Templat / templat (kecuali kolom impor "Templat Pesan") | Template / template |
| Impor | Templat Excel / templat CSV | Contoh Excel / contoh CSV |
| Akses | Akses Belum Aktif | Belum Punya Akses |
| Antrean WhatsApp | Nanti saja · Lewati | Tunda di sesi ini · Tandai dilewati |
| Riwayat aktivitas | Pelaku · Target | Dilakukan oleh · Item terkait |

Tetap sama: Masuk, Email, Kata sandi, Keluar, Buat undangan, Simpan perubahan, Simpan acara, Ubah RSVP, Buka undangan, Ubah undangan, Catatan internal, Batas waktu RSVP, Acara, Undangan, RSVP, Laporan, Pengaturan, Materi acara, Ubah kata sandi, Navigasi utama, Langsung ke konten, Hadir, Tidak hadir, Belum menjawab, dan Impor selesai. Sebagai judul halaman, menu, atau breadcrumb, istilah ini ditulis Title Case (§1), misalnya "Materi Acara", "Ubah Kata Sandi", "Buat Undangan"; sebagai tombol tetap sentence case.

## 6. Dilarang (diuji oleh copy guard)

Teks berikut tidak boleh muncul di teks yang dilihat pengguna admin-web (JSX text, `aria-label`, `title`, `placeholder`, `metadata`, dan string toast/alert):

`Dasbor`, `Pengelolaan tamu`, `sesi` / `Sesi` (semua makna), `tanggapan`, `Plus-one`, `OWNER`, `petugas`, `MiB`, `bita`, `Tautan publik`, `Pesan pribadi`, `Tidak aktif`, `(nonaktif)`, `Dinonaktifkan`, `Toggle Sidebar`, `Go to `, `More pages`, `Silakan`, `Mohon`, `gagal`, `Nama tampilan`, `Nama keluarga`, `Asia/Jakarta`, `berkas`, `Berkas`, `Templat umum`, `templat bawaan`.

Pengecualian: kode yang tidak tampil (enum, nama variabel, URL, test id). Audit OWNER 2026-12-16 mengizinkan dua teks persis: "Daftar template gagal dimuat." dan "Tunda di sesi ini".
