'use strict';

const fs = require('fs');
const path = require('path');

const DATA_DIR = path.join(__dirname, '../data');
const GATEWAY_CONFIG_FILE = path.join(DATA_DIR, 'llm_gateways.json');
const PROFILES_DIR = path.join(DATA_DIR, 'profiles');

const DEFAULT_ROUTER_URL = (process.env.LLM_GATEWAY_URL || process.env.ROUTER_URL || 'http://hermes-9router:20128/v1').replace(/\/+$/, '');
const DEFAULT_ROUTER_KEY = process.env.LLM_GATEWAY_KEY || process.env.ROUTER_KEY || 'sk-ce16cdd43e11a96c-qks1ly-48a3c759';

const GATEWAY_PRESETS = [
    {
        type: '9router',
        label: '9Router Gateway',
        base_url: DEFAULT_ROUTER_URL,
        auth_mode: 'apikey',
        models: {
            low: 'ag/gemini-4-hydrogen-low',
            medium: 'ag/gemini-4-hydrogen-medium',
            high: 'ag/gemini-4-hydrogen-high'
        },
        hint: 'Gateway 9Router lokal Docker (port 20128).'
    },
    {
        type: 'gemini-api',
        label: 'Google Gemini API (AI Studio)',
        base_url: 'https://generativelanguage.googleapis.com/v1beta/openai',
        auth_mode: 'apikey',
        models: {
            low: 'gemini-2.5-flash',
            medium: 'gemini-2.5-flash',
            high: 'gemini-2.5-pro'
        },
        hint: 'API resmi Google AI Studio (OpenAI-compatible, stabil untuk streaming, vision, & tool calling).'
    },
    {
        type: 'gemini-oauth',
        label: 'Google Gemini OAuth',
        base_url: 'https://generativelanguage.googleapis.com/v1beta/openai',
        auth_mode: 'oauth',
        models: {
            low: 'gemini-2.5-flash',
            medium: 'gemini-2.5-flash',
            high: 'gemini-2.5-pro'
        },
        hint: 'Menggunakan OAuth access_token + refresh_token Google (auto-refresh).'
    },
    {
        type: 'openrouter',
        label: 'OpenRouter',
        base_url: 'https://openrouter.ai/api/v1',
        auth_mode: 'apikey',
        models: {
            low: 'google/gemini-2.5-flash',
            medium: 'google/gemini-2.5-flash',
            high: 'google/gemini-2.5-pro'
        },
        hint: 'Satu API key untuk Gemini, Claude, DeepSeek, Qwen, Kimi, dll.'
    },
    {
        type: 'deepseek',
        label: 'DeepSeek API',
        base_url: 'https://api.deepseek.com/v1',
        auth_mode: 'apikey',
        models: {
            low: 'deepseek-chat',
            medium: 'deepseek-chat',
            high: 'deepseek-reasoner'
        },
        hint: 'API resmi DeepSeek (V3 chat & R1 reasoner).'
    },
    {
        type: 'openai',
        label: 'OpenAI Resmi',
        base_url: 'https://api.openai.com/v1',
        auth_mode: 'apikey',
        models: {
            low: 'gpt-4.1-mini',
            medium: 'gpt-4.1',
            high: 'o4-mini'
        },
        hint: 'API resmi OpenAI.'
    },
    {
        type: 'inferhub',
        label: 'InferHub / Custom OpenAI Link',
        base_url: 'https://api.inferhub.dev/v1',
        auth_mode: 'apikey',
        models: {
            low: 'gpt-4o-mini',
            medium: 'gpt-4o',
            high: 'gpt-4o'
        },
        hint: 'Gunakan https://api.inferhub.dev/v1 untuk InferHub (OpenAI-compatible).'
    },
    {
        type: 'ollama',
        label: 'Ollama Lokal',
        base_url: 'http://host.docker.internal:11434/v1',
        auth_mode: 'none',
        models: {
            low: 'qwen2.5:7b',
            medium: 'qwen2.5:14b',
            high: 'qwen2.5:32b'
        },
        hint: 'Server LLM lokal tanpa API Key.'
    },
    {
        type: 'openai-compatible',
        label: 'Custom OpenAI-Compatible URL',
        base_url: '',
        auth_mode: 'apikey',
        models: {
            low: '',
            medium: '',
            high: ''
        },
        hint: 'Endpoint OpenAI-compatible kustom (Groq, Together, vLLM, dll.).'
    }
];

