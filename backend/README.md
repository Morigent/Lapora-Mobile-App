# Lapora / Civic Pulse — Backend (NestJS + PostGIS)

Backend REST & Real-Time API untuk platform pelaporan infrastruktur publik dan mitigasi zona rawan (**SDG 11**), dibangun dengan **NestJS**, **TypeORM**, dan **PostgreSQL (PostGIS)**.

---

## Cara Menjalankan

```bash
cd backend
cp .env.example .env   # sesuaikan PORT dan DATABASE_URL
npm install
npm run seed        # aktifkan ekstensi PostGIS & isi data awal (hazard_zones + reports)
npm run start:dev
```

- **Swagger API Docs:** `http://localhost:3000/api/docs`
- **Build & Verifikasi:**
  ```bash
  npm run build
  npm run lint
  npm test
  npm run test:e2e
  ```

---

## Fondasi yang Sudah Tersedia

- [x] Inisialisasi NestJS, CORS, `ValidationPipe` global, `ThrottlerGuard`, dan Swagger (`src/main.ts`, `src/app.module.ts`)
- [x] 7 Entitas TypeORM + PostGIS (`src/entities/`): `User`, `Report`, `ReportUpvote`, `ReportStatusLog`, `HazardZone`, `GeofenceAlert`, `EmergencyDocument`
- [x] 6 Endpoint Kontrak API awal dengan respons mock (`src/reports/reports.controller.ts`, `src/reports/hazard-zones.controller.ts`):
  - `POST /api/reports`
  - `GET /api/reports`
  - `POST /api/reports/:id/upvote`
  - `GET /api/hazard-zones`
  - `POST /api/geofence-alerts`
  - `GET /api/vault/emergency-documents`

---

## Peta Kerja Backend Bertahap (Pertemuan 9–15)

### Tahap 1 — Kontrak Data & Koneksi Database PostGIS *(Fondasi P9)*
**Branch:** `feat/be-schema-and-db`
- [x] Samakan enum di `src/entities/enums.ts` dengan kontrak Frontend (`../src/types/report.ts`):
  - Kategori: `pothole`, `streetlight`, `sidewalk`, `drainage`, `public_facility`
  - Status: `draft`, `submitted`, `under_review`, `in_progress`, `resolved`, `rejected`
  - Tingkat bahaya: `low`, `medium`, `high`
- [x] Tambahkan kolom `is_public` dan `notify_on_status` pada `src/entities/report.entity.ts`.
- [x] Hubungkan `DATABASE_URL` ke PostgreSQL + ekstensi PostGIS (`ensurePostgisExtension` + konfigurasi SSL cloud/lokal) dan buat seeder awal (`npm run seed` / `DatabaseSeedService` untuk `hazard_zones` & contoh laporan).

### Tahap 2 — Modul Autentikasi & JWT *(Mendukung P10: Secure Storage)*
**Branch:** `feat/be-auth-jwt`
- [x] Buat modul `src/auth/` (`auth.module.ts`, `auth.service.ts`, `auth.controller.ts`, `jwt.guard.ts`, `auth.crypto.ts`).
- [x] Hash password pengguna (`scrypt` via `node:crypto` + `timingSafeEqual`) ke kolom `password_hash` di `src/entities/user.entity.ts`.
- [x] Sediakan endpoint:
  - `POST /api/auth/register` & `POST /api/auth/login` (mengembalikan `{ token, profile }` untuk disimpan di `expo-secure-store` aplikasi mobile)
  - `GET /api/auth/me` & `PATCH /api/auth/preferences` (`isPublic`, `notifyOnStatus`)

### Tahap 3 — Service Laporan, Upload Foto Bukti & Query Spasial *(Mendukung P9 LBS & P10 Offline Sync)*
**Branch:** `feat/be-reports-service`
- [x] Ganti data mock di controller dengan `ReportsService` dan `HazardZonesService` berbasis TypeORM.
- [x] **Idempotency (`POST /api/reports`):** Cek `client_uuid` agar retry dari draf offline tidak membuat laporan ganda.
- [x] **Penyimpanan Media:** Unggah berkas `watermarked_image` ke **Supabase Storage** (`report-media`, otomatis aktif saat `SUPABASE_URL` & `SUPABASE_SERVICE_ROLE_KEY` diisi, dengan fallback folder lokal `/uploads`), validasi MIME `image/*`, batas 8 MB, dan catat hash SHA-256.
- [x] **Query Spasial Radius (`GET /api/reports` & `GET /api/hazard-zones`):** Gunakan PostGIS `ST_DWithin` dengan aturan privasi (`is_public = true OR reporter_id = currentUserId`).
- [x] Tambahkan endpoint detail & riwayat status:
  - `GET /api/reports/:id` (detail + `status_logs`)
  - `PATCH /api/reports/:id/status` (ubah status & catat ke `report_status_logs`)

### Tahap 4 — Filter Pencarian & Real-Time Event *(Mendukung P11: RxJS & Real-Time)*
**Branch:** `feat/be-realtime-gateway`
- [x] Lengkapi filter query `GET /api/reports` (`search` via `ILIKE`, `category`/`categories`, `status`/`statuses`, `severity`, `windowDays`) untuk melayani pipeline RxJS debounce dari mobile.
- [x] Tambahkan Server-Sent Events stream (`GET /api/reports/stream` berbasis RxJS `Subject` dengan isolasi privasi) yang memancarkan event `report.created` dan `report.status_updated` secara *real-time*.

### Tahap 5 — Audit Keamanan, Error Handling & Automated Testing *(Mendukung P13 & P14)*
**Branch:** `test/be-unit-and-e2e`
- [x] Validasi batas koordinat (`-90..90`, `-180..180`), radius (`50..100000 m`), deskripsi (`20..1000` karakter), ukuran maksimum foto (`8 MB`), rate limiting, dan isolasi laporan privat.
- [x] Unit test untuk `AuthService`, `ReportsService`, `ReportsEventsService`, dan `seedDatabase` (idempotency & filter privasi).
- [x] HTTP e2e test di `test/app.e2e-spec.ts` (`register → login → /me → validasi koordinat → create private report → isolasi privasi → update status`).

### Tahap 6 — Deployment Publik & Integrasi Final ke Mobile APK *(Mendukung P14 EAS Build & P15 Demo)*
**Branch:** `chore/be-deployment`
- [x] Deploy server NestJS + PostgreSQL/PostGIS ke URL HTTPS publik (`https://lapora-api.kopianom.my.id`, Docker di VPS via Cloudflare Tunnel) lengkap dengan `GET /api/health`.
- [x] Hubungkan variabel `EXPO_PUBLIC_API_URL` di `.env` dan `eas.json` aplikasi mobile ke endpoint server NestJS (`https://lapora-api.kopianom.my.id`).
- [ ] Dokumentasikan aspek keamanan, privasi pelapor (`is_public`), dan integritas bukti foto pada Laporan Audit Etika AIK.
