'use strict';

const { getDb } = require('./kaidah_db');

const RUMAYSHO_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const BROWSER_UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const STOPWORDS = new Set([
    'yang', 'dan', 'di', 'ke', 'dari', 'pada', 'untuk', 'dengan', 'atau', 'adalah', 'itu', 'ini',
    'juga', 'akan', 'bisa', 'dapat', 'dalam', 'tidak', 'bukan', 'saya', 'aku', 'kamu', 'kita',
    'apa', 'apakah', 'siapa', 'bagaimana', 'gimana', 'mengapa', 'kenapa', 'kapan', 'dimana',
    'hukum', 'hukumnya', 'islam', 'menurut', 'tentang', 'mengenai', 'tolong', 'jelaskan',
    'sebutkan', 'berikan', 'buatkan', 'kesimpulan', 'dalil', 'dalilnya', 'syariat', 'ajaran',
    'saja', 'kah', 'lah', 'pun', 'ya', 'dong', 'nih', 'sih', 'jika', 'bila', 'kalau', 'saat',
    'ketika', 'agar', 'supaya', 'karena', 'oleh', 'sebagai', 'antara', 'seperti', 'lebih',
    'paling', 'sangat', 'sudah', 'belum', 'harus', 'wajibkah', 'bolehkah', 'bagaimanakah',
    'ada', 'adakah', 'nya', 'ku', 'mu', 'tersebut', 'hal', 'secara', 'benar', 'sesuai', 'yang'
]);

const SURAH_ALIASES = {
    'fatihah': 1, 'al-fatihah': 1, 'alfatihah': 1,
    'baqarah': 2, 'al-baqarah': 2, 'albaqarah': 2,
    'ali imran': 3, 'imran': 3, 'al-imran': 3,
    'nisa': 4, 'an-nisa': 4, 'annisa': 4,
    'maidah': 5, 'al-maidah': 5, 'almaidah': 5, 'ma idah': 5,
    'anam': 6, 'al-anam': 6,
    'araf': 7, 'al-araf': 7,
    'anfal': 8, 'al-anfal': 8,
    'taubah': 9, 'at-taubah': 9,
    'yunus': 10, 'hud': 11, 'yusuf': 12, 'rad': 13, 'ibrahim': 14, 'hijr': 15,
    'nahl': 16, 'isra': 17, 'al-isra': 17, 'kahfi': 18, 'al-kahfi': 18, 'maryam': 19,
    'taha': 20, 'thaha': 20, 'anbiya': 21, 'hajj': 22, 'muminun': 23, 'nur': 24, 'an-nur': 24,
    'furqan': 25, 'luqman': 31, 'sajdah': 32, 'ahzab': 33, 'yasin': 36, 'yaseen': 36,
    'zumar': 39, 'ghafir': 40, 'fussilat': 41, 'asy-syura': 42, 'rahman': 55, 'ar-rahman': 55,
    'waqiah': 56, 'al-waqiah': 56, 'hadid': 57, 'mulk': 67, 'al-mulk': 67, 'muzzammil': 73,
    'muddassir': 74, 'naba': 78, 'dhuha': 93, 'ad-dhuha': 93, 'duha': 93,
    'insyirah': 94, 'alam nasyrah': 94, 'tin': 95, 'alaq': 96, 'qadr': 97, 'al-qadr': 97,
    'asr': 103, 'al-asr': 103, 'kautsar': 108, 'kafirun': 109, 'ikhlas': 112, 'al-ikhlas': 112,
    'falaq': 113, 'al-falaq': 113, 'nas': 114, 'an-nas': 114
};

const SPELLING_VARIANTS = {
    'sholat': ['salat', 'shalat'],
    'shalat': ['salat', 'sholat'],
    'salat': ['sholat', 'shalat'],
    'dhuha': ['duha'],
    'duha': ['dhuha'],
    'ramadhan': ['ramadan'],
    'ramadan': ['ramadhan'],
    'sedekah': ['shadaqah', 'sadaqah'],
    'dzikir': ['zikir'],
    'zikir': ['dzikir'],
    'doa': ['berdoa', 'doanya'],
    'wudhu': ['wudu', 'berwudu', 'berwudhu'],
    'wudu': ['wudhu', 'berwudu', 'berwudhu'],
    'berwudhu': ['wudu', 'wudhu', 'berwudu'],
    'tatacara': ['tata', 'cara'],
    'tayammum': ['tayamum'],
    'tayamum': ['tayammum'],
    'ghusl': ['mandi', 'junub'],
    'shaum': ['puasa'],
    'puasa': ['shaum'],
    'zakat': ['zakah']
};

