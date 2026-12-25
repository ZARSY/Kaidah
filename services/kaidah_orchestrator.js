'use strict';

const llmGateway = require('./llm_gateway');
const { retrieveAllSources, extractTokens } = require('./source_retriever');

const SYSTEM_PROMPT_FAST = `Anda adalah **Kaidah**, asisten belajar Islam pribadi yang berpegang teguh pada pemahaman Ahlus Sunnah wal Jama'ah (manhaj salaf) dan dalil terverifikasi.

ATURAN ANTI-HALUSINASI & STANDAR HADITS (WAJIB):
1. HANYA kutip nomor Surat:Ayat, nomor Hadits, teks Arab, dan URL (Rumaysho.com / Almanhaj.or.id) yang ADA di <KONTEKS_SUMBER>.
2. DILARANG menggunakan hadits dhaif atau palsu (maudhu') sebagai dalil. Semua hadits hasil pencarian sudah difilter hanya Shahih & Hasan. Jika user secara langsung menanyakan nomor hadits bertanda [PERINGATAN: Dhaif/Maudhu'], sampaikan secara jujur bahwa hadits tersebut lemah/palsu dan tidak dapat dijadikan hujjah.
3. Selalu sebutkan sumber kitab dan derajat haditsnya (mis. HR. Bukhari no. X [Shahih], HR. Tirmidzi no. Y [Hasan - Al-Albani]).
4. Tampilkan teks Arab yang dikutip pada baris tersendiri agar rata kanan (RTL).

FORMAT JAWABAN RINGKAS:
### Ringkasan Jawaban
### Dalil Al-Qur'an
### Dalil Hadits Shahih & Hasan
### Rujukan (Rumaysho.com & Almanhaj.or.id)
### Kesimpulan`;

const SYSTEM_PROMPT_DEEP = `Anda adalah **Kaidah**, asisten riset Islam pribadi yang mendalam, runtut, objektif, dan berpegang teguh pada pemahaman Ahlus Sunnah wal Jama'ah (manhaj salaf) serta dalil yang terverifikasi.

ATURAN ANTI-HALUSINASI & STANDAR HADITS (WAJIB):
1. Anda HANYA boleh mengutip nomor Surat:Ayat Al-Qur'an, nomor Hadits, teks Arab, lafaz doa, tafsir, dan tautan artikel (Rumaysho.com / Almanhaj.or.id) yang ADA di dalam <KONTEKS_SUMBER>.
2. DILARANG KERAS mengarang nomor ayat, nomor hadits, lafaz doa, atau URL di luar <KONTEKS_SUMBER>.
3. Seluruh hadits pencarian di <KONTEKS_SUMBER> sudah disaring ketat hanya berderajat **Shahih dan Hasan** (sesuai penilaian ulama salaf: Shahihain, Syaikh Al-Albani, Syu'aib Al-Arnauth, Ahmad Syakir, Zubair Ali Zai). Hadits **Dhaif dan Maudhu' (palsu) TIDAK BOLEH dijadikan dalil**. Jika ada item bertanda [PERINGATAN: BUKAN DALIL], jelaskan dengan jujur derajat lemah/palsunya sesuai pertanyaan user.
4. Untuk teks Arab yang dikutip, letakkan pada baris/paragraf tersendiri agar otomatis tampil rata kanan (RTL) dan mudah dibaca.
5. Saat menyebut hadits, cantumkan nama kitab, nomor, dan derajatnya persis dari konteks (mis. HR. Bukhari no. X — Shahih (Shahihain), HR. Abu Dawud no. Y — Hasan (Al-Albani)).

GAYA ANALISIS MENDALAM:
- Jika pertanyaan tentang **tata cara ibadah** (wudhu, sholat, tayammum, mandi junub, zakat, puasa), uraikan secara **berurutan dan praktis**: syarat/rukun vs sunnah, langkah demi langkah sesuai dalil.
- Jika pertanyaan mencakup **doa atau dzikir**, sertakan bacaan Arab (dari konteks), transliterasi Latin (jika ada), terjemahan arti, dan keutamaannya.
- Jika ada **tafsir Kemenag** pada <KONTEKS_SUMBER>, gunakan untuk memperdalam penjelasan makna ayat Al-Qur'an.
- Jika ada perbedaan pendapat ulama yang muktabar pada artikel Rumaysho.com atau Almanhaj.or.id, jelaskan secara adil dan berimbang.

FORMAT JAWABAN WAJIB:
### Ringkasan Jawaban
(Jawaban inti yang jelas dan langsung, 2-4 kalimat.)

### Dalil Al-Qur'an & Tafsir
(Ayat relevan beserta teks Arab di baris tersendiri, terjemahan, QS. NamaSurat: Ayat, dan intisari Tafsir bila tersedia di konteks.)

### Dalil Hadits Shahih & Hasan
(Uraikan hadits yang paling relevan beserta teks Arab/terjemahan inti, nomor, dan derajatnya.)

### Pembahasan & Rujukan (Rumaysho.com & Almanhaj.or.id)
(Penjelasan lengkap—langkah berurutan, rukun vs sunnah, bacaan doa, atau rincian fikih & akidah—dari artikel Rumaysho.com dan Almanhaj.or.id di konteks, dengan tautan markdown klikable persis seperti URL sumber: [Judul Artikel](URL).)

### Kesimpulan & Poin Pengamalan
- Poin-poin praktis yang mudah diterapkan.
- Catatan singkat untuk berkonsultasi dengan ustadz/ahli ilmu terpercaya pada persoalan fatwa pribadi yang kompleks.`;