let _configCache = null;

function createDefaultConfig() {
    return {
        active_gateway_id: 'gw_9router',
        failover_enabled: true,
        gateways: [
            {
                id: 'gw_9router',
                name: '9Router Gateway (Default)',
                type: '9router',
                base_url: DEFAULT_ROUTER_URL,
                auth_mode: 'apikey',
                api_key: DEFAULT_ROUTER_KEY,
                oauth: null,
                models: {
                    low: 'ag/gemini-4-hydrogen-low',
                    medium: 'ag/gemini-4-hydrogen-medium',
                    high: 'ag/gemini-4-hydrogen-high'
                },
                enabled: true,
                priority: 1,
                extra_headers: {},
                updated_at: new Date().toISOString()
            }
        ]
    };
}

function validateBaseUrl(rawUrl) {
    const cleaned = String(rawUrl || '').trim().replace(/\/+$/, '');
    if (!cleaned) {
        return { ok: false, error: 'Base URL wajib diisi.' };
    }
    let parsed;
    try {
        parsed = new URL(cleaned);
    } catch (e) {
        return { ok: false, error: 'Format Base URL tidak valid (harus diawali http:// atau https://).' };
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        return { ok: false, error: 'Protokol Base URL hanya boleh http:// atau https://.' };
    }
    const host = (parsed.hostname || '').toLowerCase();
    if (host === '169.254.169.254' || host === 'metadata.google.internal') {
        return { ok: false, error: 'Alamat host metadata cloud tidak diizinkan.' };
    }
    return { ok: true, url: cleaned };
}

function maskSecret(str) {
    const s = String(str || '').trim();
    if (!s) return '';
    if (s.length <= 8) return '••••••••';
    return s.slice(0, 4) + '••••' + s.slice(-4);
}

function normalizeGatewayEntry(raw, index) {
    const preset = GATEWAY_PRESETS.find(p => p.type === raw.type) || GATEWAY_PRESETS[GATEWAY_PRESETS.length - 1];
    const modelsIn = (raw && typeof raw.models === 'object' && raw.models) ? raw.models : {};
    const medium = String(modelsIn.medium || preset.models.medium || '').trim();
    const low = String(modelsIn.low || medium || preset.models.low || '').trim();
    const high = String(modelsIn.high || medium || preset.models.high || '').trim();

    let oauthObj = null;
    if (raw.auth_mode === 'oauth' || raw.type === 'gemini-oauth') {
        const o = (raw.oauth && typeof raw.oauth === 'object') ? raw.oauth : {};
        oauthObj = {
            access_token: String(o.access_token || '').trim(),
            refresh_token: String(o.refresh_token || '').trim(),
            client_id: String(o.client_id || '').trim(),
            client_secret: String(o.client_secret || '').trim(),
            expires_at: o.expires_at || null,
            email: String(o.email || '').trim()
        };
    }

    return {
        id: String(raw.id || `gw_${Date.now().toString(36)}_${index}`).trim(),
        name: String(raw.name || preset.label).trim().slice(0, 80),
        type: String(raw.type || 'openai-compatible').trim(),
        base_url: String(raw.base_url || preset.base_url || '').trim().replace(/\/+$/, ''),
        auth_mode: (raw.auth_mode === 'oauth' || raw.auth_mode === 'none' || raw.auth_mode === 'apikey')
            ? raw.auth_mode
            : preset.auth_mode,
        api_key: String(raw.api_key || '').trim(),
        oauth: oauthObj,
        models: { low, medium, high },
        enabled: raw.enabled !== false,
        priority: Number.isFinite(Number(raw.priority)) ? Number(raw.priority) : (index + 1),
        extra_headers: (raw.extra_headers && typeof raw.extra_headers === 'object') ? raw.extra_headers : {},
        updated_at: raw.updated_at || new Date().toISOString()
    };
}