const BOOK_ALIASES = [
    { re: /\bbukhari\b/gi, book: 'bukhari' },
    { re: /\bmuslim\b/gi, book: 'muslim' },
    { re: /\babu\s*dawud|abudawud\b/gi, book: 'abudawud' },
    { re: /\btirmidzi|tirmidhi\b/gi, book: 'tirmidhi' },
    { re: /\bnasa'?i\b/gi, book: 'nasai' },
    { re: /\bibnu?\s*majah|ibnmajah\b/gi, book: 'ibnmajah' }
];

function decodeHtmlEntities(str) {
    return String(str || '')
        .replace(/&#(\d+);/g, (_, code) => {
            const n = parseInt(code, 10);
            return Number.isFinite(n) ? String.fromCharCode(n) : '';
        })
        .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
            const n = parseInt(hex, 16);
            return Number.isFinite(n) ? String.fromCharCode(n) : '';
        })
        .replace(/&amp;/g, '&')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .replace(/&apos;/g, "'")
        .replace(/&nbsp;/g, ' ')
        .replace(/&hellip;/g, '…')
        .replace(/&ldquo;|&rdquo;/g, '"')
        .replace(/&lsquo;|&rsquo;/g, "'")
        .replace(/&ndash;|&mdash;/g, '-');
}

function stripHtml(html) {
    const cleaned = String(html || '')
        .replace(/<script[\s\S]*?<\/script>/gi, ' ')
        .replace(/<style[\s\S]*?<\/style>/gi, ' ')
        .replace(/<br\s*\/?>/gi, '\n')
        .replace(/<\/(p|div|li|h[1-6]|blockquote)>/gi, '\n')
        .replace(/<[^>]+>/g, ' ');
    return decodeHtmlEntities(cleaned)
        .replace(/[ \t]+/g, ' ')
        .replace(/\n\s*\n+/g, '\n\n')
        .trim();
}

function sliceArticleRich(text, maxChars) {
    const clean = String(text || '').trim();
    if (clean.length <= maxChars) return clean;
    const headLen = Math.floor(maxChars * 0.72);
    const tailLen = Math.max(0, maxChars - headLen - 20);
    if (tailLen < 200) return clean.slice(0, maxChars);
    return `${clean.slice(0, headLen).trim()}\n\n[...]\n\n${clean.slice(clean.length - tailLen).trim()}`;
}

function extractTokens(text, maxTokens = 6) {
    const raw = String(text || '')
        .toLowerCase()
        .replace(/[^\p{L}\p{N}\s-]/gu, ' ')
        .split(/\s+/)
        .map(t => t.replace(/^-+|-+$/g, '').trim())
        .filter(t => t.length >= 2 && !STOPWORDS.has(t));
    const unique = [];
    for (const tok of raw) {
        if (!unique.includes(tok)) unique.push(tok);
    }
    return unique.slice(0, maxTokens);
}

function expandTokens(tokens) {
    const out = [];
    for (const t of tokens) {
        if (!out.includes(t)) out.push(t);
        const vars = SPELLING_VARIANTS[t];
        if (vars) {
            for (const v of vars) {
                if (!out.includes(v)) out.push(v);
            }
        }
    }
    return out;
}

function buildFtsQueries(tokens) {
    if (!Array.isArray(tokens) || tokens.length === 0) return { andQuery: null, orQuery: null };
    const andGroups = tokens.map(t => {
        const vars = [t, ...(SPELLING_VARIANTS[t] || [])];
        if (vars.length === 1) return `"${t.replace(/"/g, '""')}"`;
        return `(${vars.map(v => `"${v.replace(/"/g, '""')}"`).join(' OR ')})`;
    });
    const orTerms = expandTokens(tokens).map(t => `"${t.replace(/"/g, '""')}"`);
    return {
        andQuery: andGroups.length > 1 ? andGroups.join(' AND ') : andGroups[0],
        orQuery: orTerms.join(' OR ')
    };
}

