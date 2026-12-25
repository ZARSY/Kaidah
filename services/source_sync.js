'use strict';

const { getDb, getSourceCounts, setSyncMeta } = require('./kaidah_db');

const HADITH_BOOKS = [
    {
        book: 'bukhari',
        label: 'HR. Bukhari',
        minExpected: 5000,
        indUrl: 'https://cdn.jsdelivr.net/gh/fawazahmed0/hadith-api@1/editions/ind-bukhari.min.json',
        araUrl: 'https://cdn.jsdelivr.net/gh/fawazahmed0/hadith-api@1/editions/ara-bukhari.min.json'
    },
    {
        book: 'muslim',
        label: 'HR. Muslim',
        minExpected: 4000,
        indUrl: 'https://cdn.jsdelivr.net/gh/fawazahmed0/hadith-api@1/editions/ind-muslim.min.json',
        araUrl: 'https://cdn.jsdelivr.net/gh/fawazahmed0/hadith-api@1/editions/ara-muslim.min.json'
    },
    {
        book: 'abudawud',
        label: 'HR. Abu Dawud',
        minExpected: 3500,
        indUrl: 'https://cdn.jsdelivr.net/gh/fawazahmed0/hadith-api@1/editions/ind-abudawud.min.json',
        araUrl: 'https://cdn.jsdelivr.net/gh/fawazahmed0/hadith-api@1/editions/ara-abudawud.min.json'
    },
    {
        book: 'tirmidhi',
        label: 'HR. Tirmidzi',
        minExpected: 3000,
        indUrl: 'https://cdn.jsdelivr.net/gh/fawazahmed0/hadith-api@1/editions/ind-tirmidhi.min.json',
        araUrl: 'https://cdn.jsdelivr.net/gh/fawazahmed0/hadith-api@1/editions/ara-tirmidhi.min.json'
    },
    {
        book: 'nasai',
        label: "HR. Nasa'i",
        minExpected: 4000,
        indUrl: 'https://cdn.jsdelivr.net/gh/fawazahmed0/hadith-api@1/editions/ind-nasai.min.json',
        araUrl: 'https://cdn.jsdelivr.net/gh/fawazahmed0/hadith-api@1/editions/ara-nasai.min.json'
    },
    {
        book: 'ibnmajah',
        label: 'HR. Ibnu Majah',
        minExpected: 3500,
        indUrl: 'https://cdn.jsdelivr.net/gh/fawazahmed0/hadith-api@1/editions/ind-ibnmajah.min.json',
        araUrl: 'https://cdn.jsdelivr.net/gh/fawazahmed0/hadith-api@1/editions/ara-ibnmajah.min.json'
    }
];

const syncState = {
    running: false,
    phase: 'idle',
    progress: 0,
    message: 'Siap',
    lastError: null,
    startedAt: null,
    finishedAt: null
};

async function fetchJsonWithRetry(url, retries = 3, timeoutMs = 20000) {
    let lastErr;
    for (let attempt = 1; attempt <= retries; attempt++) {
        try {
            const res = await fetch(url, {
                signal: AbortSignal.timeout(timeoutMs),
                headers: {
                    'Accept': 'application/json',
                    'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
                }
            });
            if (!res.ok) {
                throw new Error(`HTTP ${res.status} untuk ${url}`);
            }
            return await res.json();
        } catch (err) {
            lastErr = err;
            if (attempt < retries) {
                await new Promise(r => setTimeout(r, 800 * attempt));
            }
        }
    }
    throw lastErr;
}

