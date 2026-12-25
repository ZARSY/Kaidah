# Kaidah — Asisten Ilmu Islam Berbasis Dalil

Asisten tanya-jawab ilmu Islam pribadi berbasis Al-Qur'an, Hadits Shahih/Hasan, serta rujukan ilmiah dari **Rumaysho** dan **Almanhaj** dengan ringkasan terstruktur dan tautan sumber yang dapat diklik langsung.

**Versi rilis saat ini:** `v2.3.0` (`versionCode 8`)

## Fitur Utama
- **Rujukan Multi-Sumber Terfilter** — Mengutamakan Al-Qur'an, hadits shahih/hasan, serta artikel Rumaysho dan Almanhaj dengan sitasi sumber yang dapat dibuka langsung.
- **Generasi Latar Belakang & Resume** — Proses jawaban tetap berjalan di server saat koneksi terputus, dilengkapi resume otomatis, heartbeat koneksi, dan tombol berhenti.
- **Tampilan Bersih & Nyaman Dibaca** — Tanpa dekorasi berlebihan, tipografi tenang, auto-scroll pintar dengan tombol kembali ke bawah, dan salin pesan format WhatsApp.
- **Aplikasi Android Native (Flutter)** — Mendukung login berbasis database, pengaturan alamat server dinamis dari aplikasi, mode gelap/terang, serta auto-update in-app dengan indikator `Sudah versi terbaru`.

## Arsitektur
- **Server (`server.js`, `services/`)**: Node.js + Express + SQLite.
- **Web (`public/`)**: Antarmuka web desktop & mobile + QR unduhan APK.
- **Mobile App (`flutter-app/`)**: Flutter Native Android (`id.vizul.kaidah`).

## Rilis ke GitHub Releases
Database (`data/`), konfigurasi API (`llm_gateways.json`), kunci rilis (`keystore/`, `*.jks`), dan file APK tidak disimpan di commit Git. Untuk menerbitkan versi baru:

```bash
/data2/docker/scripts/release-kaidah-github.sh
```