function saveGatewayConfig(cfg) {
    const normalized = {
        active_gateway_id: cfg.active_gateway_id || (cfg.gateways[0] ? cfg.gateways[0].id : ''),
        failover_enabled: cfg.failover_enabled !== false,
        gateways: (Array.isArray(cfg.gateways) ? cfg.gateways : []).map((g, i) => normalizeGatewayEntry(g, i))
    };
    if (normalized.gateways.length === 0) {
        const def = createDefaultConfig();
        normalized.gateways = def.gateways;
        normalized.active_gateway_id = def.active_gateway_id;
    }
    if (!normalized.gateways.some(g => g.id === normalized.active_gateway_id)) {
        normalized.active_gateway_id = normalized.gateways[0].id;
    }
    _configCache = normalized;
    try {
        if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
        const tmpFile = GATEWAY_CONFIG_FILE + '.tmp';
        fs.writeFileSync(tmpFile, JSON.stringify(normalized, null, 2), 'utf8');
        fs.renameSync(tmpFile, GATEWAY_CONFIG_FILE);
    } catch (e) {
        console.error('[LLM Gateway Save Error]', e.message);
    }
    return normalized;
}

function getGatewayConfig(forceReload = false) {
    if (_configCache && !forceReload) return _configCache;
    try {
        if (fs.existsSync(GATEWAY_CONFIG_FILE)) {
            const parsed = JSON.parse(fs.readFileSync(GATEWAY_CONFIG_FILE, 'utf8'));
            if (parsed && Array.isArray(parsed.gateways) && parsed.gateways.length > 0) {
                _configCache = {
                    active_gateway_id: parsed.active_gateway_id || parsed.gateways[0].id,
                    failover_enabled: parsed.failover_enabled !== false,
                    gateways: parsed.gateways.map((g, i) => normalizeGatewayEntry(g, i))
                };
                if (!_configCache.gateways.some(g => g.id === _configCache.active_gateway_id)) {
                    _configCache.active_gateway_id = _configCache.gateways[0].id;
                }
                return _configCache;
            }
        }
    } catch (e) {
        console.error('[LLM Gateway Read Error]', e.message);
    }
    return saveGatewayConfig(createDefaultConfig());
}

function listExistingOAuthProfiles() {
    const out = [];
    try {
        const profilesPath = path.join(PROFILES_DIR, 'profiles.json');
        if (!fs.existsSync(profilesPath)) return out;
        const parsed = JSON.parse(fs.readFileSync(profilesPath, 'utf8'));
        const list = Array.isArray(parsed) ? parsed : (Array.isArray(parsed.profiles) ? parsed.profiles : []);
        for (const p of list) {
            if (!p || !p.id) continue;
            const tokPath = path.join(PROFILES_DIR, `token_${p.id}.json`);
            if (fs.existsSync(tokPath)) {
                out.push({
                    id: String(p.id),
                    name: String(p.name || p.email || p.id),
                    email: String(p.email || '')
                });
            }
        }
    } catch (e) { }
    return out;
}

function loadExistingOAuthProfile(profileId) {
    const safeId = String(profileId || '').replace(/[^a-zA-Z0-9_-]/g, '');
    if (!safeId) return null;
    const tokPath = path.join(PROFILES_DIR, `token_${safeId}.json`);
    if (!fs.existsSync(tokPath)) return null;
    try {
        const raw = JSON.parse(fs.readFileSync(tokPath, 'utf8'));
        const t = raw.token || raw;
        return {
            access_token: String(t.access_token || t.accessToken || '').trim(),
            refresh_token: String(t.refresh_token || t.refreshToken || '').trim(),
            client_id: String(t.client_id || raw.client_id || '').trim(),
            client_secret: String(t.client_secret || raw.client_secret || '').trim(),
            expires_at: t.expiry || t.expires_at || t.expiresAt || null,
            email: String(raw.email || '').trim()
        };
    } catch (e) {
        return null;
    }
}

function maskGatewayEntry(gw) {
    return {
        id: gw.id,
        name: gw.name,
        type: gw.type,
        base_url: gw.base_url,
        auth_mode: gw.auth_mode,
        has_api_key: Boolean(gw.api_key),
        api_key_masked: maskSecret(gw.api_key),
        has_oauth: Boolean(gw.oauth && (gw.oauth.access_token || gw.oauth.refresh_token)),
        oauth_summary: gw.oauth ? {
            email: gw.oauth.email || '',
            has_access_token: Boolean(gw.oauth.access_token),
            has_refresh_token: Boolean(gw.oauth.refresh_token),
            has_client_id: Boolean(gw.oauth.client_id),
            expires_at: gw.oauth.expires_at || null
        } : null,
        models: gw.models,
        enabled: gw.enabled,
        priority: gw.priority,
        updated_at: gw.updated_at
    };
}