async function syncQuran(force = false) {
    const db = getDb();
    const existing = db.prepare('SELECT COUNT(*) AS cnt FROM quran_verses').get().cnt;
    if (!force && existing >= 6236) {
        return { skipped: true, count: existing };
    }

    const insertStmt = db.prepare(`
        INSERT OR REPLACE INTO quran_verses (surah_no, surah_name, surah_latin, ayah_no, text_arab, text_latin, text_id)
        VALUES (?, ?, ?, ?, ?, ?, ?)
    `);
    const insertMany = db.transaction((rows) => {
        for (const r of rows) {
            insertStmt.run(r.surah_no, r.surah_name, r.surah_latin, r.ayah_no, r.text_arab, r.text_latin, r.text_id);
        }
    });

    const totalSurah = 114;
    const batchSize = 6;
    let totalInserted = 0;

    for (let start = 1; start <= totalSurah; start += batchSize) {
        const batchNums = [];
        for (let n = start; n < start + batchSize && n <= totalSurah; n++) {
            batchNums.push(n);
        }
        syncState.phase = 'quran';
        syncState.message = `Mengunduh Al-Qur'an (Surat ${start}-${Math.min(start + batchSize - 1, totalSurah)} dari 114)...`;
        syncState.progress = Math.round(((start - 1) / totalSurah) * 30);

        const results = await Promise.all(
            batchNums.map(num => fetchJsonWithRetry(`https://equran.id/api/v2/surat/${num}`, 3, 15000))
        );

        const rows = [];
        for (const json of results) {
            const d = json && json.data;
            if (!d || !Array.isArray(d.ayat)) continue;
            for (const ay of d.ayat) {
                rows.push({
                    surah_no: Number(d.nomor),
                    surah_name: String(d.nama || ''),
                    surah_latin: String(d.namaLatin || ''),
                    ayah_no: Number(ay.nomorAyat),
                    text_arab: String(ay.teksArab || ''),
                    text_latin: String(ay.teksLatin || ''),
                    text_id: String(ay.teksIndonesia || '')
                });
            }
        }
        if (rows.length > 0) {
            insertMany(rows);
            totalInserted += rows.length;
        }
    }

    return { skipped: false, count: totalInserted };
}

function classifyHadithGrade(book, grades) {
    if (book === 'bukhari' || book === 'muslim') {
        return { status: 'shahih', detail: 'Shahih (Shahihain)' };
    }
    const list = Array.isArray(grades) ? grades : [];
    if (list.length === 0) {
        return { status: 'unknown', detail: 'Belum ada takhrij' };
    }

    // Priority order per Ahlus Sunnah / Salaf hadith scholars
    const priorityMatchers = [/albani/i, /arnaut/i, /shakir/i, /zubair/i];
    let picked = null;
    for (const re of priorityMatchers) {
        picked = list.find(g => g && g.name && g.grade && re.test(String(g.name)));
        if (picked) break;
    }
    if (!picked) {
        picked = list.find(g => g && g.grade) || null;
    }
    if (!picked) {
        return { status: 'unknown', detail: 'Belum ada takhrij' };
    }

    const rawGrade = String(picked.grade || '').trim();
    const scholar = String(picked.name || 'Ulama Hadits').trim();
    const low = rawGrade.toLowerCase();

    let status = 'unknown';
    if (/maudu|mawdu|fabricat|palsu/.test(low)) {
        status = 'maudhu';
    } else if (/daif|dhaif|da'if|weak|munkar|matruk|shadh|batil|baatil/.test(low)) {
        status = 'dhaif';
    } else if (/sahih|shahih/.test(low)) {
        status = 'shahih';
    } else if (/hasan/.test(low)) {
        status = 'hasan';
    }

    let label = rawGrade;
    if (status === 'maudhu') label = "Maudhu'";
    else if (status === 'dhaif') label = 'Dhaif';
    else if (status === 'shahih') label = /lighairihi/i.test(low) ? 'Shahih Lighairihi' : (/hasan/i.test(low) ? 'Hasan Shahih' : 'Shahih');
    else if (status === 'hasan') label = /lighairihi/i.test(low) ? 'Hasan Lighairihi' : 'Hasan';

    return { status, detail: `${label} (${scholar})` };
}