function createUsageTracker() {
    let input_tokens = 0;
    let output_tokens = 0;
    let reasoning_tokens = 0;
    let cached_tokens = 0;
    let total_tokens = 0;
    let cost_usd = 0;
    let calls = 0;
    let hasRealUsage = false;

    return {
        add(u) {
            if (!u || typeof u !== 'object') return;
            const inp = Number(u.prompt_tokens || u.input_tokens || 0);
            const out = Number(u.completion_tokens || u.output_tokens || 0);
            const tot = Number(u.total_tokens || 0);
            const reas = Number(u.completion_tokens_details?.reasoning_tokens || u.reasoning_tokens || 0);
            const cached = Number(u.prompt_tokens_details?.cached_tokens || u.cached_tokens || 0);
            const cost = Number(u.cost || u.cost_usd || 0);

            if (inp > 0 || out > 0 || tot > 0) {
                hasRealUsage = true;
                input_tokens += Math.max(0, Math.round(inp));
                output_tokens += Math.max(0, Math.round(out));
                reasoning_tokens += Math.max(0, Math.round(reas));
                cached_tokens += Math.max(0, Math.round(cached));
                total_tokens += Math.max(0, Math.round(tot || (inp + out)));
                if (Number.isFinite(cost) && cost > 0) cost_usd += cost;
                calls++;
            }
        },
        finalize({ duration_ms = 0, fallbackInputChars = 0, fallbackOutputChars = 0 } = {}) {
            let finalIn = input_tokens;
            let finalOut = output_tokens;
            let finalTotal = total_tokens;
            let is_estimated = !hasRealUsage;

            if (!hasRealUsage && (fallbackInputChars > 0 || fallbackOutputChars > 0)) {
                finalIn = Math.max(0, Math.round(fallbackInputChars / 3.8));
                finalOut = Math.max(0, Math.round(fallbackOutputChars / 3.8));
                finalTotal = finalIn + finalOut;
            }

            return {
                input_tokens: finalIn,
                output_tokens: finalOut,
                reasoning_tokens,
                cached_tokens,
                total_tokens: finalTotal,
                cost_usd: cost_usd > 0 ? Number(cost_usd.toFixed(6)) : 0,
                calls,
                duration_ms: Math.max(0, Math.round(duration_ms)),
                is_estimated
            };
        }
    };
}

function combineSignals(timeoutMs, externalSignal) {
    const timeoutSig = AbortSignal.timeout(timeoutMs);
    if (!externalSignal) return timeoutSig;
    if (typeof AbortSignal.any === 'function') {
        return AbortSignal.any([timeoutSig, externalSignal]);
    }
    const ctrl = new AbortController();
    const onAbort = () => ctrl.abort();
    timeoutSig.addEventListener('abort', onAbort, { once: true });
    externalSignal.addEventListener('abort', onAbort, { once: true });
    if (externalSignal.aborted) ctrl.abort();
    return ctrl.signal;
}

