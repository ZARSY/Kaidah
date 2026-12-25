'use strict';

const fs = require('fs');
const path = require('path');
const express = require('express');
const compression = require('compression');
const cors = require('cors');

const { getDb, getAppConfig, setAppConfig } = require('./services/kaidah_db');
const auth = require('./services/auth_service');
const llmGateway = require('./services/llm_gateway');
const { createSessionStore } = require('./services/session_store');
const { runSync, startBackgroundSyncIfNeeded, getSyncStatus } = require('./services/source_sync');
const { runKaidahChat } = require('./services/kaidah_orchestrator');

const PORT = Number(process.env.PORT || 9000);
const DATA_DIR = path.join(__dirname, 'data');
const PUBLIC_DIR = path.join(__dirname, 'public');

// Initialize SQLite schema and seed default admin & standard users
getDb();
auth.seedDefaultUsers();

const sessionStore = createSessionStore({ dataDir: DATA_DIR });
let chatSessions = sessionStore.readSessions();

const app = express();
app.disable('x-powered-by');
app.use(compression());
app.use(cors());
app.use(express.json({ limit: '2mb' }));

function setSessionCookie(res, token) {
    const maxAgeSec = Math.floor(auth.SESSION_TTL_MS / 1000);
    res.setHeader(
        'Set-Cookie',
        `${auth.SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSec}`
    );
}

function clearSessionCookie(res) {
    res.setHeader(
        'Set-Cookie',
        `${auth.SESSION_COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`
    );
}