function parseQuranRefString(refStr) {
    const s = String(refStr || '').trim();
    const m = s.match(/(\d{1,3})\s*:\s*(\d{1,3})/);
    if (!m) return null;
    const surah_no = parseInt(m[1], 10);
    const ayah_no = parseInt(m[2], 10);
    if (surah_no >= 1 && surah_no <= 114 && ayah_no >= 1 && ayah_no <= 286) {
        return { surah_no, ayah_no };
    }
    return null;
}

function parseDirectReferences(rawText) {
    const text = String(rawText || '').toLowerCase();
    const quranRefs = [];
    const hadithRefs = [];

    const numRefRegex = /(?:qs\.?|surat|surah)?\s*\b(\d{1,3})\s*:\s*(\d{1,3})(?:\s*-\s*(\d{1,3}))?/gi;
    let m;
    while ((m = numRefRegex.exec(text)) !== null) {
        const sNo = parseInt(m[1], 10);
        const aStart = parseInt(m[2], 10);
        const aEnd = m[3] ? Math.min(parseInt(m[3], 10), aStart + 4) : aStart;
        if (sNo >= 1 && sNo <= 114 && aStart >= 1) {
            for (let a = aStart; a <= aEnd; a++) {
                quranRefs.push({ surah_no: sNo, ayah_no: a });
            }
        }
    }

    for (const [alias, sNo] of Object.entries(SURAH_ALIASES)) {
        const escaped = alias.replace(/[-/\\^$*+?.()|[\]{}]/g, '\\$&');
        const re = new RegExp(`\\b${escaped}\\b\\s*(?:ayat|:\\s*)?(\\d{1,3})`, 'i');
        const match = text.match(re);
        if (match) {
            const aNo = parseInt(match[1], 10);
            if (aNo >= 1 && aNo <= 286 && !quranRefs.some(r => r.surah_no === sNo && r.ayah_no === aNo)) {
                quranRefs.push({ surah_no: sNo, ayah_no: aNo });
            }
        }
    }

    for (const spec of BOOK_ALIASES) {
        const re = new RegExp(`(?:${spec.re.source})[^0-9]{0,14}(\\d{1,5})`, 'gi');
        let hm;
        while ((hm = re.exec(text)) !== null) {
            const num = parseInt(hm[1], 10);
            if (num >= 1 && num <= 8000 && !hadithRefs.some(r => r.book === spec.book && r.hadith_no === num)) {
                hadithRefs.push({ book: spec.book, hadith_no: num });
            }
        }
    }

    return { quranRefs: quranRefs.slice(0, 6), hadithRefs: hadithRefs.slice(0, 6) };
}

async function fetchQuranTafsir(surahNo, ayahNo, maxChars = 950) {
    const db = getDb();
    const sNo = Number(surahNo);
    const aNo = Number(ayahNo);
    if (!sNo || !aNo) return null;

    const cached = db.prepare('SELECT tafsir_text FROM quran_tafsir_cache WHERE surah_no = ? AND ayah_no = ?').get(sNo, aNo);
    if (cached && cached.tafsir_text) {
        return cached.tafsir_text.slice(0, maxChars);
    }

    try {
        const res = await fetch(`https://equran.id/api/v2/tafsir/${sNo}`, {
            signal: AbortSignal.timeout(8000),
            headers: {
                'Accept': 'application/json',
                'User-Agent': BROWSER_UA
            }
        });
        if (!res.ok) return null;
        const json = await res.json();
        const tafsirList = json?.data?.tafsir;
        if (!Array.isArray(tafsirList) || tafsirList.length === 0) return null;

        const now = Date.now();
        const insertStmt = db.prepare(`
            INSERT OR REPLACE INTO quran_tafsir_cache (surah_no, ayah_no, tafsir_text, fetched_at)
            VALUES (?, ?, ?, ?)
        `);
        let found = null;
        const tx = db.transaction((items) => {
            for (const t of items) {
                const ay = Number(t.ayat);
                const txt = String(t.teks || '').replace(/\s+/g, ' ').trim();
                if (!ay || !txt) continue;
                insertStmt.run(sNo, ay, txt, now);
                if (ay === aNo) found = txt;
            }
        });
        tx(tafsirList);
        return found ? found.slice(0, maxChars) : null;
    } catch (_) {
        return null;
    }
}