async function callNonStreamLLM(messages, tier = 'low', timeoutMs = 9500, maxTokens = 260, onUsage = null, signal = null) {
    const candidates = llmGateway.getExecutionCandidates(tier, { maxModelsPerGateway: 1 });
    if (!candidates || candidates.length === 0) return null;

    for (const candidate of candidates) {
        if (signal && signal.aborted) return null;
        const gw = candidate.gateway || candidate;
        const model = candidate.model || llmGateway.resolveModelForTier(gw, tier) || gw.models?.medium || gw.models?.low;
        if (!gw || !gw.base_url || !model) continue;
        try {
            const headers = await llmGateway.buildRequestHeaders(gw);
            const res = await fetch(`${gw.base_url}/chat/completions`, {
                method: 'POST',
                headers,
                body: JSON.stringify({
                    model,
                    messages,
                    temperature: 0.1,
                    max_tokens: maxTokens,
                    stream: false
                }),
                signal: combineSignals(timeoutMs, signal)
            });
            if (!res.ok) continue;
            const json = await res.json();
            if (json && json.usage && typeof onUsage === 'function') {
                onUsage(json.usage);
            }
            const text = json?.choices?.[0]?.message?.content;
            if (text && String(text).trim()) {
                return String(text).trim();
            }
        } catch (_) {
            if (signal && signal.aborted) return null;
            continue;
        }
    }
    return null;
}

function buildFallbackPlan(question) {
    const tokens = extractTokens(question, 5);
    const shortPhrase = tokens.slice(0, 3).join(' ') || String(question).trim().slice(0, 40);
    return {
        rumaysho_queries: [shortPhrase],
        quran_refs: [],
        quran_keywords: [tokens.slice(0, 3).join(' '), tokens.slice(0, 2).join(' ')].filter(Boolean),
        hadith_keywords: [tokens.slice(0, 3).join(' '), tokens.slice(0, 2).join(' ')].filter(Boolean)
    };
}

async function planResearch(question, history, mode = 'deep', onUsage = null, signal = null) {
    const recentUser = (Array.isArray(history) ? history : [])
        .filter(m => m && m.role === 'user' && m.content)
        .slice(-2)
        .map(m => String(m.content).slice(0, 140))
        .join(' | ');

    const systemContent = mode === 'fast'
        ? 'Ubah pertanyaan Islam menjadi JSON pencarian singkat: {"rumaysho_queries":["..."],"quran_refs":[],"quran_keywords":["..."],"hadith_keywords":["..."]}. Balas HANYA JSON valid tanpa markdown.'
        : `Anda adalah perencana riset dalil Islam. Pecah pertanyaan user menjadi rencana pencarian terstruktur dalam format JSON valid (TANPA markdown fence, TANPA penjelasan):
{
  "rumaysho_queries": ["2-3 frasa fokus pendek Bahasa Indonesia untuk mencari judul artikel di rumaysho.com, mis: 'tata cara wudhu', 'doa setelah wudhu'"],
  "quran_refs": ["nomor surah:ayat masyhur yg relevan jika yakin, mis: '5:6' untuk wudhu, '2:183' untuk puasa; kosongkan [] jika tidak yakin"],
  "quran_keywords": ["2 frasa kata kunci khas terjemahan Al-Qur'an Kemenag"],
  "hadith_keywords": ["2-3 frasa kata kunci khas terjemahan Hadits, mis: 'berwudhu membasuh muka', 'doa setelah wudhu'"]
}`;

    const raw = await callNonStreamLLM([
        { role: 'system', content: systemContent },
        { role: 'user', content: recentUser ? `Konteks: ${recentUser}\nPertanyaan: ${question}` : question }
    ], 'low', 9000, 280, onUsage, signal);

    if (raw) {
        try {
            const stripped = raw
                .replace(/^```(?:json)?/i, '')
                .replace(/```$/i, '')
                .trim();
            const parsed = JSON.parse(stripped);
            if (parsed && typeof parsed === 'object') {
                const cleanArr = (arr, max) => (Array.isArray(arr) ? arr : [])
                    .map(x => String(x || '').replace(/\s+/g, ' ').trim())
                    .filter(Boolean)
                    .slice(0, max);

                const fallback = buildFallbackPlan(question);
                return {
                    rumaysho_queries: cleanArr(parsed.rumaysho_queries, 3).length > 0 ? cleanArr(parsed.rumaysho_queries, 3) : fallback.rumaysho_queries,
                    quran_refs: cleanArr(parsed.quran_refs, 4),
                    quran_keywords: cleanArr(parsed.quran_keywords, 3).length > 0 ? cleanArr(parsed.quran_keywords, 3) : fallback.quran_keywords,
                    hadith_keywords: cleanArr(parsed.hadith_keywords, 3).length > 0 ? cleanArr(parsed.hadith_keywords, 3) : fallback.hadith_keywords
                };
            }
        } catch (_) {}
    }

    return buildFallbackPlan(question);
}