function getMaskedGatewayConfig() {
    const cfg = getGatewayConfig();
    return {
        active_gateway_id: cfg.active_gateway_id,
        failover_enabled: cfg.failover_enabled,
        gateways: cfg.gateways
            .slice()
            .sort((a, b) => a.priority - b.priority)
            .map(maskGatewayEntry),
        presets: GATEWAY_PRESETS,
        oauth_profiles: listExistingOAuthProfiles()
    };
}

function getActiveGateway() {
    const cfg = getGatewayConfig();
    return cfg.gateways.find(g => g.id === cfg.active_gateway_id) || cfg.gateways[0];
}

function getOrderedGateways() {
    const cfg = getGatewayConfig();
    const active = getActiveGateway();
    if (!cfg.failover_enabled) {
        return active ? [active] : [];
    }
    const others = cfg.gateways
        .filter(g => g.enabled && g.id !== (active && active.id))
        .sort((a, b) => a.priority - b.priority);
    return active ? [active, ...others] : others;
}

function inferTierFromModel(requestedModel) {
    const m = String(requestedModel || '').toLowerCase();
    if (m === 'low' || m.includes('-low') || m.includes('mini') || m.includes('flash-lite')) return 'low';
    if (m === 'high' || m.includes('-high') || m.includes('pro') || m.includes('reasoner') || m.includes('o4')) return 'high';
    return 'medium';
}

function resolveModelForTier(gw, requestedModel) {
    const tier = inferTierFromModel(requestedModel);
    const models = (gw && gw.models) ? gw.models : {};
    const tierModel = models[tier] || models.medium || models.low || models.high || '';
    const raw = String(requestedModel || '').trim();

    if (!raw || raw === 'low' || raw === 'medium' || raw === 'high' || /hydrogen-(low|medium|high)/i.test(raw)) {
        return tierModel || raw || 'gemini-2.5-flash';
    }
    return raw;
}

function getExecutionCandidates(preferredModel = 'medium', { maxModelsPerGateway = 3 } = {}) {
    const primaryTier = inferTierFromModel(preferredModel);
    const tierFallbackOrder = primaryTier === 'high'
        ? ['high', 'medium', 'low']
        : (primaryTier === 'low' ? ['low', 'medium', 'high'] : ['medium', 'high', 'low']);

    const orderedGws = getOrderedGateways();
    const candidates = [];
    const seen = new Set();

    for (const gw of orderedGws) {
        let addedForGw = 0;
        for (const tier of tierFallbackOrder) {
            if (addedForGw >= maxModelsPerGateway) break;
            const modelId = resolveModelForTier(gw, tier === primaryTier ? preferredModel : tier);
            if (!modelId) continue;
            const key = `${gw.id}::${modelId}`;
            if (seen.has(key)) continue;
            seen.add(key);
            candidates.push({ gateway: gw, model: modelId, tier });
            addedForGw++;
        }
    }
    return candidates;
}

async function refreshGeminiOAuthIfNeeded(gw) {
    if (!gw || gw.auth_mode !== 'oauth' || !gw.oauth) return gw && gw.oauth ? gw.oauth.access_token : '';
    const oauth = gw.oauth;
    const now = Date.now();
    const expMs = oauth.expires_at ? Date.parse(oauth.expires_at) : 0;
    const isExpired = !oauth.access_token || (Number.isFinite(expMs) && expMs > 0 && expMs <= now + 60000);

    if (!isExpired) return oauth.access_token;
    if (!oauth.refresh_token || !oauth.client_id) {
        return oauth.access_token || '';
    }

    try {
        const params = new URLSearchParams();
        params.set('grant_type', 'refresh_token');
        params.set('refresh_token', oauth.refresh_token);
        params.set('client_id', oauth.client_id);
        if (oauth.client_secret) params.set('client_secret', oauth.client_secret);

        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 10000);
        const resp = await fetch('https://oauth2.googleapis.com/token', {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: params.toString(),
            signal: ctrl.signal
        });
        clearTimeout(timer);

        if (resp.ok) {
            const data = await resp.json();
            if (data && data.access_token) {
                oauth.access_token = data.access_token;
                const expiresIn = Number(data.expires_in) || 3500;
                oauth.expires_at = new Date(Date.now() + expiresIn * 1000).toISOString();
                const cfg = getGatewayConfig();
                const idx = cfg.gateways.findIndex(g => g.id === gw.id);
                if (idx >= 0) {
                    cfg.gateways[idx].oauth = oauth;
                    saveGatewayConfig(cfg);
                }
                return oauth.access_token;
            }
        }
    } catch (e) {
        console.warn('[LLM Gateway OAuth Refresh Warning]', e.message);
    }
    return oauth.access_token || '';
}