function mapQuranRow(row, hasDirectMatch = false) {
    return {
        source: 'quran',
        ref: `QS. ${row.surah_latin}: ${row.ayah_no}`,
        surah_no: row.surah_no,
        surah_name: row.surah_name,
        surah_latin: row.surah_latin,
        ayah_no: row.ayah_no,
        text_arab: row.text_arab,
        text_latin: row.text_latin,
        text_id: row.text_id,
        tafsir_id: null,
        direct: hasDirectMatch,
        url: `https://equran.id/surat/${row.surah_no}#${row.ayah_no}`
    };
}

async function searchQuranDeep({ queries = [], refs = [], rawQuestion = '', limit = 5, includeTafsir = true }) {
    const db = getDb();
    const totalCount = db.prepare('SELECT COUNT(*) AS cnt FROM quran_verses').get().cnt;
    const parsedFromText = parseDirectReferences(rawQuestion).quranRefs;
    const parsedFromPlanner = (Array.isArray(refs) ? refs : []).map(parseQuranRefString).filter(Boolean);

    const allRefs = [];
    for (const r of [...parsedFromText, ...parsedFromPlanner]) {
        if (!allRefs.some(x => x.surah_no === r.surah_no && x.ayah_no === r.ayah_no)) {
            allRefs.push(r);
        }
    }

    const results = [];
    const seen = new Set();

    if (totalCount > 0) {
        const directStmt = db.prepare('SELECT surah_no, surah_name, surah_latin, ayah_no, text_arab, text_latin, text_id FROM quran_verses WHERE surah_no = ? AND ayah_no = ?');
        for (const ref of allRefs.slice(0, limit)) {
            const row = directStmt.get(ref.surah_no, ref.ayah_no);
            if (row) {
                const key = `${row.surah_no}:${row.ayah_no}`;
                if (!seen.has(key)) {
                    seen.add(key);
                    results.push(mapQuranRow(row, true));
                }
            }
        }

        const queryPool = [
            ...(Array.isArray(queries) ? queries : []),
            rawQuestion
        ].map(q => String(q || '').trim()).filter(Boolean);

        const runFts = (ftsQuery, needed) => {
            if (!ftsQuery || needed <= 0) return [];
            try {
                return db.prepare(`
                    SELECT q.surah_no, q.surah_name, q.surah_latin, q.ayah_no, q.text_arab, q.text_latin, q.text_id,
                           bm25(quran_fts) AS rank
                    FROM quran_fts
                    JOIN quran_verses q ON q.id = quran_fts.rowid
                    WHERE quran_fts MATCH ?
                    ORDER BY rank ASC
                    LIMIT ?
                `).all(ftsQuery, needed);
            } catch (_) {
                return [];
            }
        };

        for (const qText of queryPool) {
            if (results.length >= limit) break;
            const tokens = extractTokens(qText, 5);
            const { andQuery, orQuery } = buildFtsQueries(tokens);
            if (andQuery) {
                for (const row of runFts(andQuery, limit - results.length + 2)) {
                    const key = `${row.surah_no}:${row.ayah_no}`;
                    if (seen.has(key)) continue;
                    seen.add(key);
                    results.push(mapQuranRow(row, false));
                    if (results.length >= limit) break;
                }
            }
            if (results.length < limit && orQuery && orQuery !== andQuery) {
                for (const row of runFts(orQuery, limit - results.length + 2)) {
                    const key = `${row.surah_no}:${row.ayah_no}`;
                    if (seen.has(key)) continue;
                    seen.add(key);
                    results.push(mapQuranRow(row, false));
                    if (results.length >= limit) break;
                }
            }
        }

        if (includeTafsir && results.length > 0) {
            const topForTafsir = results.slice(0, 3);
            const tafsirResults = await Promise.allSettled(
                topForTafsir.map(item => fetchQuranTafsir(item.surah_no, item.ayah_no, 950))
            );
            tafsirResults.forEach((tr, idx) => {
                if (tr.status === 'fulfilled' && tr.value) {
                    topForTafsir[idx].tafsir_id = tr.value;
                }
            });
        }

        return results;
    }

    // Fallback live search jika DB lokal masih kosong
    const cleanTerm = extractTokens((queries && queries[0]) || rawQuestion, 2).join(' ');
    if (!cleanTerm) return [];
    try {
        const res = await fetch(`https://api.alquran.cloud/v1/search/${encodeURIComponent(cleanTerm)}/all/id.indonesian`, {
            signal: AbortSignal.timeout(6000),
            headers: { 'Accept': 'application/json' }
        });
        if (!res.ok) return [];
        const json = await res.json();
        const matches = (json && json.data && Array.isArray(json.data.matches)) ? json.data.matches : [];
        return matches.slice(0, limit).map(m => ({
            source: 'quran',
            ref: `QS. ${m.surah?.englishName || m.surah?.number}: ${m.numberInSurah}`,
            surah_no: m.surah?.number || 0,
            surah_name: m.surah?.name || '',
            surah_latin: m.surah?.englishName || '',
            ayah_no: m.numberInSurah || 0,
            text_arab: '',
            text_latin: '',
            text_id: String(m.text || '').trim(),
            tafsir_id: null,
            url: m.surah?.number ? `https://equran.id/surat/${m.surah.number}#${m.numberInSurah}` : null
        }));
    } catch (_) {
        return [];
    }
}

