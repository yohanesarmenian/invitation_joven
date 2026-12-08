# e2e-real: tes browser terhadap API dan Postgres sungguhan

`e2e/` memakai mock API (`e2e/mock-auth-api.ts`) dan jalan dengan `pnpm --filter admin-web test:e2e`.
`e2e-real/` menjalankan API Nest yang sudah di-build (`apps/api/dist/main.js`), admin-web, dan invitation-web terhadap database sungguhan, jadi tidak ikut `test:e2e`.

## Config mana menjalankan apa

| Config                             | Spec                                                           | Jalan di                                                            |
| ---------------------------------- | -------------------------------------------------------------- | ------------------------------------------------------------------- |
| `playwright.journey.config.ts`     | 11 spec dalam `testMatch` (check-in, RSVP, acara, undangan, …) | CI (`ci.yml`, job `validate`) dan `node ops/local-journey.mjs test` |
| `playwright.real-import.config.ts` | `import-real.e2e.ts`                                           | CI                                                                  |
| `playwright.recovery.config.ts`    | `invitation-recovery.e2e.ts`                                   | manual                                                              |
| `playwright.real.config.ts`        | `checkin.e2e.ts`, `event-content.e2e.ts`                       | manual                                                              |
| `playwright.daily*.config.ts`      | turunan journey, memakai server yang sudah jalan               | `pnpm local:verify*` (`ops/daily/`)                                 |

Spec baru di folder ini **tidak jalan** sampai ditambahkan ke `testMatch` salah satu config.

## Menjalankan secara lokal

Butuh Postgres loopback dengan database `invitation_qa_*` yang sudah dimigrasi. `ops/local-journey.mjs` menolak nama lain dan host non-loopback, jadi database dev dan produksi tidak bisa tersentuh.

```sh
pnpm --filter api build
INVITATION_QA_DATABASE_NAME=invitation_qa_<nama> node ops/local-journey.mjs test [filter spec]
```

Origin dipaksa lokal oleh `origins.ts` (default journey: admin 3101, API 4100, tamu 3100), jadi tidak bentrok dengan `test:e2e` (3001/4011).

## Jebakan

- Spec ini ikut memeriksa class, role, dan teks UI. Sebelum mengganti nama class, atribut, atau role, jalankan `grep -rn <nama> e2e e2e-real tests`. Kalau tidak ada Docker/Postgres lokal, perubahan di sini baru terverifikasi di CI.
- Tiap spec membuat dan membersihkan datanya sendiri lewat `createWorkflowFixture()` (`apps/api/scripts/admin-workflow-fixture.ts`), jadi urutan baris bisa berbeda dari mock. Pilih data berdasarkan nama, bukan "baris pertama".
- `workers: 1`: spec berbagi satu database dan tidak boleh jalan paralel.