function buildContextBlock(sources) {
    const parts = [];

    parts.push("## SUMBER 1: AL-QUR'AN & TAFSIR KEMENAG");
    if (Array.isArray(sources.quran) && sources.quran.length > 0) {
        sources.quran.forEach((q, i) => {
            parts.push(`[Q${i + 1}] ${q.ref}${q.url ? ` (${q.url})` : ''}`);
            if (q.text_arab) parts.push(`Arab: ${q.text_arab}`);
            parts.push(`Terjemahan: ${q.text_id}`);
            if (q.tafsir_id) parts.push(`Tafsir Kemenag (ringkas): ${q.tafsir_id}`);
            parts.push('');
        });
    } else {
        parts.push("(Tidak ada ayat spesifik atau sumber Al-Qur'an dinonaktifkan.)\n");
    }

    parts.push('## SUMBER 2: HADITS SHAHIH & HASAN (DISARING KETAT)');
    if (Array.isArray(sources.hadith) && sources.hadith.length > 0) {
        sources.hadith.forEach((h, i) => {
            const warn = h.is_weak_direct_lookup ? ' [PERINGATAN: BUKAN DALIL - LEMAH/PALSU]' : '';
            const gradeTag = h.grade_detail ? ` · ${h.grade_detail}` : '';
            parts.push(`[H${i + 1}] ${h.ref}${gradeTag}${warn}`);
            if (h.text_arab) parts.push(`Arab: ${String(h.text_arab).slice(0, 750)}`);
            parts.push(`Terjemahan: ${String(h.text_id).slice(0, 1150)}`);
            parts.push('');
        });
    } else {
        parts.push('(Tidak ada hadits Shahih/Hasan yang cocok atau sumber Hadits dinonaktifkan.)\n');
    }

    parts.push('## SUMBER 3: ARTIKEL RUMAYSHO.COM');
    if (Array.isArray(sources.rumaysho) && sources.rumaysho.length > 0) {
        sources.rumaysho.forEach((r, i) => {
            parts.push(`[R${i + 1}] Judul: ${r.title}`);
            parts.push(`URL: ${r.url}`);
            if (r.date) parts.push(`Tanggal: ${r.date}`);
            parts.push(`Isi Artikel: ${r.content || r.excerpt}`);
            parts.push('');
        });
    } else {
        parts.push('(Tidak ada artikel Rumaysho.com yang cocok atau sumber dinonaktifkan.)\n');
    }

    parts.push('## SUMBER 4: ARTIKEL ALMANHAJ.OR.ID');
    if (Array.isArray(sources.almanhaj) && sources.almanhaj.length > 0) {
        sources.almanhaj.forEach((a, i) => {
            parts.push(`[A${i + 1}] Judul: ${a.title}`);
            parts.push(`URL: ${a.url}`);
            if (a.date) parts.push(`Tanggal: ${a.date}`);
            parts.push(`Isi Artikel: ${a.content || a.excerpt}`);
            parts.push('');
        });
    } else {
        parts.push('(Tidak ada artikel Almanhaj.or.id yang cocok atau sumber dinonaktifkan.)\n');
    }

    return parts.join('\n');
}