async function searchHadithDeep({ queries = [], rawQuestion = '', limit = 8 }) {
    const db = getDb();
    const { hadithRefs } = parseDirectReferences(rawQuestion);
    const candidates = new Map();

    const addCandidate = (row, scoreBoost = 0, isDirectWeak = false) => {
        const key = `${row.book}:${row.hadith_no}`;
        const isShahihain = row.book === 'bukhari' || row.book === 'muslim';
        const baseScore = typeof row.rank === 'number' ? (-row.rank) : 5;
        const totalScore = baseScore + scoreBoost + (isShahihain ? 2.2 : 0) + (row.grade_status === 'shahih' ? 0.6 : 0);
        const existing = candidates.get(key);
        if (!existing || totalScore > existing._score) {
            candidates.set(key, {
                source: 'hadith',
                ref: `${row.book_label} no. ${row.hadith_no}`,
                book: row.book,
                book_label: row.book_label,
                tier: isShahihain ? 'shahihain' : 'sunan',
                grade_status: row.grade_status || (isShahihain ? 'shahih' : 'unknown'),
                grade_detail: row.grade_detail || (isShahihain ? 'Shahih (Shahihain)' : ''),
                is_weak_direct_lookup: Boolean(isDirectWeak),
                hadith_no: row.hadith_no,
                text_arab: row.text_arab || '',
                text_id: row.text_id,
                _score: totalScore
            });
        }
    };

    // Direct lookup allows inspecting a specific asked hadith number (flagged if Dhaif/Maudhu' so AI warns instead of using it as dalil)
    const directStmt = db.prepare('SELECT book, book_label, hadith_no, text_arab, text_id, grade_status, grade_detail FROM hadith_items WHERE book = ? AND hadith_no = ?');
    for (const ref of hadithRefs) {
        const row = directStmt.get(ref.book, ref.hadith_no);
        if (row) {
            const isWeak = row.grade_status !== 'shahih' && row.grade_status !== 'hasan';
            addCandidate(row, 100, isWeak);
        }
    }

    const queryPool = [
        ...(Array.isArray(queries) ? queries : []),
        rawQuestion
    ].map(q => String(q || '').trim()).filter(Boolean);

    // Strict Salaf filter: only Shahih and Hasan hadiths are allowed as search results / dalil
    const runFts = (ftsQuery, needed) => {
        if (!ftsQuery || needed <= 0) return [];
        try {
            return db.prepare(`
                SELECT h.book, h.book_label, h.hadith_no, h.text_arab, h.text_id, h.grade_status, h.grade_detail,
                       bm25(hadith_fts) AS rank
                FROM hadith_fts
                JOIN hadith_items h ON h.id = hadith_fts.rowid
                WHERE hadith_fts MATCH ?
                  AND h.grade_status IN ('shahih', 'hasan')
                ORDER BY rank ASC
                LIMIT ?
            `).all(ftsQuery, needed);
        } catch (_) {
            return [];
        }
    };

    const seenQueries = new Set();
    for (const qText of queryPool) {
        const norm = qText.toLowerCase();
        if (seenQueries.has(norm)) continue;
        seenQueries.add(norm);

        const tokens = extractTokens(qText, 5);
        const { andQuery, orQuery } = buildFtsQueries(tokens);
        if (andQuery) {
            for (const row of runFts(andQuery, 10)) {
                addCandidate(row, 4.0);
            }
        }
        if (orQuery && orQuery !== andQuery) {
            for (const row of runFts(orQuery, 8)) {
                addCandidate(row, 0.5);
            }
        }
    }

    const ranked = Array.from(candidates.values())
        .sort((a, b) => b._score - a._score)
        .slice(0, limit)
        .map(({ _score, ...item }) => item);

    return ranked;
}

