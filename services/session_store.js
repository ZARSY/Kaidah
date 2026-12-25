'use strict';

const fs = require('fs');
const path = require('path');

function safeSessionFileId(id) {
    const clean = String(id || '').replace(/[^a-zA-Z0-9_-]/g, '');
    return clean || null;
}

function computeSessionChecksum(s) {
    if (!s || !s.id) return '';
    const msgs = Array.isArray(s.messages) ? s.messages : [];
    const lastLen = msgs.length > 0 && msgs[msgs.length - 1]?.content ? String(msgs[msgs.length - 1].content).length : 0;
    return `${s.updated_at || ''}|${msgs.length}|${s.title || ''}|${s.model || ''}|${s.user_id || ''}|${s.agy_conversation_id || ''}|${lastLen}`;
}

function buildIndexMetadata(sessions) {
    return (Array.isArray(sessions) ? sessions : []).filter(s => s && s.id).map(s => ({
        id: s.id,
        user_id: s.user_id || null,
        device_id: s.device_id || null,
        model: s.model || 'ag/gemini-4-hydrogen-medium',
        agy_conversation_id: s.agy_conversation_id || null,
        title: s.title || 'Obrolan Baru',
        created_at: s.created_at || null,
        updated_at: s.updated_at || null,
        message_count: Array.isArray(s.messages) ? s.messages.length : 0
    }));
}

async function writeJsonAtomicAsync(targetPath, dataObj) {
    const tmp = `${targetPath}.tmp_${process.pid}_${Date.now()}`;
    await fs.promises.writeFile(tmp, JSON.stringify(dataObj), 'utf8');
    await fs.promises.rename(tmp, targetPath);
    try { await fs.promises.chmod(targetPath, 0o666); } catch (_) {}
}

function writeJsonAtomicSync(targetPath, dataObj) {
    const tmp = `${targetPath}.tmp_${process.pid}`;
    fs.writeFileSync(tmp, JSON.stringify(dataObj), 'utf8');
    fs.renameSync(tmp, targetPath);
    try { fs.chmodSync(targetPath, 0o666); } catch (_) {}
}

function createSessionStore({ dataDir, legacySessionsFile } = {}) {
    const sessionsDir = path.join(dataDir, 'sessions');
    const indexFile = path.join(dataDir, 'sessions_index.json');
    const sessionChecksums = new Map();
    let saveTimer = null;
    let writeChain = Promise.resolve();

    function ensureDirSync() {
        if (!fs.existsSync(sessionsDir)) {
            fs.mkdirSync(sessionsDir, { recursive: true });
        }
    }

    function readSessions() {
        ensureDirSync();
        const existingFiles = fs.readdirSync(sessionsDir).filter(f => f.endsWith('.json') && !f.includes('.tmp_'));

        // Migrasi otomatis satu kali dari sessions.json lama jika folder data/sessions/ masih kosong
        if (existingFiles.length === 0 && legacySessionsFile && fs.existsSync(legacySessionsFile)) {
            try {
                const rawLegacy = fs.readFileSync(legacySessionsFile, 'utf8');
                const parsed = JSON.parse(rawLegacy);
                if (Array.isArray(parsed) && parsed.length > 0) {
                    for (const sess of parsed) {
                        const safeId = safeSessionFileId(sess?.id);
                        if (!safeId) continue;
                        if (Array.isArray(sess.messages) && sess.messages.length > 150) {
                            sess.messages = sess.messages.slice(-150);
                        }
                        writeJsonAtomicSync(path.join(sessionsDir, `${safeId}.json`), sess);
                        sessionChecksums.set(safeId, computeSessionChecksum(sess));
                    }
                    writeJsonAtomicSync(indexFile, buildIndexMetadata(parsed));
                    console.log(`[SessionStore] Migrasi sukses: ${sessionChecksums.size} sesi dipindah ke penyimpanan per-sesi atomik (${sessionsDir}).`);
                    return parsed.sort((a, b) => String(b.updated_at || '').localeCompare(String(a.updated_at || '')));
                }
            } catch (errMig) {
                console.warn('[SessionStore Migration Warning]', errMig.message);
            }
        }

        const loaded = [];
        for (const file of existingFiles) {
            try {
                const sess = JSON.parse(fs.readFileSync(path.join(sessionsDir, file), 'utf8'));
                if (sess && sess.id) {
                    const safeId = safeSessionFileId(sess.id);
                    if (safeId) sessionChecksums.set(safeId, computeSessionChecksum(sess));
                    loaded.push(sess);
                }
            } catch (_) {}
        }
        loaded.sort((a, b) => String(b.updated_at || '').localeCompare(String(a.updated_at || '')));
        return loaded;
    }

    async function flushNow(allSessions) {
        ensureDirSync();
        const list = Array.isArray(allSessions) ? allSessions : [];
        const activeIds = new Set();
        let anyChanged = false;

        for (const sess of list) {
            const safeId = safeSessionFileId(sess?.id);
            if (!safeId) continue;
            activeIds.add(safeId);
            if (Array.isArray(sess.messages) && sess.messages.length > 150) {
                sess.messages = sess.messages.slice(-150);
            }
            const nextSum = computeSessionChecksum(sess);
            if (sessionChecksums.get(safeId) !== nextSum) {
                await writeJsonAtomicAsync(path.join(sessionsDir, `${safeId}.json`), sess);
                sessionChecksums.set(safeId, nextSum);
                anyChanged = true;
            }
        }

        for (const trackedId of Array.from(sessionChecksums.keys())) {
            if (!activeIds.has(trackedId)) {
                const fp = path.join(sessionsDir, `${trackedId}.json`);
                try { if (fs.existsSync(fp)) await fs.promises.unlink(fp); } catch (_) {}
                sessionChecksums.delete(trackedId);
                anyChanged = true;
            }
        }

        if (anyChanged || !fs.existsSync(indexFile)) {
            await writeJsonAtomicAsync(indexFile, buildIndexMetadata(list));
        }
        return anyChanged;
    }

    function saveSessions(sessionsSnapshot) {
        if (saveTimer) clearTimeout(saveTimer);
        saveTimer = setTimeout(() => {
            writeChain = writeChain
                .then(() => flushNow(sessionsSnapshot))
                .catch(err => console.error('[SessionStore Async Save Error]', err.message));
        }, 400);
        if (typeof saveTimer.unref === 'function') saveTimer.unref();
    }

    function deleteSessionFile(sessionId) {
        const safeId = safeSessionFileId(sessionId);
        if (!safeId) return false;
        sessionChecksums.delete(safeId);
        const fp = path.join(sessionsDir, `${safeId}.json`);
        try {
            if (fs.existsSync(fp)) {
                fs.unlinkSync(fp);
                return true;
            }
        } catch (_) {}
        return false;
    }

    return {
        readSessions,
        saveSessions,
        flushNow,
        deleteSessionFile
    };
}

module.exports = {
    safeSessionFileId,
    createSessionStore
};
