'use strict';

const fs = require('fs');
const path = require('path');
const Database = require('better-sqlite3');

const DATA_DIR = path.join(__dirname, '../data');
const DB_PATH = path.join(DATA_DIR, 'kaidah.db');

let _db = null;

function getDb() {
    if (_db) return _db;
    if (!fs.existsSync(DATA_DIR)) {
        fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    const db = new Database(DB_PATH);
    db.pragma('journal_mode = WAL');
    db.pragma('foreign_keys = ON');
    db.pragma('synchronous = NORMAL');
    initSchema(db);
    _db = db;
    return _db;
}

function initSchema(db) {
    db.exec(`
        CREATE TABLE IF NOT EXISTS users (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            username TEXT UNIQUE NOT NULL,
            display_name TEXT NOT NULL,
            password_hash TEXT NOT NULL,
            role TEXT NOT NULL CHECK(role IN ('admin', 'standard')),
            is_active INTEGER NOT NULL DEFAULT 1,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL,
            last_login_at TEXT
        );

        CREATE TABLE IF NOT EXISTS auth_sessions (
            token_hash TEXT PRIMARY KEY,
            user_id INTEGER NOT NULL,
            expires_at TEXT NOT NULL,
            created_at TEXT NOT NULL,
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        );
        CREATE INDEX IF NOT EXISTS idx_auth_sessions_user ON auth_sessions(user_id);
        CREATE INDEX IF NOT EXISTS idx_auth_sessions_expires ON auth_sessions(expires_at);

        CREATE TABLE IF NOT EXISTS quran_verses (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            surah_no INTEGER NOT NULL,
            surah_name TEXT NOT NULL,
            surah_latin TEXT NOT NULL,
            ayah_no INTEGER NOT NULL,
            text_arab TEXT NOT NULL,
            text_latin TEXT,
            text_id TEXT NOT NULL,
            UNIQUE(surah_no, ayah_no)
        );
        CREATE INDEX IF NOT EXISTS idx_quran_surah ON quran_verses(surah_no, ayah_no);

        CREATE VIRTUAL TABLE IF NOT EXISTS quran_fts USING fts5(
            surah_latin,
            text_id,
            content='quran_verses',
            content_rowid='id',
            tokenize='unicode61'
        );

        CREATE TRIGGER IF NOT EXISTS quran_verses_ai AFTER INSERT ON quran_verses BEGIN
            INSERT INTO quran_fts(rowid, surah_latin, text_id)
            VALUES (new.id, new.surah_latin, new.text_id);
        END;

        CREATE TRIGGER IF NOT EXISTS quran_verses_ad AFTER DELETE ON quran_verses BEGIN
            INSERT INTO quran_fts(quran_fts, rowid, surah_latin, text_id)
            VALUES ('delete', old.id, old.surah_latin, old.text_id);
        END;

        CREATE TRIGGER IF NOT EXISTS quran_verses_au AFTER UPDATE ON quran_verses BEGIN
            INSERT INTO quran_fts(quran_fts, rowid, surah_latin, text_id)
            VALUES ('delete', old.id, old.surah_latin, old.text_id);
            INSERT INTO quran_fts(rowid, surah_latin, text_id)
            VALUES (new.id, new.surah_latin, new.text_id);
        END;

        CREATE TABLE IF NOT EXISTS hadith_items (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            book TEXT NOT NULL,
            book_label TEXT NOT NULL,
            hadith_no INTEGER NOT NULL,
            text_arab TEXT,
            text_id TEXT NOT NULL,
            UNIQUE(book, hadith_no)
        );
        CREATE INDEX IF NOT EXISTS idx_hadith_book_no ON hadith_items(book, hadith_no);

        CREATE VIRTUAL TABLE IF NOT EXISTS hadith_fts USING fts5(
            book_label,
            text_id,
            content='hadith_items',
            content_rowid='id',
            tokenize='unicode61'
        );

        CREATE TRIGGER IF NOT EXISTS hadith_items_ai AFTER INSERT ON hadith_items BEGIN
            INSERT INTO hadith_fts(rowid, book_label, text_id)
            VALUES (new.id, new.book_label, new.text_id);
        END;

        CREATE TRIGGER IF NOT EXISTS hadith_items_ad AFTER DELETE ON hadith_items BEGIN
            INSERT INTO hadith_fts(hadith_fts, rowid, book_label, text_id)
            VALUES ('delete', old.id, old.book_label, old.text_id);
        END;

        CREATE TRIGGER IF NOT EXISTS hadith_items_au AFTER UPDATE ON hadith_items BEGIN
            INSERT INTO hadith_fts(hadith_fts, rowid, book_label, text_id)
            VALUES ('delete', old.id, old.book_label, old.text_id);
            INSERT INTO hadith_fts(rowid, book_label, text_id)
            VALUES (new.id, new.book_label, new.text_id);
        END;

        CREATE TABLE IF NOT EXISTS rumaysho_cache (
            cache_key TEXT PRIMARY KEY,
            payload_json TEXT NOT NULL,
            fetched_at INTEGER NOT NULL
        );

        CREATE TABLE IF NOT EXISTS quran_tafsir_cache (
            surah_no INTEGER NOT NULL,
            ayah_no INTEGER NOT NULL,
            tafsir_text TEXT NOT NULL,
            fetched_at INTEGER NOT NULL,
            PRIMARY KEY (surah_no, ayah_no)
        );

        CREATE TABLE IF NOT EXISTS sync_meta (
            key TEXT PRIMARY KEY,
            value TEXT NOT NULL,
            updated_at TEXT NOT NULL
        );
    `);

    // Safe migration: add grade_status & grade_detail to hadith_items for strict Shahih/Hasan filtering
    const cols = db.prepare('PRAGMA table_info(hadith_items)').all().map(c => c.name);
    if (!cols.includes('grade_status')) {
        db.exec("ALTER TABLE hadith_items ADD COLUMN grade_status TEXT NOT NULL DEFAULT 'unknown';");
    }
    if (!cols.includes('grade_detail')) {
        db.exec("ALTER TABLE hadith_items ADD COLUMN grade_detail TEXT NOT NULL DEFAULT '';");
    }
    db.exec('CREATE INDEX IF NOT EXISTS idx_hadith_grade ON hadith_items(grade_status, book);');
    db.exec("UPDATE hadith_items SET grade_status = 'shahih', grade_detail = 'Shahih (Shahihain)' WHERE book IN ('bukhari', 'muslim') AND grade_status = 'unknown';");
}

function getSourceCounts() {
    const db = getDb();
    const quran = db.prepare('SELECT COUNT(*) AS cnt FROM quran_verses').get().cnt;
    const bookRows = db.prepare('SELECT book, COUNT(*) AS cnt FROM hadith_items GROUP BY book').all();
    const byBook = { bukhari: 0, muslim: 0, abudawud: 0, tirmidhi: 0, nasai: 0, ibnmajah: 0 };
    for (const r of bookRows) {
        if (Object.prototype.hasOwnProperty.call(byBook, r.book)) {
            byBook[r.book] = r.cnt;
        }
    }
    const sunan_total = byBook.abudawud + byBook.tirmidhi + byBook.nasai + byBook.ibnmajah;
    const hadith_total = byBook.bukhari + byBook.muslim + sunan_total;
    const hadith_valid = db.prepare("SELECT COUNT(*) AS cnt FROM hadith_items WHERE grade_status IN ('shahih', 'hasan')").get().cnt;
    const hadith_filtered = db.prepare("SELECT COUNT(*) AS cnt FROM hadith_items WHERE grade_status NOT IN ('shahih', 'hasan')").get().cnt;
    const rumayshoCache = db.prepare("SELECT COUNT(*) AS cnt FROM rumaysho_cache WHERE cache_key NOT LIKE 'almanhaj:%'").get().cnt;
    const almanhajCache = db.prepare("SELECT COUNT(*) AS cnt FROM rumaysho_cache WHERE cache_key LIKE 'almanhaj:%'").get().cnt;
    const tafsirCache = db.prepare('SELECT COUNT(*) AS cnt FROM quran_tafsir_cache').get().cnt;
    const lastSyncRow = db.prepare("SELECT value, updated_at FROM sync_meta WHERE key = 'last_sync_at'").get();
    return {
        quran,
        bukhari: byBook.bukhari,
        muslim: byBook.muslim,
        abudawud: byBook.abudawud,
        tirmidhi: byBook.tirmidhi,
        nasai: byBook.nasai,
        ibnmajah: byBook.ibnmajah,
        sunan_total,
        hadith_total,
        hadith_valid,
        hadith_filtered,
        rumaysho_cache: rumayshoCache,
        almanhaj_cache: almanhajCache,
        tafsir_cache: tafsirCache,
        last_sync_at: lastSyncRow ? lastSyncRow.value : null
    };
}

function setSyncMeta(key, value) {
    const db = getDb();
    db.prepare(`
        INSERT INTO sync_meta (key, value, updated_at)
        VALUES (?, ?, ?)
        ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
    `).run(key, String(value), new Date().toISOString());
}

const DEFAULT_APP_SERVER_URL = 'https://akidah.vizul.my.id';
const APP_VERSION = '2.4.0';
const APP_VERSION_CODE = 9;
const APP_RELEASE_NOTES = 'Tab Harian baru: Dzikir Pagi/Petang/Setelah Shalat/Tidur & Doa Harian shahih offline dengan penghitung ketukan, Checklist Ibadah harian minimalis, serta notifikasi pengingat lokal waktu shalat & dzikir.';

function getAppConfig() {
    const db = getDb();
    const serverRow = db.prepare("SELECT value FROM sync_meta WHERE key = 'app_server_url'").get();
    const fallbackRow = db.prepare("SELECT value FROM sync_meta WHERE key = 'app_fallback_url'").get();
    return {
        server_url: (serverRow && serverRow.value) ? serverRow.value : DEFAULT_APP_SERVER_URL,
        fallback_url: (fallbackRow && fallbackRow.value) ? fallbackRow.value : '',
        app_version: APP_VERSION,
        app_version_code: APP_VERSION_CODE,
        release_notes: APP_RELEASE_NOTES,
        apk_url: '/download/kaidah.apk'
    };
}

function setAppConfig({ server_url, fallback_url }) {
    if (server_url !== undefined) {
        setSyncMeta('app_server_url', String(server_url || DEFAULT_APP_SERVER_URL).trim().replace(/\/+$/, ''));
    }
    if (fallback_url !== undefined) {
        setSyncMeta('app_fallback_url', String(fallback_url || '').trim().replace(/\/+$/, ''));
    }
    return getAppConfig();
}

module.exports = {
    DB_PATH,
    getDb,
    getSourceCounts,
    setSyncMeta,
    getAppConfig,
    setAppConfig
};