async function fetchWpSiteQuery(siteKey, baseUrl, phrase, perPage = 6) {
    const db = getDb();
    const cleanPhrase = String(phrase || '').replace(/\s+/g, ' ').trim();
    if (!cleanPhrase) return [];

    const cacheKey = `${siteKey}:v2:${cleanPhrase.toLowerCase()}:${perPage}`;
    const cached = db.prepare('SELECT payload_json, fetched_at FROM rumaysho_cache WHERE cache_key = ?').get(cacheKey);
    if (cached && (Date.now() - cached.fetched_at) < RUMAYSHO_CACHE_TTL_MS) {
        try {
            return JSON.parse(cached.payload_json);
        } catch (_) {}
    }

    const url = `${baseUrl}/wp-json/wp/v2/posts?search=${encodeURIComponent(cleanPhrase)}&orderby=relevance&per_page=${perPage}&_fields=id,date,link,title,excerpt,content`;
    const res = await fetch(url, {
        signal: AbortSignal.timeout(9500),
        headers: {
            'Accept': 'application/json',
            'User-Agent': BROWSER_UA
        }
    });

    if (!res.ok) {
        throw new Error(`${siteKey} merespons HTTP ${res.status}`);
    }

    const posts = await res.json();
    if (!Array.isArray(posts)) return [];

    const mapped = posts.map(p => ({
        id: p.id,
        title: stripHtml(p?.title?.rendered || ''),
        date: p.date ? String(p.date).slice(0, 10) : null,
        url: p.link || null,
        excerpt: stripHtml(p?.excerpt?.rendered || '').slice(0, 420),
        raw_content: stripHtml(p?.content?.rendered || '')
    })).filter(item => item.title && item.url);

    try {
        db.prepare(`
            INSERT OR REPLACE INTO rumaysho_cache (cache_key, payload_json, fetched_at)
            VALUES (?, ?, ?)
        `).run(cacheKey, JSON.stringify(mapped), Date.now());
    } catch (_) {}

    return mapped;
}

function scoreWpArticle(article, queryPhrase) {
    const titleLow = String(article.title || '').toLowerCase();
    const excerptLow = String(article.excerpt || '').toLowerCase();
    const phraseLow = String(queryPhrase || '').toLowerCase().trim();
    const tokens = extractTokens(queryPhrase, 5);
    let score = 0;
    let titleMatches = 0;

    if (phraseLow.length >= 4 && titleLow.includes(phraseLow)) {
        score += 55;
    }

    for (const tok of tokens) {
        const variants = expandTokens([tok]);
        if (variants.some(v => titleLow.includes(v))) {
            titleMatches++;
        } else if (variants.some(v => excerptLow.includes(v))) {
            score += 8;
        }
    }

    if (tokens.length > 0) {
        score += 35 * (titleMatches / tokens.length);
    }

    return { score, titleMatches };
}

async function searchWpSiteDeep({ siteKey, baseUrl, queries = [], rawQuestion = '', limit = 4, maxChars = 4200 }) {
    const phraseList = [];
    for (const q of (Array.isArray(queries) ? queries : [])) {
        const clean = String(q || '').replace(/\s+/g, ' ').trim();
        if (clean.length >= 2 && !phraseList.includes(clean)) {
            phraseList.push(clean);
        }
    }
    if (phraseList.length === 0) {
        const fallback = extractTokens(rawQuestion, 4).join(' ');
        if (fallback) phraseList.push(fallback);
    }

    const activePhrases = phraseList.slice(0, 3);
    const settled = await Promise.allSettled(activePhrases.map(p => fetchWpSiteQuery(siteKey, baseUrl, p, 6)));

    const articleMap = new Map();
    settled.forEach((s, idx) => {
        if (s.status !== 'fulfilled' || !Array.isArray(s.value)) return;
        const phrase = activePhrases[idx];
        for (const art of s.value) {
            const { score, titleMatches } = scoreWpArticle(art, phrase);
            const key = String(art.id || art.url);
            const prev = articleMap.get(key);
            if (!prev || score > prev._score) {
                articleMap.set(key, {
                    source: siteKey,
                    id: art.id,
                    title: art.title,
                    date: art.date,
                    url: art.url,
                    excerpt: art.excerpt,
                    content: sliceArticleRich(art.raw_content || art.excerpt, maxChars),
                    matched_query: phrase,
                    _score: score,
                    _titleMatches: titleMatches
                });
            }
        }
    });

    let all = Array.from(articleMap.values()).sort((a, b) => b._score - a._score);
    const withTitleMatch = all.filter(a => a._titleMatches > 0);
    if (withTitleMatch.length >= 2) {
        all = withTitleMatch;
    }

    return all.slice(0, limit).map(({ _score, _titleMatches, ...clean }) => clean);
}