async function syncHadithBook(spec, force = false, baseProgress = 30, slice = 11) {
    const db = getDb();
    const existing = db.prepare('SELECT COUNT(*) AS cnt FROM hadith_items WHERE book = ?').get(spec.book).cnt;
    const unknownCnt = (spec.book === 'bukhari' || spec.book === 'muslim')
        ? 0
        : db.prepare("SELECT COUNT(*) AS cnt FROM hadith_items WHERE book = ? AND grade_status = 'unknown'").get(spec.book).cnt;
    const minExpected = spec.minExpected || 3000;
    if (!force && existing >= minExpected && unknownCnt <= 200) {
        return { skipped: true, count: existing };
    }

    syncState.phase = spec.book;
    syncState.progress = baseProgress;
    syncState.message = `Mengunduh ${spec.label} (Indonesia & Arab)...`;

    const [indJson, araJson] = await Promise.all([
        fetchJsonWithRetry(spec.indUrl, 3, 45000),
        fetchJsonWithRetry(spec.araUrl, 3, 45000).catch(() => null)
    ]);

    const indList = (indJson && Array.isArray(indJson.hadiths)) ? indJson.hadiths : [];
    const araMap = new Map();
    if (araJson && Array.isArray(araJson.hadiths)) {
        for (const item of araJson.hadiths) {
            const num = Number(item.hadithnumber);
            if (Number.isFinite(num) && item.text) {
                araMap.set(num, String(item.text).trim());
            }
        }
    }

    syncState.progress = baseProgress + Math.round(slice * 0.6);
    syncState.message = `Mengindeks & memverifikasi derajat ${spec.label} (${indList.length} hadits)...`;

    const insertStmt = db.prepare(`
        INSERT OR REPLACE INTO hadith_items (book, book_label, hadith_no, text_arab, text_id, grade_status, grade_detail)
        VALUES (?, ?, ?, ?, ?, ?, ?)
    `);

    const insertAll = db.transaction((items) => {
        let count = 0;
        for (const h of items) {
            const num = Number(h.hadithnumber);
            const textId = String(h.text || '').trim();
            if (!Number.isFinite(num) || !textId) continue;
            const g = classifyHadithGrade(spec.book, h.grades);
            insertStmt.run(spec.book, spec.label, num, araMap.get(num) || '', textId, g.status, g.detail);
            count++;
        }
        return count;
    });

    const inserted = insertAll(indList);
    syncState.progress = baseProgress + slice;
    return { skipped: false, count: inserted };
}

async function runSync({ force = false } = {}) {
    if (syncState.running) {
        return { ok: false, message: 'Sinkronisasi sedang berjalan.' };
    }
    syncState.running = true;
    syncState.lastError = null;
    syncState.startedAt = new Date().toISOString();
    syncState.finishedAt = null;
    syncState.progress = 0;
    syncState.phase = 'starting';
    syncState.message = 'Memulai sinkronisasi sumber data...';

    try {
        const qRes = await syncQuran(force);
        console.log(`[Sync] Al-Qur'an: ${qRes.skipped ? 'sudah lengkap' : 'selesai'} (${qRes.count} ayat).`);

        const slice = Math.floor(68 / HADITH_BOOKS.length);
        for (let i = 0; i < HADITH_BOOKS.length; i++) {
            const spec = HADITH_BOOKS[i];
            const res = await syncHadithBook(spec, force, 30 + (i * slice), slice);
            console.log(`[Sync] ${spec.label}: ${res.skipped ? 'sudah lengkap' : 'selesai'} (${res.count} hadits).`);
        }

        const now = new Date().toISOString();
        setSyncMeta('last_sync_at', now);

        syncState.phase = 'done';
        syncState.progress = 100;
        syncState.message = 'Semua indeks sumber sudah siap.';
        syncState.finishedAt = now;
        return { ok: true, counts: getSourceCounts() };
    } catch (err) {
        syncState.phase = 'error';
        syncState.lastError = err.message;
        syncState.message = `Sinkronisasi terkendala: ${err.message}`;
        syncState.finishedAt = new Date().toISOString();
        console.error('[Sync Error]', err.message);
        return { ok: false, error: err.message };
    } finally {
        syncState.running = false;
    }
}

function startBackgroundSyncIfNeeded() {
    const db = getDb();
    const counts = getSourceCounts();
    const missingBook = HADITH_BOOKS.some(b => (counts[b.book] || 0) < (b.minExpected || 3000));
    const missingGrades = db.prepare("SELECT COUNT(*) AS cnt FROM hadith_items WHERE book NOT IN ('bukhari', 'muslim') AND grade_status = 'unknown'").get().cnt;
    if (counts.quran < 6236 || missingBook || missingGrades > 200) {
        console.log(`[Sync] Indeks/derajat hadits perlu dilengkapi (Quran=${counts.quran}, Valid=${counts.hadith_valid}, UnknownSunan=${missingGrades}). Menjalankan sinkronisasi di latar belakang...`);
        setImmediate(() => {
            runSync({ force: false }).catch(err => console.error('[Background Sync Error]', err.message));
        });
    } else {
        console.log(`[Sync] Indeks lokal siap (Quran=${counts.quran}, Shahih/Hasan=${counts.hadith_valid}, Disaring=${counts.hadith_filtered}).`);
    }
}

function getSyncStatus() {
    return {
        ...syncState,
        counts: getSourceCounts()
    };
}

module.exports = {
    runSync,
    startBackgroundSyncIfNeeded,
    getSyncStatus
};