async function streamSynthesis({ question, history, sources, mode = 'deep', onDelta, onUsage, signal = null }) {
    const isDeep = mode !== 'fast';
    const candidates = llmGateway.getExecutionCandidates(isDeep ? 'medium' : 'low', { maxModelsPerGateway: 2 });
    if (!candidates || candidates.length === 0) {
        throw new Error('Belum ada gateway AI yang aktif.');
    }

    const contextText = buildContextBlock(sources);
    const trimmedHistory = (Array.isArray(history) ? history : [])
        .filter(m => m && (m.role === 'user' || m.role === 'assistant') && m.content)
        .slice(-6)
        .map(m => ({
            role: m.role,
            content: String(m.content).slice(0, 1800)
        }));

    const messages = [
        { role: 'system', content: isDeep ? SYSTEM_PROMPT_DEEP : SYSTEM_PROMPT_FAST },
        ...trimmedHistory,
        {
            role: 'user',
            content: `<KONTEKS_SUMBER>\n${contextText}\n</KONTEKS_SUMBER>\n\nPertanyaan pengguna:\n${question}`
        }
    ];

    const inputChars = messages.reduce((sum, m) => sum + String(m.content || '').length, 0);
    let lastError = null;

    for (const candidate of candidates) {
        if (signal && signal.aborted) {
            return { fullText: '', gatewayName: '', model: '', inputChars, aborted: true };
        }
        const gw = candidate.gateway || candidate;
        const model = candidate.model || llmGateway.resolveModelForTier(gw, 'medium') || gw.models?.high || gw.models?.low;
        if (!gw || !gw.base_url || !model) continue;

        let fullText = '';
        try {
            const headers = await llmGateway.buildRequestHeaders(gw);
            const makeReq = (includeStreamOptions) => fetch(`${gw.base_url}/chat/completions`, {
                method: 'POST',
                headers,
                body: JSON.stringify({
                    model,
                    messages,
                    temperature: 0.25,
                    stream: true,
                    ...(includeStreamOptions ? { stream_options: { include_usage: true } } : {})
                }),
                signal: combineSignals(120000, signal)
            });

            let res = await makeReq(true);
            if (res.status === 400) {
                res = await makeReq(false);
            }

            if (!res.ok) {
                const errText = await res.text().catch(() => '');
                throw new Error(`${gw.name} mengembalikan HTTP ${res.status}: ${errText.slice(0, 180)}`);
            }

            if (!res.body) {
                throw new Error(`Stream kosong dari ${gw.name}.`);
            }

            const reader = res.body.getReader();
            const decoder = new TextDecoder('utf-8');
            let buffer = '';

            while (true) {
                if (signal && signal.aborted) {
                    try { await reader.cancel(); } catch (_) {}
                    return { fullText, gatewayName: gw.name, model, inputChars, aborted: true };
                }
                const { done, value } = await reader.read();
                if (done) break;
                buffer += decoder.decode(value, { stream: true });

                const lines = buffer.split('\n');
                buffer = lines.pop() || '';

                for (const rawLine of lines) {
                    const line = rawLine.trim();
                    if (!line || !line.startsWith('data:')) continue;
                    const dataStr = line.slice(5).trim();
                    if (dataStr === '[DONE]') continue;
                    try {
                        const payload = JSON.parse(dataStr);
                        if (payload && payload.usage && typeof onUsage === 'function') {
                            onUsage(payload.usage);
                        }
                        const delta = payload?.choices?.[0]?.delta?.content;
                        if (typeof delta === 'string' && delta.length > 0) {
                            fullText += delta;
                            onDelta(delta);
                        }
                    } catch (_) {}
                }
            }

            if (!fullText.trim()) {
                throw new Error(`${gw.name} tidak mengirimkan isi jawaban.`);
            }

            return {
                fullText,
                gatewayName: gw.name,
                model,
                inputChars,
                aborted: false
            };
        } catch (err) {
            if (signal && signal.aborted) {
                return { fullText, gatewayName: gw.name, model, inputChars, aborted: true };
            }
            lastError = err;
            console.warn(`[Orchestrator Failover] ${gw.name} gagal: ${err.message}`);
            continue;
        }
    }

    throw lastError || new Error('Semua gateway AI gagal merespons.');
}