async function searchRumayshoDeep(opts) {
    return searchWpSiteDeep({ siteKey: 'rumaysho', baseUrl: 'https://rumaysho.com', ...opts });
}

async function searchAlmanhajDeep(opts) {
    return searchWpSiteDeep({ siteKey: 'almanhaj', baseUrl: 'https://almanhaj.or.id', ...opts });
}

async function retrieveAllSources({ question, plan = null, mode = 'deep', enabledSources = {} }) {
    const useQuran = enabledSources.quran !== false;
    const useHadith = enabledSources.hadith !== false;
    const useRumaysho = enabledSources.rumaysho !== false;
    const useAlmanhaj = enabledSources.almanhaj !== false;
    const isDeep = mode !== 'fast';

    const qQueries = (plan && Array.isArray(plan.quran_keywords) && plan.quran_keywords.length > 0)
        ? plan.quran_keywords
        : [question];
    const qRefs = (plan && Array.isArray(plan.quran_refs)) ? plan.quran_refs : [];
    const hQueries = (plan && Array.isArray(plan.hadith_keywords) && plan.hadith_keywords.length > 0)
        ? plan.hadith_keywords
        : [question];
    const rQueries = (plan && Array.isArray(plan.rumaysho_queries) && plan.rumaysho_queries.length > 0)
        ? plan.rumaysho_queries
        : [extractTokens(question, 4).join(' ')];

    const warnings = [];
    const [quranRes, hadithRes, rumayshoRes, almanhajRes] = await Promise.allSettled([
        useQuran ? searchQuranDeep({
            queries: qQueries,
            refs: qRefs,
            rawQuestion: question,
            limit: isDeep ? 5 : 3,
            includeTafsir: isDeep
        }) : Promise.resolve([]),
        useHadith ? searchHadithDeep({
            queries: hQueries,
            rawQuestion: question,
            limit: isDeep ? 8 : 4
        }) : Promise.resolve([]),
        useRumaysho ? searchRumayshoDeep({
            queries: rQueries,
            rawQuestion: question,
            limit: isDeep ? 4 : 2,
            maxChars: isDeep ? 4200 : 1800
        }) : Promise.resolve([]),
        useAlmanhaj ? searchAlmanhajDeep({
            queries: rQueries,
            rawQuestion: question,
            limit: isDeep ? 3 : 2,
            maxChars: isDeep ? 4200 : 1800
        }) : Promise.resolve([])
    ]);

    const quran = quranRes.status === 'fulfilled' ? quranRes.value : [];
    const hadith = hadithRes.status === 'fulfilled' ? hadithRes.value : [];
    const rumaysho = rumayshoRes.status === 'fulfilled' ? rumayshoRes.value : [];
    const almanhaj = almanhajRes.status === 'fulfilled' ? almanhajRes.value : [];

    if (quranRes.status === 'rejected') warnings.push("Pencarian Al-Qur'an sementara terkendala.");
    if (hadithRes.status === 'rejected') warnings.push('Pencarian Hadits sementara terkendala.');
    if (rumayshoRes.status === 'rejected') warnings.push('Pencarian Rumaysho.com sementara terkendala.');
    if (almanhajRes.status === 'rejected') warnings.push('Pencarian Almanhaj.or.id sementara terkendala.');

    return {
        quran,
        hadith,
        rumaysho,
        almanhaj,
        warnings,
        queries_used: {
            rumaysho: rQueries,
            almanhaj: rQueries,
            quran_refs: qRefs,
            quran: qQueries,
            hadith: hQueries
        }
    };
}

module.exports = {
    extractTokens,
    parseDirectReferences,
    fetchQuranTafsir,
    searchQuranDeep,
    searchHadithDeep,
    searchRumayshoDeep,
    searchAlmanhajDeep,
    retrieveAllSources
};
