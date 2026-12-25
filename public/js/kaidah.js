'use strict';

(function () {
    const state = {
        user: null,
        sessions: [],
        activeSessionId: null,
        streaming: false,
        abortController: null,
        userScrolledUp: false,
        activeMessages: [],
        mode: localStorage.getItem('kaidah_mode') === 'fast' ? 'fast' : 'deep',
        sources: { quran: true, hadith: true, rumaysho: true, almanhaj: true },
        syncPollTimer: null
    };

    const el = (id) => document.getElementById(id);

    function refreshIcons() {
        if (window.lucide && typeof window.lucide.createIcons === 'function') {
            window.lucide.createIcons();
        }
    }

    function escapeHtml(str) {
        return String(str || '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function applyTheme(theme) {
        const isDark = theme === 'dark';
        document.documentElement.classList.toggle('dark', isDark);
        localStorage.setItem('kaidah_theme', isDark ? 'dark' : 'light');
        el('theme-label').textContent = isDark ? 'Mode Terang' : 'Mode Gelap';
        const icon = el('theme-icon');
        if (icon) icon.setAttribute('data-lucide', isDark ? 'sun' : 'moon');
        refreshIcons();
    }

    function isArabicDominant(text) {
        const clean = String(text || '').trim();
        if (!clean) return false;
        const arabicMatches = clean.match(/[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF]/g) || [];
        const latinMatches = clean.match(/[A-Za-z]/g) || [];
        if (arabicMatches.length < 6) return false;
        return latinMatches.length === 0 || (arabicMatches.length / (arabicMatches.length + latinMatches.length)) >= 0.85;
    }

    function renderMarkdown(rawText) {
        if (!window.marked) return `<p>${escapeHtml(rawText).replace(/\n/g, '<br>')}</p>`;
        const html = window.marked.parse(String(rawText || ''), { breaks: true, gfm: true });
        const wrapper = document.createElement('div');
        wrapper.innerHTML = html;

        // Apply RTL Arabic class only to purely/mostly Arabic lines so Indonesian translations stay LTR
        wrapper.querySelectorAll('p, blockquote').forEach(node => {
            const text = (node.textContent || '').trim();
            if (isArabicDominant(text)) {
                node.classList.add('arabic-text');
                node.setAttribute('dir', 'rtl');
                return;
            }
            const rawHtml = node.innerHTML || '';
            if (/<br\s*\/?>/i.test(rawHtml) && /[\u0600-\u06FF]/.test(rawHtml)) {
                const lines = rawHtml.split(/<br\s*\/?>/i);
                const rebuilt = lines.map(line => {
                    const tmp = document.createElement('div');
                    tmp.innerHTML = line;
                    const lineText = (tmp.textContent || '').trim();
                    if (isArabicDominant(lineText)) {
                        return `<span class="arabic-text" dir="rtl" style="display:block">${line}</span>`;
                    }
                    return line;
                }).join('<br>');
                node.innerHTML = rebuilt;
            }
        });
        // Ensure external links open safely in a new tab
        wrapper.querySelectorAll('a').forEach(a => {
            a.setAttribute('target', '_blank');
            a.setAttribute('rel', 'noopener noreferrer');
        });
        return wrapper.innerHTML;
    }

    function formatCompactTokens(n) {
        const val = Math.max(0, Math.round(Number(n || 0)));
        if (val >= 1000) return `${(val / 1000).toFixed(val >= 10000 ? 1 : 2).replace('.', ',')}K`;
        return String(val);
    }

    function formatDuration(ms) {
        const val = Math.max(0, Number(ms || 0));
        if (val >= 1000) return `${(val / 1000).toFixed(1).replace('.', ',')} dtk`;
        return `${Math.round(val)} ms`;
    }

    function buildStepsHtml(steps, isOpen = false) {
        if (!Array.isArray(steps) || steps.length === 0) return '';
        const isRunning = steps.some(s => s.status === 'running');
        const totalMs = steps.reduce((sum, s) => sum + Number(s.duration_ms || 0), 0);
        const summaryLabel = isRunning
            ? `Sedang memproses riset (${steps.length} langkah)...`
            : `Proses Riset · ${steps.length} langkah${totalMs > 0 ? ` · ${formatDuration(totalMs)}` : ''}`;

        const rows = steps.map(s => `
            <div class="step-row">
                <span class="step-icon ${s.status === 'running' ? 'running' : 'done'}" aria-hidden="true">${s.status === 'running' ? '' : '✓'}</span>
                <div class="step-content">
                    <span class="step-label">${escapeHtml(s.label || '')}</span>
                    ${s.detail ? `<span class="step-detail">${escapeHtml(s.detail)}</span>` : ''}
                </div>
                <span class="step-dur">${s.status === 'running' ? '...' : formatDuration(s.duration_ms)}</span>
            </div>
        `).join('');

        return `
            <details class="steps-details" ${isOpen ? 'open' : ''}>
                <summary>
                    <span>${escapeHtml(summaryLabel)}</span>
                    <span>Rincian</span>
                </summary>
                <div class="step-list">${rows}</div>
            </details>
        `;
    }

    function buildUsageFooterHtml(usage, meta) {
        const parts = [];
        const tipParts = [];
        if (usage && typeof usage === 'object') {
            const total = Math.max(0, Math.round(Number(usage.total_tokens || 0)));
            const inp = Math.max(0, Math.round(Number(usage.input_tokens || 0)));
            const out = Math.max(0, Math.round(Number(usage.output_tokens || 0)));
            const reas = Math.max(0, Math.round(Number(usage.reasoning_tokens || 0)));
            const cost = Number(usage.cost_usd || 0);
            const est = usage.is_estimated ? '~' : '';

            if (total > 0) {
                parts.push(`<span class="usage-pill accent">${est}${formatCompactTokens(total)} tok</span>`);
                tipParts.push(`Total: ${total.toLocaleString('id-ID')} token${usage.is_estimated ? ' (estimasi)' : ''}`);
            }
            if (inp > 0 || out > 0) {
                parts.push(`<span>In ${formatCompactTokens(inp)} · Out ${formatCompactTokens(out)}</span>`);
                tipParts.push(`Input: ${inp.toLocaleString('id-ID')} | Output: ${out.toLocaleString('id-ID')}`);
            }
            if (reas > 0) {
                tipParts.push(`Reasoning: ${reas.toLocaleString('id-ID')}`);
            }
            if (usage.duration_ms > 0) {
                parts.push(`<span>${formatDuration(usage.duration_ms)}</span>`);
                tipParts.push(`Durasi: ${formatDuration(usage.duration_ms)}`);
            }
            if (cost > 0) {
                const USD_TO_IDR = 16500;
                const costIdr = cost * USD_TO_IDR;
                let costIdrLabel;
                if (costIdr < 1) {
                    costIdrLabel = `Rp ${costIdr.toFixed(2).replace('.', ',')}`;
                } else if (costIdr < 100) {
                    costIdrLabel = `Rp ${costIdr.toFixed(1).replace('.', ',')}`;
                } else {
                    costIdrLabel = `Rp ${Math.round(costIdr).toLocaleString('id-ID')}`;
                }
                parts.push(`<span>${costIdrLabel}</span>`);
                tipParts.push(`Biaya: ${costIdrLabel} (kurs Rp 16.500/USD)`);
            }
        }
        if (meta && meta.mode) {
            parts.push(`<span class="usage-pill">${meta.mode === 'fast' ? 'Cepat' : 'Mendalam'}</span>`);
        }
        if (meta && meta.model) {
            parts.push(`<span>${escapeHtml(meta.model)}</span>`);
        }
        if (parts.length === 0) return '';
        const titleAttr = tipParts.length > 0 ? ` title="${escapeHtml(tipParts.join(' · '))}"` : '';
        return `<div class="msg-footer-meta"${titleAttr}>${parts.join('<span aria-hidden="true">·</span>')}</div>`;
    }

    function buildCitationsHtml(sourcesData) {
        if (!sourcesData) return '';
        const qList = Array.isArray(sourcesData.quran) ? sourcesData.quran : [];
        const hList = Array.isArray(sourcesData.hadith) ? sourcesData.hadith : [];
        const rList = Array.isArray(sourcesData.rumaysho) ? sourcesData.rumaysho : [];
        const aList = Array.isArray(sourcesData.almanhaj) ? sourcesData.almanhaj : [];
        const total = qList.length + hList.length + rList.length + aList.length;
        if (total === 0) return '';

        const cards = [];
        qList.forEach(q => {
            cards.push(`
                <div class="cite-card">
                    <span class="cite-badge">Al-Qur'an${q.tafsir_id ? ' + Tafsir' : ''}</span>
                    <div class="cite-title">${escapeHtml(q.ref)}</div>
                    <div class="cite-snippet">${escapeHtml(q.text_id || '')}</div>
                    ${q.url ? `<a class="cite-link" href="${escapeHtml(q.url)}" target="_blank" rel="noopener noreferrer">Buka Ayat</a>` : ''}
                </div>
            `);
        });
        hList.forEach(h => {
            const gradeText = h.grade_detail ? ` · ${h.grade_detail}` : '';
            const badgeLabel = h.is_weak_direct_lookup ? 'Bukan Dalil' : (h.book_label || 'Hadits');
            cards.push(`
                <div class="cite-card">
                    <span class="cite-badge hadith">${escapeHtml(badgeLabel)}${escapeHtml(gradeText)}</span>
                    <div class="cite-title">${escapeHtml(h.ref)}</div>
                    <div class="cite-snippet">${escapeHtml(h.text_id || '')}</div>
                </div>
            `);
        });
        rList.forEach(r => {
            cards.push(`
                <div class="cite-card">
                    <span class="cite-badge rumaysho">Rumaysho.com</span>
                    <div class="cite-title">${escapeHtml(r.title)}</div>
                    <div class="cite-snippet">${escapeHtml(r.excerpt || r.content || '')}</div>
                    ${r.url ? `<a class="cite-link" href="${escapeHtml(r.url)}" target="_blank" rel="noopener noreferrer">Baca Artikel Asli</a>` : ''}
                </div>
            `);
        });
        aList.forEach(a => {
            cards.push(`
                <div class="cite-card">
                    <span class="cite-badge almanhaj">Almanhaj.or.id</span>
                    <div class="cite-title">${escapeHtml(a.title)}</div>
                    <div class="cite-snippet">${escapeHtml(a.excerpt || a.content || '')}</div>
                    ${a.url ? `<a class="cite-link" href="${escapeHtml(a.url)}" target="_blank" rel="noopener noreferrer">Baca Artikel Asli</a>` : ''}
                </div>
            `);
        });

        const kwText = sourcesData.keywords ? ` · Kata kunci: "${escapeHtml(sourcesData.keywords)}"` : '';
        return `
            <details class="citations-details">
                <summary>
                    <span>Sumber Rujukan (${total})${kwText}</span>
                    <span>Lihat</span>
                </summary>
                <div class="citations-grid">${cards.join('')}</div>
            </details>
        `;
    }

    function isNearBottom(threshold = 120) {
        const sc = el('chat-scroll');
        return (sc.scrollHeight - sc.scrollTop - sc.clientHeight) <= threshold;
    }

    function updateScrollButton() {
        const btn = el('btn-scroll-bottom');
        if (!btn) return;
        const shouldShow = !el('messages').classList.contains('hidden') && !isNearBottom(180);
        btn.classList.toggle('hidden', !shouldShow);
    }

    function scrollToBottom(force = false) {
        if (!force && state.userScrolledUp) {
            updateScrollButton();
            return;
        }
        const sc = el('chat-scroll');
        sc.scrollTop = sc.scrollHeight;
        state.userScrolledUp = false;
        updateScrollButton();
    }

    function setComposerStreaming(isStreaming) {
        const btn = el('btn-send');
        if (!btn) return;
        if (isStreaming) {
            btn.disabled = false;
            btn.classList.add('is-stop');
            btn.setAttribute('aria-label', 'Hentikan jawaban');
            btn.setAttribute('title', 'Hentikan');
            btn.innerHTML = '<span class="send-stop-square" aria-hidden="true"></span>';
        } else {
            btn.disabled = false;
            btn.classList.remove('is-stop');
            btn.setAttribute('aria-label', 'Kirim pertanyaan');
            btn.setAttribute('title', 'Kirim');
            btn.innerHTML = '<i data-lucide="send"></i>';
            refreshIcons();
        }
    }

    function copyTextToClipboard(text, buttonEl) {
        const done = () => {
            if (!buttonEl) return;
            const prev = buttonEl.textContent;
            buttonEl.textContent = 'Tersalin';
            buttonEl.classList.add('copied');
            setTimeout(() => {
                buttonEl.textContent = prev;
                buttonEl.classList.remove('copied');
            }, 1800);
        };
        if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(String(text || '')).then(done).catch(() => {});
        } else {
            const ta = document.createElement('textarea');
            ta.value = String(text || '');
            document.body.appendChild(ta);
            ta.select();
            try { document.execCommand('copy'); done(); } catch (_) {}
            document.body.removeChild(ta);
        }
    }

    function printQaPair(assistantEl) {
        const prevTargets = document.querySelectorAll('.print-only-target');
        prevTargets.forEach(n => n.classList.remove('print-only-target'));

        const prevEl = assistantEl.previousElementSibling;
        if (prevEl && prevEl.classList.contains('msg-user')) {
            prevEl.classList.add('print-only-target');
        }
        assistantEl.classList.add('print-only-target');
        document.body.classList.add('printing-single');

        const cleanup = () => {
            document.body.classList.remove('printing-single');
            document.querySelectorAll('.print-only-target').forEach(n => n.classList.remove('print-only-target'));
            window.removeEventListener('afterprint', cleanup);
        };
        window.addEventListener('afterprint', cleanup);
        window.print();
    }

    function openInlineEdit(userEl, msgIndex, currentText) {
        if (state.streaming) return;
        const row = userEl.querySelector('.msg-user-row');
        if (!row) return;
        row.classList.add('hidden');

        const editor = document.createElement('div');
        editor.className = 'inline-edit-box';
        editor.innerHTML = `
            <textarea aria-label="Edit pertanyaan"></textarea>
            <div class="inline-edit-actions">
                <button type="button" class="btn btn-secondary btn-sm" data-edit-cancel>Batal</button>
                <button type="button" class="btn btn-primary btn-sm" data-edit-submit>Kirim ulang</button>
            </div>
        `;
        const ta = editor.querySelector('textarea');
        ta.value = currentText;
        userEl.appendChild(editor);
        ta.focus();
        ta.setSelectionRange(ta.value.length, ta.value.length);

        const closeEditor = () => {
            editor.remove();
            row.classList.remove('hidden');
        };
        editor.querySelector('[data-edit-cancel]').addEventListener('click', closeEditor);
        editor.querySelector('[data-edit-submit]').addEventListener('click', () => {
            const nextText = ta.value.trim();
            if (!nextText) return;
            closeEditor();
            truncateDomFromIndex(msgIndex);
            sendMessage(nextText, { replaceFromIndex: msgIndex });
        });
        ta.addEventListener('keydown', (e) => {
            if (e.key === 'Escape') {
                e.stopPropagation();
                closeEditor();
            } else if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                editor.querySelector('[data-edit-submit]').click();
            }
        });
    }

    function truncateDomFromIndex(msgIndex) {
        const container = el('messages');
        Array.from(container.children).forEach(node => {
            const idx = Number(node.dataset.msgIndex);
            if (Number.isFinite(idx) && idx >= msgIndex) {
                node.remove();
            }
        });
        state.activeMessages = state.activeMessages.slice(0, msgIndex);
    }

    function showWelcome(show) {
        el('welcome-view').classList.toggle('hidden', !show);
        el('messages').classList.toggle('hidden', show);
        updateScrollButton();
    }

    function appendUserMessage(text, msgIndex = null) {
        showWelcome(false);
        const div = document.createElement('div');
        div.className = 'msg msg-user';
        if (msgIndex !== null) div.dataset.msgIndex = String(msgIndex);
        div.innerHTML = `
            <div class="msg-user-row">
                <button type="button" class="user-edit-btn" title="Edit pertanyaan">Edit</button>
                <div class="msg-bubble">${escapeHtml(text)}</div>
            </div>
        `;
        div.querySelector('.user-edit-btn').addEventListener('click', () => {
            const idx = Number(div.dataset.msgIndex);
            openInlineEdit(div, Number.isFinite(idx) ? idx : 0, text);
        });
        el('messages').appendChild(div);
        scrollToBottom(true);
        return div;
    }

    function bindAssistantActions(box, getRawText, userMsgIndex, userQuestion) {
        if (!box.actionsEl) return;
        box.actionsEl.innerHTML = `
            <button type="button" class="msg-action-btn" data-act="copy">Salin</button>
            <button type="button" class="msg-action-btn" data-act="regen">Ulangi</button>
            <button type="button" class="msg-action-btn" data-act="print">Cetak</button>
        `;
        box.actionsEl.querySelector('[data-act="copy"]').addEventListener('click', (e) => {
            copyTextToClipboard(getRawText(), e.currentTarget);
        });
        box.actionsEl.querySelector('[data-act="regen"]').addEventListener('click', () => {
            if (state.streaming || !userQuestion) return;
            const targetIdx = Number.isFinite(userMsgIndex) ? userMsgIndex : Math.max(0, Number(box.root.dataset.msgIndex || 1) - 1);
            truncateDomFromIndex(targetIdx);
            sendMessage(userQuestion, { replaceFromIndex: targetIdx });
        });
        box.actionsEl.querySelector('[data-act="print"]').addEventListener('click', () => {
            printQaPair(box.root);
        });
    }

    function createAssistantMessageElement(initialStatus, msgIndex = null) {
        showWelcome(false);
        const div = document.createElement('div');
        div.className = 'msg msg-assistant';
        if (msgIndex !== null) div.dataset.msgIndex = String(msgIndex);
        div.innerHTML = `
            <div class="msg-assistant-head">
                <span>Kaidah</span>
                <span class="msg-status">${escapeHtml(initialStatus || '')}</span>
            </div>
            <div class="msg-steps"></div>
            <div class="msg-sources"></div>
            <div class="msg-body"></div>
            <div class="msg-actions"></div>
            <div class="msg-footer"></div>
        `;
        el('messages').appendChild(div);
        scrollToBottom(false);
        return {
            root: div,
            statusEl: div.querySelector('.msg-status'),
            stepsEl: div.querySelector('.msg-steps'),
            sourcesEl: div.querySelector('.msg-sources'),
            bodyEl: div.querySelector('.msg-body'),
            actionsEl: div.querySelector('.msg-actions'),
            footerEl: div.querySelector('.msg-footer')
        };
    }

    function renderSessionList() {
        const list = el('session-list');
        if (!Array.isArray(state.sessions) || state.sessions.length === 0) {
            list.innerHTML = '<div class="empty-hint">Belum ada obrolan. Ketik pertanyaan di kolom bawah untuk memulai.</div>';
            return;
        }
        list.innerHTML = state.sessions.map(s => `
            <div class="session-item ${s.id === state.activeSessionId ? 'active' : ''}" data-id="${escapeHtml(s.id)}" role="listitem">
                <span class="session-item-title">${escapeHtml(s.title || 'Obrolan Baru')}</span>
                <button type="button" class="session-del-btn" data-del="${escapeHtml(s.id)}" title="Hapus obrolan" aria-label="Hapus obrolan">
                    <i data-lucide="trash-2"></i>
                </button>
            </div>
        `).join('');
        refreshIcons();

        list.querySelectorAll('.session-item').forEach(item => {
            item.addEventListener('click', (e) => {
                if (e.target.closest('.session-del-btn')) return;
                openSession(item.dataset.id);
                closeMobileSidebar();
            });
        });
        list.querySelectorAll('.session-del-btn').forEach(btn => {
            btn.addEventListener('click', async (e) => {
                e.stopPropagation();
                await deleteSession(btn.dataset.del);
            });
        });
    }

    async function loadSessions() {
        const res = await fetch('/api/sessions');
        if (res.status === 401) { window.location.href = '/login.html'; return; }
        const data = await res.json();
        if (data.ok) {
            state.sessions = data.sessions || [];
            renderSessionList();
        }
    }

    async function openSession(id) {
        if (state.streaming) return;
        const res = await fetch(`/api/sessions/${encodeURIComponent(id)}`);
        if (!res.ok) return;
        const data = await res.json();
        if (!data.ok || !data.session) return;

        state.activeSessionId = data.session.id;
        el('active-chat-title').textContent = data.session.title || 'Obrolan';
        el('messages').innerHTML = '';

        const msgs = Array.isArray(data.session.messages) ? data.session.messages : [];
        state.activeMessages = msgs;
        if (msgs.length === 0) {
            showWelcome(true);
        } else {
            showWelcome(false);
            let lastUserIdx = 0;
            let lastUserText = '';
            msgs.forEach((m, idx) => {
                if (m.role === 'user') {
                    lastUserIdx = idx;
                    lastUserText = m.content || '';
                    appendUserMessage(m.content, idx);
                } else {
                    const box = createAssistantMessageElement('', idx);
                    if (Array.isArray(m.steps) && m.steps.length > 0) {
                        box.stepsEl.innerHTML = buildStepsHtml(m.steps, false);
                    }
                    if (m.sources) {
                        const sData = { ...m.sources, keywords: m.keywords || m.sources.keywords || '' };
                        box.sourcesEl.innerHTML = buildCitationsHtml(sData);
                    }
                    box.bodyEl.innerHTML = renderMarkdown(m.content);
                    bindAssistantActions(box, () => m.content || '', lastUserIdx, lastUserText);
                    box.footerEl.innerHTML = buildUsageFooterHtml(m.usage, m.meta || (m.mode ? { mode: m.mode } : null));
                }
            });
        }
        renderSessionList();
        scrollToBottom(true);
    }

    function startNewChat() {
        if (state.streaming) return;
        state.activeSessionId = null;
        state.activeMessages = [];
        el('active-chat-title').textContent = 'Obrolan Baru';
        el('messages').innerHTML = '';
        showWelcome(true);
        renderSessionList();
        closeMobileSidebar();
        el('chat-input').focus();
    }

    async function deleteSession(id) {
        if (!confirm('Hapus riwayat obrolan ini?')) return;
        const res = await fetch(`/api/sessions/${encodeURIComponent(id)}`, { method: 'DELETE' });
        if (!res.ok) return;
        state.sessions = state.sessions.filter(s => s.id !== id);
        if (state.activeSessionId === id) {
            startNewChat();
        } else {
            renderSessionList();
        }
    }

    async function sendMessage(rawText, options = {}) {
        const text = String(rawText || '').trim();
        if (!text || state.streaming) return;

        const replaceFromIndex = Number.isInteger(options.replaceFromIndex) ? options.replaceFromIndex : undefined;
        const userIdx = replaceFromIndex !== undefined ? replaceFromIndex : state.activeMessages.length;

        state.streaming = true;
        state.userScrolledUp = false;
        const abortCtrl = new AbortController();
        state.abortController = abortCtrl;
        setComposerStreaming(true);
        el('chat-input').value = '';
        autoResizeInput();

        const userEl = appendUserMessage(text, userIdx);
        const box = createAssistantMessageElement('Menyiapkan pencarian...', userIdx + 1);
        let accumulated = '';
        let rafPending = false;
        let resolvedUserIdx = userIdx;

        const renderNow = () => {
            rafPending = false;
            box.bodyEl.innerHTML = renderMarkdown(accumulated);
            scrollToBottom(false);
        };
        const scheduleRender = () => {
            if (rafPending) return;
            rafPending = true;
            requestAnimationFrame(renderNow);
        };

        const consumeSseStream = async (res) => {
            const reader = res.body.getReader();
            const decoder = new TextDecoder('utf-8');
            let buffer = '';
            let completed = false;
            let errored = false;

            while (true) {
                const { done, value } = await reader.read();
                if (done) break;
                buffer += decoder.decode(value, { stream: true });

                const blocks = buffer.split('\n\n');
                buffer = blocks.pop() || '';

                for (const block of blocks) {
                    let eventName = 'message';
                    let dataLine = '';
                    for (const line of block.split('\n')) {
                        if (line.startsWith(':')) continue;
                        if (line.startsWith('event:')) eventName = line.slice(6).trim();
                        if (line.startsWith('data:')) dataLine += line.slice(5).trim();
                    }
                    if (!dataLine) continue;
                    let payload = {};
                    try { payload = JSON.parse(dataLine); } catch (_) { continue; }

                    if (eventName === 'session') {
                        state.activeSessionId = payload.id;
                        el('active-chat-title').textContent = payload.title || 'Obrolan';
                        if (Number.isInteger(payload.user_msg_index)) {
                            resolvedUserIdx = payload.user_msg_index;
                            userEl.dataset.msgIndex = String(resolvedUserIdx);
                            box.root.dataset.msgIndex = String(resolvedUserIdx + 1);
                        }
                    } else if (eventName === 'status') {
                        box.statusEl.textContent = payload.message || '';
                    } else if (eventName === 'step') {
                        if (Array.isArray(payload.steps)) {
                            box.stepsEl.innerHTML = buildStepsHtml(payload.steps, true);
                        }
                    } else if (eventName === 'sources') {
                        box.sourcesEl.innerHTML = buildCitationsHtml(payload);
                        scrollToBottom(false);
                    } else if (eventName === 'delta') {
                        accumulated += payload.content || '';
                        scheduleRender();
                    } else if (eventName === 'done') {
                        completed = true;
                        renderNow();
                        box.statusEl.textContent = '';
                        if (Array.isArray(payload.steps) && payload.steps.length > 0) {
                            box.stepsEl.innerHTML = buildStepsHtml(payload.steps, false);
                        }
                        bindAssistantActions(box, () => accumulated, resolvedUserIdx, text);
                        box.footerEl.innerHTML = buildUsageFooterHtml(payload.usage, payload.meta);
                        state.activeMessages.push({ role: 'user', content: text });
                        state.activeMessages.push({ role: 'assistant', content: accumulated, meta: payload.meta, usage: payload.usage, steps: payload.steps });
                        await loadSessions();
                    } else if (eventName === 'error') {
                        errored = true;
                        box.statusEl.textContent = '';
                        box.bodyEl.innerHTML = `<div class="alert alert-error">${escapeHtml(payload.message || 'Terjadi kesalahan.')}</div>`;
                    }
                }
            }
            return { completed, errored };
        };

        const sleepWithAbort = (ms) => new Promise((resolve, reject) => {
            if (abortCtrl.signal.aborted) return reject(new DOMException('Aborted', 'AbortError'));
            const t = setTimeout(() => {
                abortCtrl.signal.removeEventListener('abort', onAbort);
                resolve();
            }, ms);
            const onAbort = () => {
                clearTimeout(t);
                reject(new DOMException('Aborted', 'AbortError'));
            };
            abortCtrl.signal.addEventListener('abort', onAbort, { once: true });
        });

        try {
            const payloadBody = {
                session_id: state.activeSessionId,
                message: text,
                mode: state.mode,
                sources: state.sources
            };
            if (replaceFromIndex !== undefined) {
                payloadBody.replace_from_index = replaceFromIndex;
            }

            let finished = false;
            let lastErr = null;
            try {
                const res = await fetch('/api/chat/stream', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(payloadBody),
                    signal: abortCtrl.signal
                });

                if (res.status === 401) {
                    window.location.href = '/login.html';
                    return;
                }
                if (!res.ok) {
                    const err = await res.json().catch(() => ({}));
                    box.statusEl.textContent = '';
                    box.bodyEl.innerHTML = `<div class="alert alert-error">${escapeHtml(err.error || 'Gagal memproses pertanyaan.')}</div>`;
                    return;
                }

                const outcome = await consumeSseStream(res);
                finished = outcome.completed || outcome.errored;
            } catch (err) {
                if (err && err.name === 'AbortError') throw err;
                lastErr = err;
            }

            // Auto-reconnect and resume in-progress server job if stream dropped
            if (!finished && state.activeSessionId) {
                const delays = [1500, 2500, 4000, 6000, 6000, 6000, 6000, 6000];
                for (let attempt = 0; attempt < delays.length && !finished; attempt++) {
                    renderNow();
                    box.statusEl.textContent = `Koneksi terputus, menyambung ulang otomatis (${attempt + 1}/${delays.length})...`;
                    await sleepWithAbort(delays[attempt]);
                    try {
                        const rRes = await fetch(
                            `/api/chat/resume?session_id=${encodeURIComponent(state.activeSessionId)}&offset=${accumulated.length}`,
                            { signal: abortCtrl.signal }
                        );
                        if (rRes.status === 401) {
                            window.location.href = '/login.html';
                            return;
                        }
                        if (!rRes.ok) {
                            lastErr = new Error(`HTTP ${rRes.status}`);
                            continue;
                        }
                        const outcome = await consumeSseStream(rRes);
                        finished = outcome.completed || outcome.errored;
                        lastErr = null;
                    } catch (reErr) {
                        if (reErr && reErr.name === 'AbortError') throw reErr;
                        lastErr = reErr;
                    }
                }
            }

            if (!finished && lastErr) {
                throw lastErr;
            }
        } catch (err) {
            if (err && err.name === 'AbortError') {
                renderNow();
                box.statusEl.textContent = 'Dihentikan';
                if (accumulated.trim()) {
                    bindAssistantActions(box, () => accumulated, resolvedUserIdx, text);
                }
            } else {
                renderNow();
                box.statusEl.textContent = '';
                if (!accumulated.trim()) {
                    box.bodyEl.innerHTML = `<div class="alert alert-error">Koneksi terputus: ${escapeHtml(err.message)}</div>`;
                } else {
                    box.bodyEl.insertAdjacentHTML('beforeend', `<div class="alert alert-error" style="margin-top:8px;">Koneksi terputus setelah mencoba menyambung ulang. Buka ulang obrolan ini untuk melihat jawaban lengkap.</div>`);
                }
            }
        } finally {
            state.streaming = false;
            state.abortController = null;
            setComposerStreaming(false);
            el('chat-input').focus();
        }
    }

    async function fetchSourceStatus() {
        try {
            const res = await fetch('/api/sources/status');
            if (!res.ok) return;
            const data = await res.json();
            if (!data.ok || !data.status) return;
            const st = data.status;
            const c = st.counts || {};

            const dot = el('sync-dot');
            const label = el('sync-label');
            const counts = el('sync-counts');
            const barWrap = el('sync-bar-wrap');
            const bar = el('sync-bar');

            const isReady = c.quran >= 6236 && c.bukhari >= 5000 && c.muslim >= 4000 && c.abudawud >= 3500 && c.tirmidhi >= 3000 && c.nasai >= 4000 && c.ibnmajah >= 3500;
            dot.classList.toggle('ready', isReady && !st.running);
            if (st.running) {
                label.textContent = `Sinkronisasi (${st.progress || 0}%)`;
                barWrap.classList.remove('hidden');
                bar.style.width = `${st.progress || 0}%`;
            } else if (isReady) {
                label.textContent = 'Indeks Kutubus Sittah Siap';
                barWrap.classList.add('hidden');
            } else {
                label.textContent = 'Indeks Belum Lengkap';
                barWrap.classList.add('hidden');
            }
            counts.textContent = `Qur'an ${c.quran || 0} · Shahih/Hasan ${(c.hadith_valid || c.hadith_total || 0).toLocaleString('id-ID')}`;

            // Update admin source tab if visible
            if (el('stat-quran')) {
                el('stat-quran').textContent = (c.quran || 0).toLocaleString('id-ID');
                el('stat-bukhari').textContent = (c.bukhari || 0).toLocaleString('id-ID');
                el('stat-muslim').textContent = (c.muslim || 0).toLocaleString('id-ID');
                if (el('stat-sunan')) el('stat-sunan').textContent = (c.sunan_total || 0).toLocaleString('id-ID');
                if (el('stat-abudawud')) el('stat-abudawud').textContent = (c.abudawud || 0).toLocaleString('id-ID');
                if (el('stat-tirmidhi')) el('stat-tirmidhi').textContent = (c.tirmidhi || 0).toLocaleString('id-ID');
                if (el('stat-nasai')) el('stat-nasai').textContent = (c.nasai || 0).toLocaleString('id-ID');
                if (el('stat-ibnmajah')) el('stat-ibnmajah').textContent = (c.ibnmajah || 0).toLocaleString('id-ID');
                if (el('stat-hadith-valid')) el('stat-hadith-valid').textContent = (c.hadith_valid || 0).toLocaleString('id-ID');
                if (el('stat-hadith-filtered')) el('stat-hadith-filtered').textContent = (c.hadith_filtered || 0).toLocaleString('id-ID');
                if (el('stat-tafsir')) el('stat-tafsir').textContent = (c.tafsir_cache || 0).toLocaleString('id-ID');
                el('stat-rumaysho').textContent = (c.rumaysho_cache || 0).toLocaleString('id-ID');
                if (el('stat-almanhaj')) el('stat-almanhaj').textContent = (c.almanhaj_cache || 0).toLocaleString('id-ID');
                el('stat-sync-msg').textContent = `Status: ${st.message || 'Siap'}${c.last_sync_at ? ' · Terakhir: ' + c.last_sync_at.slice(0, 16).replace('T', ' ') : ''}`;
            }

            if (st.running && !state.syncPollTimer) {
                state.syncPollTimer = setInterval(fetchSourceStatus, 2500);
            } else if (!st.running && state.syncPollTimer) {
                clearInterval(state.syncPollTimer);
                state.syncPollTimer = null;
            }
        } catch (_) {}
    }

    function autoResizeInput() {
        const ta = el('chat-input');
        ta.style.height = 'auto';
        ta.style.height = `${Math.min(ta.scrollHeight, 150)}px`;
    }

    function setDesktopSidebarCollapsed(collapsed) {
        const layout = document.querySelector('.app-layout');
        if (!layout) return;
        layout.classList.toggle('sidebar-collapsed', Boolean(collapsed));
        localStorage.setItem('kaidah_sidebar_collapsed', collapsed ? '1' : '0');
    }

    function toggleSidebar() {
        const layout = document.querySelector('.app-layout');
        if (!layout || window.innerWidth <= 820) {
            if (el('sidebar').classList.contains('open')) closeMobileSidebar();
            else openMobileSidebar();
        } else {
            setDesktopSidebarCollapsed(!layout.classList.contains('sidebar-collapsed'));
        }
    }

    function openMobileOptionsSheet() {
        const sheet = el('mobile-options-sheet');
        const bd = el('mobile-options-backdrop');
        const btn = el('btn-mobile-options');
        if (!sheet || !bd) return;
        sheet.classList.remove('hidden');
        bd.classList.remove('hidden');
        if (btn) btn.setAttribute('aria-expanded', 'true');
    }

    function closeMobileOptionsSheet() {
        const sheet = el('mobile-options-sheet');
        const bd = el('mobile-options-backdrop');
        const btn = el('btn-mobile-options');
        if (!sheet || !bd) return;
        sheet.classList.add('hidden');
        bd.classList.add('hidden');
        if (btn) btn.setAttribute('aria-expanded', 'false');
    }

    function openMobileSidebar() {
        el('sidebar').classList.add('open');
        el('sidebar-backdrop').classList.remove('hidden');
    }

    function closeMobileSidebar() {
        el('sidebar').classList.remove('open');
        el('sidebar-backdrop').classList.add('hidden');
    }

    function showAlert(id, msg, type = 'error') {
        const box = el(id);
        box.textContent = msg;
        box.className = `alert ${type === 'ok' ? 'alert-ok' : 'alert-error'}`;
        box.classList.remove('hidden');
    }

    function hideAlert(id) {
        el(id).classList.add('hidden');
    }

    // Admin panel functions
    async function loadAdminUsers() {
        const res = await fetch('/api/admin/users');
        if (!res.ok) return;
        const data = await res.json();
        const tbody = el('admin-users-tbody');
        tbody.innerHTML = (data.users || []).map(u => `
            <tr>
                <td><strong>${escapeHtml(u.username)}</strong></td>
                <td>${escapeHtml(u.display_name)}</td>
                <td><span class="badge ${u.role === 'admin' ? 'badge-admin' : 'badge-standard'}">${escapeHtml(u.role)}</span></td>
                <td><span class="badge ${u.is_active ? 'badge-admin' : 'badge-off'}">${u.is_active ? 'Aktif' : 'Nonaktif'}</span></td>
                <td>${u.last_login_at ? escapeHtml(u.last_login_at.slice(0, 16).replace('T', ' ')) : '-'}</td>
                <td>
                    ${u.id !== state.user.id ? `
                        <button type="button" class="btn btn-secondary btn-sm" data-toggle-user="${u.id}" data-active="${u.is_active ? '1' : '0'}">${u.is_active ? 'Nonaktifkan' : 'Aktifkan'}</button>
                        <button type="button" class="btn btn-danger-outline btn-sm" data-del-user="${u.id}">Hapus</button>
                    ` : '<span class="muted-note">Anda</span>'}
                </td>
            </tr>
        `).join('');

        tbody.querySelectorAll('[data-toggle-user]').forEach(btn => {
            btn.addEventListener('click', async () => {
                const nextActive = btn.dataset.active !== '1';
                const r = await fetch(`/api/admin/users/${btn.dataset.toggleUser}`, {
                    method: 'PATCH',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ is_active: nextActive })
                });
                const d = await r.json().catch(() => ({}));
                if (!r.ok) showAlert('admin-alert', d.error || 'Gagal memperbarui user.');
                else { showAlert('admin-alert', 'Status user diperbarui.', 'ok'); loadAdminUsers(); }
            });
        });

        tbody.querySelectorAll('[data-del-user]').forEach(btn => {
            btn.addEventListener('click', async () => {
                if (!confirm('Hapus pengguna ini?')) return;
                const r = await fetch(`/api/admin/users/${btn.dataset.delUser}`, { method: 'DELETE' });
                const d = await r.json().catch(() => ({}));
                if (!r.ok) showAlert('admin-alert', d.error || 'Gagal menghapus user.');
                else { showAlert('admin-alert', 'User berhasil dihapus.', 'ok'); loadAdminUsers(); }
            });
        });
    }

    async function loadAdminGateways() {
        const res = await fetch('/api/admin/gateways');
        if (!res.ok) return;
        const data = await res.json();
        const cfg = data.config || {};
        const list = el('gateway-list');
        list.innerHTML = (cfg.gateways || []).map(g => `
            <div class="gw-card ${g.id === cfg.active_gateway_id ? 'active' : ''}">
                <div>
                    <div class="gw-title">${escapeHtml(g.name)} ${g.id === cfg.active_gateway_id ? '<span class="badge badge-admin">Aktif</span>' : ''}</div>
                    <div class="gw-meta">${escapeHtml(g.base_url)} · Model: ${escapeHtml(g.models?.medium || g.models?.low || '-')} · Key: ${escapeHtml(g.api_key_masked || 'none')}</div>
                </div>
                <div class="gw-actions">
                    <button type="button" class="btn btn-secondary btn-sm" data-probe-gw="${escapeHtml(g.id)}">Uji Koneksi</button>
                    ${g.id !== cfg.active_gateway_id ? `<button type="button" class="btn btn-primary btn-sm" data-active-gw="${escapeHtml(g.id)}">Aktifkan</button>` : ''}
                </div>
            </div>
        `).join('');

        list.querySelectorAll('[data-probe-gw]').forEach(btn => {
            btn.addEventListener('click', async () => {
                btn.disabled = true;
                btn.textContent = 'Menguji...';
                try {
                    const r = await fetch('/api/admin/gateways/probe', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ id: btn.dataset.probeGw })
                    });
                    const d = await r.json();
                    showAlert('admin-alert', d.message || (d.ok ? 'Terhubung.' : 'Gagal terhubung.'), d.ok ? 'ok' : 'error');
                } finally {
                    btn.disabled = false;
                    btn.textContent = 'Uji Koneksi';
                }
            });
        });

        list.querySelectorAll('[data-active-gw]').forEach(btn => {
            btn.addEventListener('click', async () => {
                const r = await fetch('/api/admin/gateways/active', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ id: btn.dataset.activeGw })
                });
                const d = await r.json().catch(() => ({}));
                if (r.ok && d.ok) {
                    showAlert('admin-alert', 'Gateway aktif berhasil diubah.', 'ok');
                    loadAdminGateways();
                } else {
                    showAlert('admin-alert', d.error || 'Gagal mengganti gateway aktif.');
                }
            });
        });
    }

    function renderQrCode(containerEl, url, size = 200) {
        if (!containerEl || !window.QRCode || !url) return;
        containerEl.innerHTML = '';
        try {
            new window.QRCode(containerEl, {
                text: String(url),
                width: size,
                height: size,
                colorDark: '#1c2b3a',
                colorLight: '#ffffff',
                correctLevel: window.QRCode.CorrectLevel.M
            });
        } catch (_) {}
    }

    function buildApkDownloadUrl(config) {
        const base = (config && config.server_url) ? String(config.server_url).trim().replace(/\/+$/, '') : window.location.origin;
        return `${base}/download/kaidah.apk`;
    }

    async function loadAdminAppConfig() {
        try {
            const r = await fetch('/api/app-config');
            if (!r.ok) return;
            const d = await r.json();
            if (!d.ok) return;
            state.appConfig = d;
            el('app-server-url').value = d.server_url || '';
            el('app-fallback-url').value = d.fallback_url || '';
            const statusText = el('apk-status-text');
            const dlBtn = el('btn-download-apk');
            const adminQr = el('admin-apk-qr');
            const apkUrl = buildApkDownloadUrl(d);
            if (d.apk_available) {
                const mb = (Number(d.apk_size_bytes || 0) / (1024 * 1024)).toFixed(2).replace('.', ',');
                statusText.textContent = `Siap diunduh (${mb} MB) · Versi ${d.app_version || '1.0.2'}`;
                dlBtn.classList.remove('hidden');
                if (adminQr) {
                    adminQr.classList.remove('hidden');
                    renderQrCode(adminQr, apkUrl, 84);
                }
            } else {
                statusText.textContent = 'File APK belum tersedia di server.';
                dlBtn.classList.add('hidden');
                if (adminQr) adminQr.classList.add('hidden');
            }
        } catch (_) {}
    }

    async function openApkQrModal() {
        const modal = el('modal-apk-qr');
        if (!modal) return;
        modal.classList.remove('hidden');
        try {
            if (!state.appConfig) {
                const r = await fetch('/api/app-config');
                if (r.ok) {
                    const d = await r.json();
                    if (d && d.ok) state.appConfig = d;
                }
            }
        } catch (_) {}
        const cfg = state.appConfig || {};
        const apkUrl = buildApkDownloadUrl(cfg);
        const mb = cfg.apk_size_bytes ? (Number(cfg.apk_size_bytes) / (1024 * 1024)).toFixed(2).replace('.', ',') : '-';
        if (el('apk-qr-meta')) {
            el('apk-qr-meta').textContent = `Versi ${cfg.app_version || '1.0.2'} · ${mb} MB`;
        }
        if (el('apk-qr-url')) {
            el('apk-qr-url').textContent = apkUrl;
        }
        renderQrCode(el('apk-qr-box'), apkUrl, 200);
    }

    function bindEvents() {
        el('btn-new-chat').addEventListener('click', startNewChat);
        el('btn-new-chat-top').addEventListener('click', startNewChat);
        el('btn-open-sidebar').addEventListener('click', () => {
            if (!document.querySelector('.app-layout') || window.innerWidth <= 820) openMobileSidebar();
            else setDesktopSidebarCollapsed(false);
        });
        el('btn-close-sidebar').addEventListener('click', () => {
            if (!document.querySelector('.app-layout') || window.innerWidth <= 820) closeMobileSidebar();
            else setDesktopSidebarCollapsed(true);
        });
        el('sidebar-backdrop').addEventListener('click', closeMobileSidebar);

        if (el('btn-mobile-options')) {
            el('btn-mobile-options').addEventListener('click', openMobileOptionsSheet);
        }
        if (el('btn-close-options')) {
            el('btn-close-options').addEventListener('click', closeMobileOptionsSheet);
        }
        if (el('mobile-options-backdrop')) {
            el('mobile-options-backdrop').addEventListener('click', closeMobileOptionsSheet);
        }

        if (window.KaidahApp && typeof window.KaidahApp.openServerSettings === 'function') {
            const btnSrv = el('btn-android-server');
            if (btnSrv) {
                btnSrv.classList.remove('hidden');
                btnSrv.addEventListener('click', () => window.KaidahApp.openServerSettings());
            }
        }

        el('btn-toggle-theme').addEventListener('click', () => {
            applyTheme(document.documentElement.classList.contains('dark') ? 'light' : 'dark');
        });

        el('btn-logout').addEventListener('click', async () => {
            await fetch('/api/logout', { method: 'POST' });
            window.location.href = '/login.html';
        });

        document.querySelectorAll('.starter-card').forEach(btn => {
            btn.addEventListener('click', () => sendMessage(btn.dataset.prompt));
        });

        document.querySelectorAll('.source-pill').forEach(btn => {
            btn.addEventListener('click', () => {
                const key = btn.dataset.source;
                const next = !state.sources[key];
                // Keep at least one source enabled
                const othersActive = Object.keys(state.sources).some(k => k !== key && state.sources[k]);
                if (!next && !othersActive) return;
                state.sources[key] = next;
                btn.classList.toggle('active', next);
                btn.setAttribute('aria-pressed', String(next));
            });
        });

        document.querySelectorAll('.mode-pill').forEach(btn => {
            btn.classList.toggle('active', btn.dataset.mode === state.mode);
            btn.setAttribute('aria-pressed', String(btn.dataset.mode === state.mode));
            btn.addEventListener('click', () => {
                state.mode = btn.dataset.mode === 'fast' ? 'fast' : 'deep';
                localStorage.setItem('kaidah_mode', state.mode);
                document.querySelectorAll('.mode-pill').forEach(b => {
                    const active = b.dataset.mode === state.mode;
                    b.classList.toggle('active', active);
                    b.setAttribute('aria-pressed', String(active));
                });
            });
        });

        el('chat-scroll').addEventListener('scroll', () => {
            state.userScrolledUp = !isNearBottom(120);
            updateScrollButton();
        });
        el('btn-scroll-bottom').addEventListener('click', () => scrollToBottom(true));

        el('chat-input').addEventListener('input', autoResizeInput);
        el('chat-input').addEventListener('keydown', (e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                if (!state.streaming) sendMessage(el('chat-input').value);
            }
        });
        el('chat-form').addEventListener('submit', (e) => {
            e.preventDefault();
            if (state.streaming && state.abortController) {
                if (state.activeSessionId) {
                    fetch('/api/chat/stop', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ session_id: state.activeSessionId })
                    }).catch(() => {});
                }
                state.abortController.abort();
                return;
            }
            sendMessage(el('chat-input').value);
        });

        // Modals close
        document.querySelectorAll('[data-close-modal]').forEach(btn => {
            btn.addEventListener('click', () => el(btn.dataset.closeModal).classList.add('hidden'));
        });

        if (el('btn-sidebar-apk')) {
            el('btn-sidebar-apk').addEventListener('click', openApkQrModal);
        }
        if (el('btn-copy-apk-link')) {
            el('btn-copy-apk-link').addEventListener('click', (e) => {
                const apkUrl = buildApkDownloadUrl(state.appConfig);
                copyTextToClipboard(apkUrl, e.currentTarget);
            });
        }

        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape') {
                el('modal-password').classList.add('hidden');
                el('modal-admin').classList.add('hidden');
                if (el('modal-apk-qr')) el('modal-apk-qr').classList.add('hidden');
                closeMobileOptionsSheet();
                closeMobileSidebar();
            } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'b') {
                e.preventDefault();
                toggleSidebar();
            }
        });

        // Password modal
        el('btn-open-password').addEventListener('click', () => {
            hideAlert('pwd-alert');
            el('form-password').reset();
            el('modal-password').classList.remove('hidden');
        });
        el('form-password').addEventListener('submit', async (e) => {
            e.preventDefault();
            const r = await fetch('/api/me/password', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    old_password: el('old-password').value,
                    new_password: el('new-password').value
                })
            });
            const d = await r.json().catch(() => ({}));
            if (!r.ok || !d.ok) showAlert('pwd-alert', d.error || 'Gagal memperbarui password.');
            else {
                showAlert('pwd-alert', d.message || 'Password berhasil diperbarui.', 'ok');
                el('form-password').reset();
            }
        });

        // Admin modal
        el('btn-open-admin').addEventListener('click', () => {
            hideAlert('admin-alert');
            el('modal-admin').classList.remove('hidden');
            loadAdminUsers();
            loadAdminGateways();
            loadAdminAppConfig();
            fetchSourceStatus();
        });

        el('form-app-config').addEventListener('submit', async (e) => {
            e.preventDefault();
            const r = await fetch('/api/admin/app-config', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    server_url: el('app-server-url').value.trim(),
                    fallback_url: el('app-fallback-url').value.trim()
                })
            });
            const d = await r.json().catch(() => ({}));
            if (!r.ok || !d.ok) showAlert('admin-alert', d.error || 'Gagal menyimpan domain aplikasi.');
            else {
                showAlert('admin-alert', d.message || 'Pengaturan domain disimpan.', 'ok');
                loadAdminAppConfig();
            }
        });

        document.querySelectorAll('.tab-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                hideAlert('admin-alert');
                document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
                document.querySelectorAll('.tab-panel').forEach(p => p.classList.add('hidden'));
                btn.classList.add('active');
                el(`tab-${btn.dataset.tab}`).classList.remove('hidden');
            });
        });

        el('form-create-user').addEventListener('submit', async (e) => {
            e.preventDefault();
            const r = await fetch('/api/admin/users', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    username: el('new-user-username').value.trim(),
                    display_name: el('new-user-name').value.trim(),
                    password: el('new-user-pass').value,
                    role: el('new-user-role').value
                })
            });
            const d = await r.json().catch(() => ({}));
            if (!r.ok || !d.ok) showAlert('admin-alert', d.error || 'Gagal menambah user.');
            else {
                showAlert('admin-alert', 'User berhasil ditambahkan.', 'ok');
                el('form-create-user').reset();
                loadAdminUsers();
            }
        });

        el('form-gateway').addEventListener('submit', async (e) => {
            e.preventDefault();
            const model = el('gw-model').value.trim();
            const r = await fetch('/api/admin/gateways', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    name: el('gw-name').value.trim(),
                    type: el('gw-type').value,
                    base_url: el('gw-url').value.trim(),
                    api_key: el('gw-key').value.trim(),
                    priority: Number(el('gw-priority').value || 1),
                    models: { low: model, medium: model, high: model }
                })
            });
            const d = await r.json().catch(() => ({}));
            if (!r.ok || !d.ok) showAlert('admin-alert', d.error || 'Gagal menyimpan gateway.');
            else {
                showAlert('admin-alert', 'Gateway berhasil disimpan.', 'ok');
                el('form-gateway').reset();
                loadAdminGateways();
            }
        });

        const triggerSync = async (force) => {
            const r = await fetch('/api/admin/sources/sync', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ force })
            });
            const d = await r.json().catch(() => ({}));
            showAlert('admin-alert', d.message || d.error || 'Permintaan dikirim.', r.ok ? 'ok' : 'error');
            fetchSourceStatus();
        };
        el('btn-sync-missing').addEventListener('click', () => triggerSync(false));
        el('btn-sync-force').addEventListener('click', () => triggerSync(true));
    }

    async function init() {
        applyTheme(localStorage.getItem('kaidah_theme') === 'dark' ? 'dark' : 'light');
        if (window.innerWidth > 820 && localStorage.getItem('kaidah_sidebar_collapsed') === '1') {
            setDesktopSidebarCollapsed(true);
        }
        bindEvents();
        refreshIcons();

        const meRes = await fetch('/api/me');
        if (meRes.status === 401) {
            window.location.href = '/login.html';
            return;
        }
        const meData = await meRes.json();
        if (!meData.ok || !meData.user) {
            window.location.href = '/login.html';
            return;
        }
        state.user = meData.user;
        el('user-display-name').textContent = state.user.display_name || state.user.username;
        el('user-role-badge').textContent = state.user.role;
        el('user-avatar').textContent = String(state.user.display_name || state.user.username).charAt(0).toUpperCase();
        if (state.user.role === 'admin') {
            el('btn-open-admin').classList.remove('hidden');
        }

        await Promise.all([loadSessions(), fetchSourceStatus()]);

        const sidebarApk = el('btn-sidebar-apk');
        if (sidebarApk && !window.KaidahApp) {
            fetch('/api/app-config')
                .then(r => r.ok ? r.json() : null)
                .then(d => {
                    if (d && d.ok) {
                        state.appConfig = d;
                        if (d.apk_available) {
                            sidebarApk.classList.remove('hidden');
                        }
                    }
                })
                .catch(() => {});
        }
    }

    init();
})();
