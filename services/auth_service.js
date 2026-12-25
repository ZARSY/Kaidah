'use strict';

const crypto = require('crypto');
const { getDb } = require('./kaidah_db');

const SESSION_COOKIE_NAME = 'kaidah_token';
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

function hashPassword(password) {
    const salt = crypto.randomBytes(16).toString('hex');
    const derived = crypto.scryptSync(String(password), salt, 64).toString('hex');
    return `${salt}:${derived}`;
}

function verifyPassword(password, storedHash) {
    if (!storedHash || typeof storedHash !== 'string' || !storedHash.includes(':')) return false;
    const [salt, keyHex] = storedHash.split(':');
    if (!salt || !keyHex) return false;
    try {
        const keyBuf = Buffer.from(keyHex, 'hex');
        const derived = crypto.scryptSync(String(password), salt, 64);
        if (keyBuf.length !== derived.length) return false;
        return crypto.timingSafeEqual(keyBuf, derived);
    } catch (_) {
        return false;
    }
}

function hashToken(rawToken) {
    return crypto.createHash('sha256').update(String(rawToken || '')).digest('hex');
}

function sanitizeUser(row) {
    if (!row) return null;
    return {
        id: row.id,
        username: row.username,
        display_name: row.display_name,
        role: row.role,
        is_active: Boolean(row.is_active),
        created_at: row.created_at,
        updated_at: row.updated_at,
        last_login_at: row.last_login_at || null
    };
}

function seedDefaultUsers() {
    const db = getDb();
    const count = db.prepare('SELECT COUNT(*) AS cnt FROM users').get().cnt;
    if (count > 0) return;

    const now = new Date().toISOString();
    const adminUser = (process.env.SEED_ADMIN_USER || 'admin').trim().toLowerCase();
    const adminPass = process.env.SEED_ADMIN_PASS || 'admin123';
    const stdUser = (process.env.SEED_STD_USER || 'user').trim().toLowerCase();
    const stdPass = process.env.SEED_STD_PASS || 'user123';

    const insert = db.prepare(`
        INSERT INTO users (username, display_name, password_hash, role, is_active, created_at, updated_at)
        VALUES (?, ?, ?, ?, 1, ?, ?)
    `);

    const tx = db.transaction(() => {
        insert.run(adminUser, 'Administrator', hashPassword(adminPass), 'admin', now, now);
        insert.run(stdUser, 'Pengguna Standar', hashPassword(stdPass), 'standard', now, now);
    });
    tx();
    console.log(`[Auth] Akun awal dibuat: "${adminUser}" (admin) dan "${stdUser}" (standard).`);
}

function cleanExpiredSessions() {
    const db = getDb();
    db.prepare('DELETE FROM auth_sessions WHERE expires_at <= ?').run(new Date().toISOString());
}

function login(username, password) {
    const db = getDb();
    cleanExpiredSessions();
    const cleanUser = String(username || '').trim().toLowerCase();
    if (!cleanUser || !password) {
        return { ok: false, error: 'Username dan password wajib diisi.' };
    }

    const row = db.prepare('SELECT * FROM users WHERE username = ?').get(cleanUser);
    if (!row || !row.is_active) {
        return { ok: false, error: 'Username atau password salah.' };
    }
    if (!verifyPassword(password, row.password_hash)) {
        return { ok: false, error: 'Username atau password salah.' };
    }

    const now = new Date();
    const expires = new Date(now.getTime() + SESSION_TTL_MS);
    const rawToken = crypto.randomBytes(32).toString('hex');
    const tokenHash = hashToken(rawToken);

    db.prepare('INSERT INTO auth_sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)')
        .run(tokenHash, row.id, expires.toISOString(), now.toISOString());
    db.prepare('UPDATE users SET last_login_at = ?, updated_at = ? WHERE id = ?')
        .run(now.toISOString(), now.toISOString(), row.id);

    row.last_login_at = now.toISOString();
    return {
        ok: true,
        token: rawToken,
        expires_at: expires.toISOString(),
        user: sanitizeUser(row)
    };
}

function verifyToken(rawToken) {
    if (!rawToken) return null;
    const db = getDb();
    const tokenHash = hashToken(rawToken);
    const nowIso = new Date().toISOString();
    const row = db.prepare(`
        SELECT u.*
        FROM auth_sessions s
        JOIN users u ON u.id = s.user_id
        WHERE s.token_hash = ? AND s.expires_at > ? AND u.is_active = 1
    `).get(tokenHash, nowIso);
    return row ? sanitizeUser(row) : null;
}

function logout(rawToken) {
    if (!rawToken) return;
    const db = getDb();
    db.prepare('DELETE FROM auth_sessions WHERE token_hash = ?').run(hashToken(rawToken));
}

function parseCookies(cookieHeader) {
    const out = {};
    if (!cookieHeader || typeof cookieHeader !== 'string') return out;
    const parts = cookieHeader.split(';');
    for (const part of parts) {
        const idx = part.indexOf('=');
        if (idx === -1) continue;
        const k = part.slice(0, idx).trim();
        const v = part.slice(idx + 1).trim();
        if (k) out[k] = decodeURIComponent(v);
    }
    return out;
}

function extractTokenFromReq(req) {
    const cookies = parseCookies(req.headers.cookie || '');
    if (cookies[SESSION_COOKIE_NAME]) return cookies[SESSION_COOKIE_NAME];
    const authHeader = req.headers.authorization || '';
    if (authHeader.startsWith('Bearer ')) {
        return authHeader.slice(7).trim();
    }
    return null;
}