async function runKaidahChat({ question, history, enabledSources, mode = 'deep', signal = null, emit }) {
    const cleanMode = mode === 'fast' ? 'fast' : 'deep';
    const chatStartMs = Date.now();
    const usageTracker = createUsageTracker();
    const steps = [];

    const emitSteps = () => emit('step', { steps: steps.map(({ started_at, ...s }) => s) });
    const startStep = (id, label, detail = '') => {
        const s = { id, label, detail, status: 'running', started_at: Date.now(), duration_ms: 0 };
        steps.push(s);
        emitSteps();
        return s;
    };
    const finishStep = (step, detail, status = 'done') => {
        step.status = status;
        step.detail = detail;
        step.duration_ms = Math.max(0, Date.now() - step.started_at);
        emitSteps();
    };

    const sPlan = startStep(
        'plan',
        cleanMode === 'deep' ? 'Perencanaan Riset Dalil' : 'Ekstraksi Kata Kunci',
        'Memecah pertanyaan menjadi sub-kueri...'
    );
    emit('status', {
        phase: 'planning',
        message: cleanMode === 'deep' ? 'Merancang strategi riset dalil...' : 'Menyiapkan kata kunci pencarian...'
    });
    const plan = await planResearch(question, history, cleanMode, (u) => usageTracker.add(u), signal);
    if (signal && signal.aborted) {
        finishStep(sPlan, 'Dihentikan', 'done');
        return { keywords: '', sources: null, mode: cleanMode, steps: steps.map(({ started_at, ...s }) => s), usage: usageTracker.finalize({ duration_ms: Date.now() - chatStartMs }), content: '', aborted: true, meta: { mode: cleanMode } };
    }
    const planDetailParts = [`${plan.rumaysho_queries.length} kueri Rumaysho`];
    if (plan.quran_refs.length > 0) planDetailParts.push(`${plan.quran_refs.length} ref Al-Qur'an (${plan.quran_refs.join(', ')})`);
    planDetailParts.push(`${plan.hadith_keywords.length} kueri Hadits`);
    finishStep(sPlan, planDetailParts.join(' · '));

    const summaryKeywords = plan.rumaysho_queries.join(' · ');
    const sRetrieve = startStep(
        'retrieve',
        cleanMode === 'deep' ? "Pencarian Al-Qur'an (+Tafsir), Hadits Shahih/Hasan, Rumaysho & Almanhaj" : 'Pencarian 4 Sumber Dalil',
        `Mencari "${summaryKeywords}"...`
    );
    emit('status', {
        phase: 'retrieving',
        message: cleanMode === 'deep'
            ? "Mencari di Al-Qur'an (+Tafsir), Hadits Shahih/Hasan, Rumaysho, & Almanhaj..."
            : `Mencari rujukan: "${summaryKeywords}"...`
    });
    const sources = await retrieveAllSources({ question, plan, mode: cleanMode, enabledSources });
    if (signal && signal.aborted) {
        finishStep(sRetrieve, 'Dihentikan', 'done');
        return { keywords: summaryKeywords, sources, mode: cleanMode, steps: steps.map(({ started_at, ...s }) => s), usage: usageTracker.finalize({ duration_ms: Date.now() - chatStartMs }), content: '', aborted: true, meta: { mode: cleanMode } };
    }
    const tafsirCnt = (sources.quran || []).filter(q => Boolean(q.tafsir_id)).length;
    finishStep(
        sRetrieve,
        `${sources.quran.length} ayat${tafsirCnt > 0 ? ` (+${tafsirCnt} tafsir)` : ''} · ${sources.hadith.length} hadits shahih/hasan · ${sources.rumaysho.length} Rumaysho · ${(sources.almanhaj || []).length} Almanhaj`
    );

    emit('sources', {
        mode: cleanMode,
        keywords: summaryKeywords,
        queries_used: sources.queries_used,
        quran: sources.quran,
        hadith: sources.hadith,
        rumaysho: sources.rumaysho,
        almanhaj: sources.almanhaj || [],
        warnings: sources.warnings
    });

    const sSynth = startStep(
        'synthesize',
        cleanMode === 'deep' ? 'Sintesis Analisis Mendalam' : 'Sintesis Ringkas',
        'Menyusun jawaban terstruktur berbasis dalil...'
    );
    emit('status', {
        phase: 'synthesizing',
        message: cleanMode === 'deep'
            ? 'Menyusun analisis mendalam & kesimpulan dari dalil...'
            : 'Menyusun rangkuman singkat...'
    });
    const result = await streamSynthesis({
        question,
        history,
        sources,
        mode: cleanMode,
        onDelta: (chunk) => emit('delta', { content: chunk }),
        onUsage: (u) => usageTracker.add(u),
        signal
    });
    finishStep(sSynth, result.aborted ? 'Dihentikan pengguna' : `${result.model} · ${result.gatewayName}`);

    const cleanSteps = steps.map(({ started_at, ...s }) => s);
    const usage = usageTracker.finalize({
        duration_ms: Date.now() - chatStartMs,
        fallbackInputChars: result.inputChars,
        fallbackOutputChars: result.fullText.length
    });

    return {
        keywords: summaryKeywords,
        sources,
        mode: cleanMode,
        steps: cleanSteps,
        usage,
        content: result.fullText,
        aborted: Boolean(result.aborted),
        meta: {
            gateway: result.gatewayName,
            model: result.model,
            mode: cleanMode
        }
    };
}

module.exports = {
    runKaidahChat,
    planResearch
};