async function buildRequestHeaders(gw) {
    const headers = { 'Content-Type': 'application/json' };
    if (gw.extra_headers && typeof gw.extra_headers === 'object') {
        for (const [k, v] of Object.entries(gw.extra_headers)) {
            if (k && v) headers[k] = String(v);
        }
    }
    if (gw.type === 'openrouter') {
        if (!headers['HTTP-Referer']) headers['HTTP-Referer'] = 'https://ai.yanaprima.my.id';
        if (!headers['X-Title']) headers['X-Title'] = 'Yanaprima Enterprise AI Portal';
    }
    if (gw.auth_mode === 'oauth') {
        const token = await refreshGeminiOAuthIfNeeded(gw);
        if (token) headers['Authorization'] = `Bearer ${token}`;
    } else if (gw.auth_mode === 'apikey' && gw.api_key) {
        headers['Authorization'] = `Bearer ${gw.api_key}`;
    }
    return headers;
}

function parseOAuthInput(rawInput, fallbackExistingOAuth = null) {
    if (!rawInput) return fallbackExistingOAuth;
    let obj = null;
    if (typeof rawInput === 'string') {
        const trimmed = rawInput.trim();
        if (!trimmed) return fallbackExistingOAuth;
        try {
            obj = JSON.parse(trimmed);
        } catch (e) {
            // Anggap sebagai raw access_token jika bukan JSON
            return {
                access_token: trimmed,
                refresh_token: fallbackExistingOAuth ? fallbackExistingOAuth.refresh_token : '',
                client_id: fallbackExistingOAuth ? fallbackExistingOAuth.client_id : '',
                client_secret: fallbackExistingOAuth ? fallbackExistingOAuth.client_secret : '',
                expires_at: null,
                email: fallbackExistingOAuth ? fallbackExistingOAuth.email : ''
            };
        }
    } else if (typeof rawInput === 'object') {
        obj = rawInput;
    }
    if (!obj) return fallbackExistingOAuth;
    const t = obj.token || obj;
    return {
        access_token: String(t.access_token || t.accessToken || (fallbackExistingOAuth && fallbackExistingOAuth.access_token) || '').trim(),
        refresh_token: String(t.refresh_token || t.refreshToken || (fallbackExistingOAuth && fallbackExistingOAuth.refresh_token) || '').trim(),
        client_id: String(t.client_id || obj.client_id || (fallbackExistingOAuth && fallbackExistingOAuth.client_id) || '').trim(),
        client_secret: String(t.client_secret || obj.client_secret || (fallbackExistingOAuth && fallbackExistingOAuth.client_secret) || '').trim(),
        expires_at: t.expiry || t.expires_at || t.expiresAt || (fallbackExistingOAuth && fallbackExistingOAuth.expires_at) || null,
        email: String(obj.email || t.email || (fallbackExistingOAuth && fallbackExistingOAuth.email) || '').trim()
    };
}