function requireAuth(req, res, next) {
    const token = extractTokenFromReq(req);
    const user = verifyToken(token);
    if (!user) {
        return res.status(401).json({ ok: false, error: 'Sesi berakhir. Silakan login kembali.' });
    }
    req.user = user;
    req.authToken = token;
    next();
}

function requireAdmin(req, res, next) {
    if (!req.user || req.user.role !== 'admin') {
        return res.status(403).json({ ok: false, error: 'Akses khusus Administrator.' });
    }
    next();
}

function listUsers() {
    const db = getDb();
    return db.prepare('SELECT * FROM users ORDER BY id ASC').all().map(sanitizeUser);
}

function createUser({ username, display_name, password, role }) {
    const db = getDb();
    const cleanUser = String(username || '').trim().toLowerCase().replace(/[^a-z0-9_.-]/g, '');
    const cleanName = String(display_name || cleanUser).trim().slice(0, 80);
    const cleanRole = role === 'admin' ? 'admin' : 'standard';

    if (!cleanUser || cleanUser.length < 3) {
        return { ok: false, error: 'Username minimal 3 karakter (huruf, angka, titik, underscore, atau strip).' };
    }
    if (!password || String(password).length < 6) {
        return { ok: false, error: 'Password minimal 6 karakter.' };
    }

    const exists = db.prepare('SELECT id FROM users WHERE username = ?').get(cleanUser);
    if (exists) {
        return { ok: false, error: 'Username sudah digunakan.' };
    }

    const now = new Date().toISOString();
    const info = db.prepare(`
        INSERT INTO users (username, display_name, password_hash, role, is_active, created_at, updated_at)
        VALUES (?, ?, ?, ?, 1, ?, ?)
    `).run(cleanUser, cleanName || cleanUser, hashPassword(password), cleanRole, now, now);

    const created = db.prepare('SELECT * FROM users WHERE id = ?').get(info.lastInsertRowid);
    return { ok: true, user: sanitizeUser(created) };
}

function updateUser(targetId, { display_name, role, is_active, password }, actorId) {
    const db = getDb();
    const id = Number(targetId);
    const existing = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
    if (!existing) {
        return { ok: false, error: 'Pengguna tidak ditemukan.' };
    }

    const nextName = display_name !== undefined ? String(display_name).trim().slice(0, 80) : existing.display_name;
    const nextRole = (role === 'admin' || role === 'standard') ? role : existing.role;
    const nextActive = is_active !== undefined ? (is_active ? 1 : 0) : existing.is_active;

    if (id === Number(actorId) && (!nextActive || nextRole !== 'admin')) {
        return { ok: false, error: 'Tidak dapat menonaktifkan atau menurunkan peran akun Anda sendiri.' };
    }

    if (existing.role === 'admin' && (nextRole !== 'admin' || !nextActive)) {
        const otherAdmins = db.prepare("SELECT COUNT(*) AS cnt FROM users WHERE role = 'admin' AND is_active = 1 AND id != ?").get(id).cnt;
        if (otherAdmins === 0) {
            return { ok: false, error: 'Minimal harus ada 1 akun Administrator aktif.' };
        }
    }

    let nextHash = existing.password_hash;
    if (password !== undefined && String(password).length > 0) {
        if (String(password).length < 6) {
            return { ok: false, error: 'Password baru minimal 6 karakter.' };
        }
        nextHash = hashPassword(password);
    }

    const now = new Date().toISOString();
    db.prepare(`
        UPDATE users
        SET display_name = ?, role = ?, is_active = ?, password_hash = ?, updated_at = ?
        WHERE id = ?
    `).run(nextName || existing.display_name, nextRole, nextActive, nextHash, now, id);

    if (!nextActive) {
        db.prepare('DELETE FROM auth_sessions WHERE user_id = ?').run(id);
    }

    const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
    return { ok: true, user: sanitizeUser(updated) };
}

function deleteUser(targetId, actorId) {
    const db = getDb();
    const id = Number(targetId);
    if (id === Number(actorId)) {
        return { ok: false, error: 'Tidak dapat menghapus akun yang sedang Anda gunakan.' };
    }
    const existing = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
    if (!existing) {
        return { ok: false, error: 'Pengguna tidak ditemukan.' };
    }
    if (existing.role === 'admin') {
        const otherAdmins = db.prepare("SELECT COUNT(*) AS cnt FROM users WHERE role = 'admin' AND is_active = 1 AND id != ?").get(id).cnt;
        if (otherAdmins === 0) {
            return { ok: false, error: 'Minimal harus ada 1 akun Administrator aktif.' };
        }
    }
    db.prepare('DELETE FROM users WHERE id = ?').run(id);
    return { ok: true };
}

function changeOwnPassword(userId, oldPassword, newPassword) {
    const db = getDb();
    if (!newPassword || String(newPassword).length < 6) {
        return { ok: false, error: 'Password baru minimal 6 karakter.' };
    }
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(Number(userId));
    if (!user) return { ok: false, error: 'Pengguna tidak ditemukan.' };
    if (!verifyPassword(oldPassword, user.password_hash)) {
        return { ok: false, error: 'Password lama tidak sesuai.' };
    }
    db.prepare('UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?')
        .run(hashPassword(newPassword), new Date().toISOString(), user.id);
    return { ok: true };
}

module.exports = {
    SESSION_COOKIE_NAME,
    SESSION_TTL_MS,
    seedDefaultUsers,
    login,
    verifyToken,
    logout,
    parseCookies,
    extractTokenFromReq,
    requireAuth,
    requireAdmin,
    listUsers,
    createUser,
    updateUser,
    deleteUser,
    changeOwnPassword
};