function generateSessionId() {
    return `chat_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

function summarizeTitle(text) {
    const clean = String(text || '').replace(/\s+/g, ' ').trim();
    if (!clean) return 'Obrolan Baru';
    return clean.length > 52 ? `${clean.slice(0, 52)}…` : clean;
}

function getUserSession(sessionId, userId) {
    return chatSessions.find(s => s && s.id === sessionId && Number(s.user_id) === Number(userId)) || null;
}

// Public assets & login page
app.use('/vendor', express.static(path.join(PUBLIC_DIR, 'vendor'), { maxAge: '7d' }));
app.use('/img', express.static(path.join(PUBLIC_DIR, 'img'), { maxAge: '7d' }));
app.use('/css', express.static(path.join(PUBLIC_DIR, 'css')));
app.use('/js', express.static(path.join(PUBLIC_DIR, 'js')));

function isMobileRequest(req) {
    const ua = String(req.headers['user-agent'] || '');
    return /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini|Mobile/i.test(ua);
}

app.get('/login.html', (req, res) => {
    const token = auth.extractTokenFromReq(req);
    if (auth.verifyToken(token)) {
        return res.redirect('/');
    }
    return res.sendFile(path.join(PUBLIC_DIR, 'login.html'));
});

app.get('/', (req, res) => {
    const token = auth.extractTokenFromReq(req);
    if (!auth.verifyToken(token)) {
        return res.redirect('/login.html');
    }
    return res.sendFile(path.join(PUBLIC_DIR, isMobileRequest(req) ? 'mobile.html' : 'index.html'));
});

app.get(['/m', '/hpsaja'], (req, res) => {
    const token = auth.extractTokenFromReq(req);
    if (!auth.verifyToken(token)) {
        return res.redirect('/login.html?next=/m');
    }
    return res.sendFile(path.join(PUBLIC_DIR, 'mobile.html'));
});

app.get('/desktop', (req, res) => {
    const token = auth.extractTokenFromReq(req);
    if (!auth.verifyToken(token)) {
        return res.redirect('/login.html?next=/desktop');
    }
    return res.sendFile(path.join(PUBLIC_DIR, 'index.html'));
});

// Auth endpoints
app.post('/api/login', (req, res) => {
    const { username, password } = req.body || {};
    const result = auth.login(username, password);
    if (!result.ok) {
        return res.status(401).json(result);
    }
    setSessionCookie(res, result.token);
    return res.json({ ok: true, user: result.user });
});

app.post('/api/logout', (req, res) => {
    const token = auth.extractTokenFromReq(req);
    auth.logout(token);
    clearSessionCookie(res);
    return res.json({ ok: true });
});

app.get('/api/me', auth.requireAuth, (req, res) => {
    return res.json({ ok: true, user: req.user });
});

app.post('/api/me/password', auth.requireAuth, (req, res) => {
    const { old_password, new_password } = req.body || {};
    const result = auth.changeOwnPassword(req.user.id, old_password, new_password);
    if (!result.ok) return res.status(400).json(result);
    return res.json({ ok: true, message: 'Password berhasil diperbarui.' });
});

// Source index status (read-only for authenticated users)
app.get('/api/sources/status', auth.requireAuth, (req, res) => {
    return res.json({ ok: true, status: getSyncStatus() });
});

// Chat session endpoints (scoped to logged-in user)
app.get('/api/sessions', auth.requireAuth, (req, res) => {
    const list = chatSessions
        .filter(s => s && Number(s.user_id) === Number(req.user.id))
        .sort((a, b) => String(b.updated_at || '').localeCompare(String(a.updated_at || '')))
        .map(s => ({
            id: s.id,
            title: s.title || 'Obrolan Baru',
            created_at: s.created_at,
            updated_at: s.updated_at,
            message_count: Array.isArray(s.messages) ? s.messages.length : 0
        }));
    return res.json({ ok: true, sessions: list });
});

app.post('/api/sessions', auth.requireAuth, (req, res) => {
    const now = new Date().toISOString();
    const newSession = {
        id: generateSessionId(),
        user_id: req.user.id,
        title: String(req.body?.title || 'Obrolan Baru').slice(0, 80),
        created_at: now,
        updated_at: now,
        messages: []
    };
    chatSessions.unshift(newSession);
    sessionStore.saveSessions(chatSessions);
    return res.json({ ok: true, session: newSession });
});

app.get('/api/sessions/:id', auth.requireAuth, (req, res) => {
    const sess = getUserSession(req.params.id, req.user.id);
    if (!sess) return res.status(404).json({ ok: false, error: 'Sesi obrolan tidak ditemukan.' });
    return res.json({ ok: true, session: sess });
});

app.delete('/api/sessions/:id', auth.requireAuth, (req, res) => {
    const idx = chatSessions.findIndex(s => s && s.id === req.params.id && Number(s.user_id) === Number(req.user.id));
    if (idx === -1) return res.status(404).json({ ok: false, error: 'Sesi obrolan tidak ditemukan.' });
    chatSessions.splice(idx, 1);
    sessionStore.saveSessions(chatSessions);
    return res.json({ ok: true });
});

// In-memory registry of active background chat generation jobs (sessionId -> job)
const activeJobs = new Map();
const JOB_TTL_MS = 5 * 60 * 1000;
const SSE_HEARTBEAT_MS = 15000;

function writeSse(res, event, payload) {
    if (!res || res.writableEnded || res.destroyed) return false;
    try {
        res.write(`event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`);
        return true;
    } catch (_) {
        return false;
    }
}

function attachSseSubscriber(job, res) {
    job.subscribers.add(res);
    const heartbeat = setInterval(() => {
        if (res.writableEnded || res.destroyed) {
            clearInterval(heartbeat);
            job.subscribers.delete(res);
            return;
        }
        try { res.write(': ping\n\n'); } catch (_) {
            clearInterval(heartbeat);
            job.subscribers.delete(res);
        }
    }, SSE_HEARTBEAT_MS);
    if (typeof heartbeat.unref === 'function') heartbeat.unref();

    res.on('close', () => {
        clearInterval(heartbeat);
        job.subscribers.delete(res);
    });
}

function broadcastJobEvent(job, event, payload) {
    for (const sub of Array.from(job.subscribers)) {
        if (!writeSse(sub, event, payload)) {
            job.subscribers.delete(sub);
        }
    }
}

function endJobSubscribers(job) {
    for (const sub of Array.from(job.subscribers)) {
        try { if (!sub.writableEnded) sub.end(); } catch (_) {}
        job.subscribers.delete(sub);
    }
}

// Streaming chat endpoint (SSE) with background continuation
app.post('/api/chat/stream', auth.requireAuth, async (req, res) => {
    const question = String(req.body?.message || '').trim();
    const requestedSessionId = req.body?.session_id ? String(req.body.session_id) : null;
    const mode = req.body?.mode === 'fast' ? 'fast' : 'deep';
    const enabledSources = (req.body?.sources && typeof req.body.sources === 'object')
        ? {
            quran: req.body.sources.quran !== false,
            hadith: req.body.sources.hadith !== false,
            rumaysho: req.body.sources.rumaysho !== false,
            almanhaj: req.body.sources.almanhaj !== false
        }
        : { quran: true, hadith: true, rumaysho: true, almanhaj: true };

    if (!question) {
        return res.status(400).json({ ok: false, error: 'Pertanyaan tidak boleh kosong.' });
    }
    if (!enabledSources.quran && !enabledSources.hadith && !enabledSources.rumaysho && !enabledSources.almanhaj) {
        return res.status(400).json({ ok: false, error: 'Aktifkan minimal satu sumber rujukan.' });
    }

    let session = requestedSessionId ? getUserSession(requestedSessionId, req.user.id) : null;
    const now = new Date().toISOString();
    if (!session) {
        session = {
            id: generateSessionId(),
            user_id: req.user.id,
            title: summarizeTitle(question),
            created_at: now,
            updated_at: now,
            messages: []
        };
        chatSessions.unshift(session);
    }

    const prevJob = activeJobs.get(session.id);
    if (prevJob && !prevJob.done) {
        prevJob.aborted = true;
        prevJob.abortCtrl.abort();
        endJobSubscribers(prevJob);
    }

    const replaceFromIndex = req.body?.replace_from_index;
    if (Number.isInteger(replaceFromIndex) && replaceFromIndex >= 0 && replaceFromIndex < session.messages.length) {
        session.messages = session.messages.slice(0, replaceFromIndex);
    }

    const historySnapshot = Array.isArray(session.messages) ? [...session.messages] : [];
    const userMsgIndex = session.messages.length;
    session.messages.push({
        role: 'user',
        content: question,
        created_at: now
    });
    if (session.messages.length === 1 || session.title === 'Obrolan Baru') {
        session.title = summarizeTitle(question);
    }
    session.updated_at = now;
    sessionStore.saveSessions(chatSessions);

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    if (typeof res.flushHeaders === 'function') res.flushHeaders();

    const job = {
        sessionId: session.id,
        userId: req.user.id,
        title: session.title,
        userMsgIndex,
        status: 'Menyiapkan pencarian...',
        steps: [],
        sources: null,
        content: '',
        usage: null,
        meta: null,
        done: false,
        aborted: false,
        error: null,
        abortCtrl: new AbortController(),
        subscribers: new Set()
    };
    activeJobs.set(session.id, job);
    attachSseSubscriber(job, res);

    const emit = (event, payload) => {
        if (event === 'status') {
            job.status = payload.message || '';
        } else if (event === 'step' && Array.isArray(payload.steps)) {
            job.steps = payload.steps;
        } else if (event === 'sources') {
            job.sources = payload;
        } else if (event === 'delta') {
            job.content += payload.content || '';
            job.status = '';
        }
        broadcastJobEvent(job, event, payload);
    };

    emit('session', { id: session.id, title: session.title, user_msg_index: userMsgIndex });

    try {
        const result = await runKaidahChat({
            question,
            history: historySnapshot,
            enabledSources,
            mode,
            signal: job.abortCtrl.signal,
            emit
        });

        if (result.content && result.content.trim()) {
            const assistantMsg = {
                role: 'assistant',
                content: result.content,
                sources: result.sources,
                keywords: result.keywords,
                mode: result.mode,
                steps: result.steps,
                usage: result.usage,
                meta: result.meta,
                aborted: Boolean(result.aborted || job.aborted),
                created_at: new Date().toISOString()
            };
            session.messages.push(assistantMsg);
            session.updated_at = assistantMsg.created_at;
            sessionStore.saveSessions(chatSessions);
            job.content = result.content;
            job.steps = Array.isArray(result.steps) ? result.steps : job.steps;
            job.usage = result.usage || null;
            job.meta = result.meta || null;
        }

        job.done = true;
        job.status = '';
        if (!result.aborted && !job.aborted) {
            broadcastJobEvent(job, 'done', {
                session_id: session.id,
                title: session.title,
                steps: job.steps,
                usage: job.usage,
                meta: job.meta
            });
        }
    } catch (err) {
        job.done = true;
        job.status = '';
        if (!job.abortCtrl.signal.aborted) {
            console.error('[Chat Stream Error]', err.message);
            job.error = `Maaf, terjadi kendala saat memproses jawaban: ${err.message}`;
            broadcastJobEvent(job, 'error', { message: job.error });
        }
    } finally {
        endJobSubscribers(job);
        const timer = setTimeout(() => {
            if (activeJobs.get(session.id) === job) {
                activeJobs.delete(session.id);
            }
        }, JOB_TTL_MS);
        if (typeof timer.unref === 'function') timer.unref();
    }
});

// Resume an in-progress or recently completed SSE response from character offset
app.get('/api/chat/resume', auth.requireAuth, (req, res) => {
    const sessionId = String(req.query?.session_id || '').trim();
    const rawOffset = parseInt(req.query?.offset, 10);
    const offset = Number.isInteger(rawOffset) && rawOffset >= 0 ? rawOffset : 0;

    if (!sessionId) {
        return res.status(400).json({ ok: false, error: 'session_id wajib diisi.' });
    }
    const session = getUserSession(sessionId, req.user.id);
    if (!session) {
        return res.status(404).json({ ok: false, error: 'Sesi obrolan tidak ditemukan.' });
    }

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    if (typeof res.flushHeaders === 'function') res.flushHeaders();

    const job = activeJobs.get(sessionId);
    if (job && Number(job.userId) === Number(req.user.id)) {
        writeSse(res, 'session', { id: job.sessionId, title: job.title, user_msg_index: job.userMsgIndex });
        if (job.status) writeSse(res, 'status', { message: job.status });
        if (Array.isArray(job.steps) && job.steps.length > 0) writeSse(res, 'step', { steps: job.steps });
        if (job.sources) writeSse(res, 'sources', job.sources);
        if (offset < job.content.length) {
            writeSse(res, 'delta', { content: job.content.slice(offset) });
        }
        if (job.done) {
            if (job.error) {
                writeSse(res, 'error', { message: job.error });
            } else {
                writeSse(res, 'done', {
                    session_id: job.sessionId,
                    title: job.title,
                    steps: job.steps,
                    usage: job.usage,
                    meta: job.meta
                });
            }
            return res.end();
        }
        attachSseSubscriber(job, res);
        return;
    }

    const lastMsg = Array.isArray(session.messages) && session.messages.length > 0
        ? session.messages[session.messages.length - 1]
        : null;
    writeSse(res, 'session', { id: session.id, title: session.title });
    if (lastMsg && lastMsg.role === 'assistant') {
        const content = String(lastMsg.content || '');
        if (Array.isArray(lastMsg.steps) && lastMsg.steps.length > 0) writeSse(res, 'step', { steps: lastMsg.steps });
        if (lastMsg.sources) writeSse(res, 'sources', lastMsg.sources);
        if (offset < content.length) {
            writeSse(res, 'delta', { content: content.slice(offset) });
        }
        writeSse(res, 'done', {
            session_id: session.id,
            title: session.title,
            steps: lastMsg.steps || [],
            usage: lastMsg.usage || null,
            meta: lastMsg.meta || null
        });
    } else {
        writeSse(res, 'done', { session_id: session.id, title: session.title, steps: [], usage: null, meta: null });
    }
    return res.end();
});

// Explicitly abort a running background job when user taps Stop
app.post('/api/chat/stop', auth.requireAuth, (req, res) => {
    const sessionId = String(req.body?.session_id || '').trim();
    if (!sessionId) {
        return res.status(400).json({ ok: false, error: 'session_id wajib diisi.' });
    }
    const job = activeJobs.get(sessionId);
    if (job && Number(job.userId) === Number(req.user.id) && !job.done) {
        job.aborted = true;
        job.abortCtrl.abort();
        endJobSubscribers(job);
    }
    return res.json({ ok: true });
});

// Admin-only endpoints
app.get('/api/admin/users', auth.requireAuth, auth.requireAdmin, (req, res) => {
    return res.json({ ok: true, users: auth.listUsers() });
});

app.post('/api/admin/users', auth.requireAuth, auth.requireAdmin, (req, res) => {
    const result = auth.createUser(req.body || {});
    if (!result.ok) return res.status(400).json(result);
    return res.status(201).json(result);
});

app.patch('/api/admin/users/:id', auth.requireAuth, auth.requireAdmin, (req, res) => {
    const result = auth.updateUser(req.params.id, req.body || {}, req.user.id);
    if (!result.ok) return res.status(400).json(result);
    return res.json(result);
});

app.delete('/api/admin/users/:id', auth.requireAuth, auth.requireAdmin, (req, res) => {
    const result = auth.deleteUser(req.params.id, req.user.id);
    if (!result.ok) return res.status(400).json(result);
    return res.json(result);
});

app.post('/api/admin/sources/sync', auth.requireAuth, auth.requireAdmin, (req, res) => {
    const force = Boolean(req.body?.force);
    const status = getSyncStatus();
    if (status.running) {
        return res.status(409).json({ ok: false, error: 'Sinkronisasi sedang berlangsung.' });
    }
    setImmediate(() => {
        runSync({ force }).catch(err => console.error('[Manual Sync Error]', err.message));
    });
    return res.json({ ok: true, message: 'Sinkronisasi sumber dimulai di latar belakang.' });
});

app.get('/api/admin/gateways', auth.requireAuth, auth.requireAdmin, (req, res) => {
    const cfg = llmGateway.getMaskedGatewayConfig();
    return res.json({ ok: true, config: cfg, presets: llmGateway.GATEWAY_PRESETS });
});

app.post('/api/admin/gateways', auth.requireAuth, auth.requireAdmin, (req, res) => {
    const result = llmGateway.upsertGateway(req.body || {});
    if (!result.ok) return res.status(400).json(result);
    return res.json({ ok: true, config: llmGateway.getMaskedGatewayConfig(), gateway: result.gateway });
});

app.post('/api/admin/gateways/active', auth.requireAuth, auth.requireAdmin, (req, res) => {
    const id = String(req.body?.id || '').trim();
    const result = llmGateway.setActiveGateway(id);
    if (!result.ok) return res.status(400).json(result);
    return res.json({ ok: true, config: llmGateway.getMaskedGatewayConfig() });
});

app.delete('/api/admin/gateways/:id', auth.requireAuth, auth.requireAdmin, (req, res) => {
    const result = llmGateway.deleteGateway(req.params.id);
    if (!result.ok) return res.status(400).json(result);
    return res.json({ ok: true, config: llmGateway.getMaskedGatewayConfig() });
});

app.post('/api/admin/gateways/probe', auth.requireAuth, auth.requireAdmin, async (req, res) => {
    const result = await llmGateway.probeGateway(req.body || {});
    return res.json(result);
});

// Public app config for dynamic Android APK domain routing
const APK_FILE_PATH = path.join(PUBLIC_DIR, 'download', 'kaidah.apk');

function isValidHttpUrl(raw) {
    const s = String(raw || '').trim();
    if (!s) return false;
    try {
        const u = new URL(s);
        return u.protocol === 'http:' || u.protocol === 'https:';
    } catch (_) {
        return false;
    }
}

app.get('/api/app-config', (req, res) => {
    let apkAvailable = false;
    let apkSizeBytes = 0;
    try {
        if (fs.existsSync(APK_FILE_PATH)) {
            const st = fs.statSync(APK_FILE_PATH);
            apkAvailable = st.isFile() && st.size > 0;
            apkSizeBytes = st.size;
        }
    } catch (_) {}
    return res.json({
        ok: true,
        ...getAppConfig(),
        apk_available: apkAvailable,
        apk_size_bytes: apkSizeBytes
    });
});

app.get('/download/kaidah.apk', (req, res) => {
    if (!fs.existsSync(APK_FILE_PATH)) {
        return res.status(404).json({ ok: false, error: 'File APK belum tersedia.' });
    }
    res.setHeader('Content-Type', 'application/vnd.android.package-archive');
    const ver = getAppConfig().app_version || '2.2.0';
    res.setHeader('Content-Disposition', `attachment; filename="kaidah-v${ver}.apk"`);
    return res.sendFile(APK_FILE_PATH);
});

app.post('/api/admin/app-config', auth.requireAuth, auth.requireAdmin, (req, res) => {
    const serverUrl = String(req.body?.server_url || '').trim().replace(/\/+$/, '');
    const fallbackUrl = String(req.body?.fallback_url || '').trim().replace(/\/+$/, '');
    if (!isValidHttpUrl(serverUrl)) {
        return res.status(400).json({ ok: false, error: 'URL domain utama wajib diawali http:// atau https:// dan valid.' });
    }
    if (fallbackUrl && !isValidHttpUrl(fallbackUrl)) {
        return res.status(400).json({ ok: false, error: 'URL cadangan harus kosong atau diawali http:// / https://.' });
    }
    const config = setAppConfig({ server_url: serverUrl, fallback_url: fallbackUrl });
    return res.json({ ok: true, config, message: 'Pengaturan domain aplikasi berhasil disimpan.' });
});

// Fallback route
app.get('/api/health', (req, res) => {
    return res.json({ ok: true, service: 'kaidah-web' });
});

app.use((req, res) => {
    if (req.path.startsWith('/api/')) {
        return res.status(404).json({ ok: false, error: 'Endpoint tidak ditemukan.' });
    }
    return res.redirect('/');
});

app.listen(PORT, '0.0.0.0', () => {
    console.log(`[Kaidah] Server berjalan di http://0.0.0.0:${PORT}`);
    startBackgroundSyncIfNeeded();
});

process.on('SIGTERM', async () => {
    try { await sessionStore.flushNow(chatSessions); } catch (_) {}
    process.exit(0);
});