function upsertGateway(payload) {
    const cfg = getGatewayConfig();
    const checkUrl = validateBaseUrl(payload.base_url);
    if (!checkUrl.ok) {
        return { ok: false, error: checkUrl.error };
    }

    const existingIdx = payload.id ? cfg.gateways.findIndex(g => g.id === payload.id) : -1;
    const existing = existingIdx >= 0 ? cfg.gateways[existingIdx] : null;

    const authMode = (payload.auth_mode === 'oauth' || payload.auth_mode === 'none' || payload.auth_mode === 'apikey')
        ? payload.auth_mode
        : (payload.type === 'gemini-oauth' ? 'oauth' : (payload.type === 'ollama' ? 'none' : 'apikey'));

    let apiKey = String(payload.api_key || '').trim();
    if (!apiKey && existing && authMode === 'apikey') {
        apiKey = existing.api_key;
    }

    let oauth = null;
    if (authMode === 'oauth') {
        if (payload.import_oauth_profile_id) {
            oauth = loadExistingOAuthProfile(payload.import_oauth_profile_id);
        }
        if (payload.oauth_json || payload.oauth) {
            oauth = parseOAuthInput(payload.oauth_json || payload.oauth, oauth || (existing ? existing.oauth : null));
        } else if (!oauth && existing) {
            oauth = existing.oauth;
        }
        if (!oauth || (!oauth.access_token && !oauth.refresh_token)) {
            return { ok: false, error: 'Mode Gemini OAuth membutuhkan token JSON (access_token / refresh_token) atau profil OAuth tersimpan.' };
        }
    }

    const modelsIn = payload.models || {};
    const medium = String(modelsIn.medium || payload.model_medium || '').trim();
    const low = String(modelsIn.low || payload.model_low || medium).trim();
    const high = String(modelsIn.high || payload.model_high || medium).trim();
    if (!medium && !low && !high) {
        return { ok: false, error: 'Minimal satu nama model (Model Standar / Medium) wajib diisi.' };
    }

    const entry = normalizeGatewayEntry({
        id: existing ? existing.id : ('gw_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6)),
        name: String(payload.name || '').trim() || 'Gateway AI',
        type: String(payload.type || 'openai-compatible').trim(),
        base_url: checkUrl.url,
        auth_mode: authMode,
        api_key: authMode === 'apikey' ? apiKey : '',
        oauth: authMode === 'oauth' ? oauth : null,
        models: { low, medium: medium || low || high, high },
        enabled: payload.enabled !== false,
        priority: payload.priority !== undefined ? Number(payload.priority) : (existing ? existing.priority : cfg.gateways.length + 1),
        extra_headers: payload.extra_headers || (existing ? existing.extra_headers : {}),
        updated_at: new Date().toISOString()
    }, existingIdx >= 0 ? existingIdx : cfg.gateways.length);

    if (existingIdx >= 0) {
        cfg.gateways[existingIdx] = entry;
    } else {
        cfg.gateways.push(entry);
    }
    if (payload.make_active) {
        cfg.active_gateway_id = entry.id;
        entry.enabled = true;
    }

    saveGatewayConfig(cfg);
    return { ok: true, gateway: maskGatewayEntry(entry), config: getMaskedGatewayConfig() };
}

function setActiveGateway(gatewayId, failoverEnabled) {
    const cfg = getGatewayConfig();
    if (typeof failoverEnabled === 'boolean') {
        cfg.failover_enabled = failoverEnabled;
    }
    if (gatewayId) {
        const target = cfg.gateways.find(g => g.id === gatewayId);
        if (!target) {
            return { ok: false, error: 'Profil gateway tidak ditemukan.' };
        }
        target.enabled = true;
        cfg.active_gateway_id = target.id;
    }
    saveGatewayConfig(cfg);
    return { ok: true, config: getMaskedGatewayConfig() };
}

function deleteGateway(gatewayId) {
    const cfg = getGatewayConfig();
    if (cfg.gateways.length <= 1) {
        return { ok: false, error: 'Minimal harus tersisa satu profil gateway AI.' };
    }
    const idx = cfg.gateways.findIndex(g => g.id === gatewayId);
    if (idx < 0) {
        return { ok: false, error: 'Profil gateway tidak ditemukan.' };
    }
    const removed = cfg.gateways.splice(idx, 1)[0];
    if (cfg.active_gateway_id === removed.id) {
        cfg.active_gateway_id = cfg.gateways[0].id;
    }
    saveGatewayConfig(cfg);
    return { ok: true, config: getMaskedGatewayConfig() };
}

async function probeGateway(gwOrDraft) {
    let gw = gwOrDraft;
    if (gwOrDraft && gwOrDraft.id && !gwOrDraft.base_url) {
        const cfg = getGatewayConfig();
        gw = cfg.gateways.find(g => g.id === gwOrDraft.id);
    } else if (gwOrDraft && gwOrDraft.id && gwOrDraft.base_url) {
        const cfg = getGatewayConfig();
        const existing = cfg.gateways.find(g => g.id === gwOrDraft.id);
        const authMode = gwOrDraft.auth_mode || (existing ? existing.auth_mode : 'apikey');
        let oauth = null;
        if (authMode === 'oauth') {
            if (gwOrDraft.import_oauth_profile_id) {
                oauth = loadExistingOAuthProfile(gwOrDraft.import_oauth_profile_id);
            }
            if (gwOrDraft.oauth_json || gwOrDraft.oauth) {
                oauth = parseOAuthInput(gwOrDraft.oauth_json || gwOrDraft.oauth, oauth || (existing ? existing.oauth : null));
            } else if (!oauth && existing) {
                oauth = existing.oauth;
            }
        }
        gw = normalizeGatewayEntry({
            ...gwOrDraft,
            auth_mode: authMode,
            api_key: String(gwOrDraft.api_key || '').trim() || (existing ? existing.api_key : ''),
            oauth
        }, 0);
    } else if (gwOrDraft) {
        const authMode = gwOrDraft.auth_mode || 'apikey';
        let oauth = null;
        if (authMode === 'oauth') {
            if (gwOrDraft.import_oauth_profile_id) {
                oauth = loadExistingOAuthProfile(gwOrDraft.import_oauth_profile_id);
            }
            if (gwOrDraft.oauth_json || gwOrDraft.oauth) {
                oauth = parseOAuthInput(gwOrDraft.oauth_json || gwOrDraft.oauth, oauth);
            }
        }
        gw = normalizeGatewayEntry({ ...gwOrDraft, auth_mode: authMode, oauth }, 0);
    }

    if (!gw) {
        return { ok: false, latency_ms: 0, models: [], status_code: 0, message: 'Profil gateway tidak ditemukan.' };
    }
    const checkUrl = validateBaseUrl(gw.base_url);
    if (!checkUrl.ok) {
        return { ok: false, latency_ms: 0, models: [], status_code: 0, message: checkUrl.error };
    }

    const startTime = Date.now();
    const headers = await buildRequestHeaders(gw);

    try {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 8000);
        const resp = await fetch(`${checkUrl.url}/models`, {
            method: 'GET',
            headers,
            signal: ctrl.signal
        });
        clearTimeout(timer);
        const latency = Date.now() - startTime;

        if (resp.ok) {
            const data = await resp.json().catch(() => ({}));
            const rawList = Array.isArray(data.data) ? data.data : (Array.isArray(data.models) ? data.models : []);
            const modelIds = rawList
                .map(m => (typeof m === 'string' ? m : (m && (m.id || m.name) ? String(m.id || m.name) : '')))
                .filter(Boolean)
                .slice(0, 120);
            return {
                ok: true,
                latency_ms: latency,
                models: modelIds,
                model_count: rawList.length || modelIds.length,
                status_code: resp.status,
                message: `Terhubung ke ${gw.name} (${latency}ms, ${rawList.length || modelIds.length} model terdeteksi).`
            };
        }

        // Beberapa penyedia tidak membuka endpoint GET /models -> uji mini ke /chat/completions
        if (resp.status === 404 || resp.status === 405) {
            const testModel = gw.models.low || gw.models.medium || gw.models.high || 'gpt-4o-mini';
            const ctrl2 = new AbortController();
            const timer2 = setTimeout(() => ctrl2.abort(), 10000);
            const resp2 = await fetch(`${checkUrl.url}/chat/completions`, {
                method: 'POST',
                headers,
                body: JSON.stringify({
                    model: testModel,
                    messages: [{ role: 'user', content: 'ping' }],
                    max_tokens: 5,
                    stream: false
                }),
                signal: ctrl2.signal
            });
            clearTimeout(timer2);
            const latency2 = Date.now() - startTime;
            if (resp2.ok) {
                return {
                    ok: true,
                    latency_ms: latency2,
                    models: [testModel],
                    model_count: 1,
                    status_code: resp2.status,
                    message: `Terhubung ke ${gw.name} via chat test (${latency2}ms, model: ${testModel}).`
                };
            }
            const errBody2 = await resp2.text().catch(() => '');
            return {
                ok: false,
                latency_ms: latency2,
                models: [],
                status_code: resp2.status,
                message: `HTTP ${resp2.status}: ${errBody2.slice(0, 160) || resp2.statusText}`
            };
        }

        const errBody = await resp.text().catch(() => '');
        return {
            ok: false,
            latency_ms: latency,
            models: [],
            status_code: resp.status,
            message: `HTTP ${resp.status}: ${errBody.slice(0, 160) || resp.statusText}`
        };
    } catch (err) {
        return {
            ok: false,
            latency_ms: Date.now() - startTime,
            models: [],
            status_code: 0,
            message: `Gagal terhubung: ${err.message}`
        };
    }
}

module.exports = {
    GATEWAY_PRESETS,
    getGatewayConfig,
    getMaskedGatewayConfig,
    getActiveGateway,
    getOrderedGateways,
    getExecutionCandidates,
    resolveModelForTier,
    inferTierFromModel,
    buildRequestHeaders,
    upsertGateway,
    setActiveGateway,
    deleteGateway,
    probeGateway,
    validateBaseUrl
};
