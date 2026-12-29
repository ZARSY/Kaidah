import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../models/kaidah_models.dart';
import '../services/app_updater.dart';
import '../services/daily_store.dart';
import '../services/kaidah_api.dart';
import '../theme/kaidah_theme.dart';
import '../widgets/kaidah_markdown.dart';
import 'admin_screen.dart';
import 'daily_screen.dart';
import 'settings_screen.dart';

class _QuickAction {
  final String title;
  final String subtitle;
  final String prompt;
  final IconData icon;
  final Color color;
  final Color bg;

  const _QuickAction({
    required this.title,
    required this.subtitle,
    required this.prompt,
    required this.icon,
    required this.color,
    required this.bg,
  });
}

class MainShell extends StatefulWidget {
  final KaidahApi api;
  final KaidahUser user;
  final bool isDarkMode;
  final Future<void> Function() onToggleTheme;
  final Future<void> Function() onLogout;

  const MainShell({
    super.key,
    required this.api,
    required this.user,
    required this.isDarkMode,
    required this.onToggleTheme,
    required this.onLogout,
  });

  @override
  State<MainShell> createState() => _MainShellState();
}

class _MainShellState extends State<MainShell> {
  final _inputCtrl = TextEditingController();
  final _searchCtrl = TextEditingController();
  final _scrollCtrl = ScrollController();
  final _sourcesFilter = ChatSourcesFilter();

  int _tab = 0; // 0: Beranda, 1: Obrolan, 2: Akun, 3: Harian
  int _dailyDone = 0;
  int _dailyTotal = DailyStore.defaultChecklistItems.length;
  bool _showSearch = false;
  String _searchQuery = '';

  List<ChatSessionSummary> _sessions = [];
  List<KaidahMessage> _messages = [];
  String? _currentSessionId;
  String _currentTitle = 'Obrolan Baru';
  String _mode = 'deep';

  bool _loadingSessions = false;
  bool _loadingMessages = false;
  bool _isStreaming = false;
  bool _manualStop = false;
  bool _streamCompleted = false;
  bool _userScrolledUp = false;
  ChatStreamHandle? _streamHandle;

  AppUpdateInfo? _updateInfo;
  bool _checkingUpdate = false;

  @override
  void initState() {
    super.initState();
    _scrollCtrl.addListener(_onScrollChanged);
    _loadSessions();
    _loadDailySummary();
    _checkUpdate(silent: true);
  }

  Future<void> _loadDailySummary() async {
    final items = await DailyStore.getAllChecklistItems();
    final done = await DailyStore.getChecklistDone();
    if (!mounted) return;
    setState(() {
      _dailyTotal = items.length;
      _dailyDone = items.where((e) => done.contains(e.id)).length;
    });
  }

  void _onScrollChanged() {
    if (!_scrollCtrl.hasClients) return;
    final dist = _scrollCtrl.position.maxScrollExtent - _scrollCtrl.position.pixels;
    final nextUp = dist > 120;
    if (nextUp != _userScrolledUp && mounted) {
      setState(() => _userScrolledUp = nextUp);
    }
  }

  Future<void> _checkUpdate({bool silent = false}) async {
    if (_checkingUpdate) return;
    setState(() => _checkingUpdate = true);
    try {
      final info = await AppUpdater.checkForUpdate(widget.api);
      if (!mounted) return;
      setState(() => _updateInfo = info);
      if (!silent) {
        if (info.hasUpdate) {
          _openUpdateSheet(info);
        } else {
          _toast('Aplikasi sudah versi terbaru (v${info.localVersion}).');
        }
      }
    } catch (e) {
      if (!silent) _toast('Gagal memeriksa pembaruan: $e');
    } finally {
      if (mounted) setState(() => _checkingUpdate = false);
    }
  }

  void _openUpdateSheet(AppUpdateInfo info) {
    double progress = 0.0;
    bool downloading = false;
    String? errMsg;

    showModalBottomSheet<void>(
      context: context,
      isDismissible: true,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setSheet) {
          final c = KaidahColors.of(ctx);
          return SafeArea(
            child: Padding(
              padding: const EdgeInsets.fromLTRB(20, 12, 20, 22),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Center(
                    child: Container(
                      width: 40,
                      height: 4,
                      decoration: BoxDecoration(color: c.border, borderRadius: BorderRadius.circular(2)),
                    ),
                  ),
                  const SizedBox(height: 16),
                  Row(
                    children: [
                      Container(
                        width: 42,
                        height: 42,
                        decoration: BoxDecoration(color: c.primarySoft, borderRadius: BorderRadius.circular(12)),
                        child: Icon(Icons.system_update_rounded, color: c.primary, size: 22),
                      ),
                      const SizedBox(width: 12),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              info.hasUpdate ? 'Pembaruan Tersedia' : 'Sudah Versi Terbaru',
                              style: TextStyle(fontSize: 17, fontWeight: FontWeight.w700, color: c.text),
                            ),
                            Text(
                              'v${info.localVersion} → v${info.remoteVersion} · ${info.formattedSize}',
                              style: TextStyle(fontSize: 12.5, color: c.muted),
                            ),
                          ],
                        ),
                      ),
                    ],
                  ),
                  if (info.releaseNotes.isNotEmpty) ...[
                    const SizedBox(height: 14),
                    Container(
                      padding: const EdgeInsets.all(12),
                      decoration: BoxDecoration(
                        color: c.surfaceAlt,
                        borderRadius: BorderRadius.circular(12),
                      ),
                      child: Text(info.releaseNotes, style: TextStyle(fontSize: 13, color: c.text, height: 1.45)),
                    ),
                  ],
                  if (downloading) ...[
                    const SizedBox(height: 16),
                    ClipRRect(
                      borderRadius: BorderRadius.circular(6),
                      child: LinearProgressIndicator(
                        value: progress > 0 ? progress : null,
                        minHeight: 8,
                        backgroundColor: c.surfaceAlt,
                        color: c.primary,
                      ),
                    ),
                    const SizedBox(height: 6),
                    Text(
                      progress > 0 ? 'Mengunduh ${(progress * 100).round()}%...' : 'Menyiapkan unduhan...',
                      textAlign: TextAlign.center,
                      style: TextStyle(fontSize: 12.5, color: c.muted),
                    ),
                  ],
                  if (errMsg != null) ...[
                    const SizedBox(height: 12),
                    Container(
                      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
                      decoration: BoxDecoration(color: c.dangerBg, borderRadius: BorderRadius.circular(12)),
                      child: Text(errMsg!, style: TextStyle(fontSize: 12.5, color: c.danger)),
                    ),
                  ],
                  const SizedBox(height: 16),
                  if (info.hasUpdate)
                    Row(
                      children: [
                        Expanded(
                          child: OutlinedButton(
                            onPressed: downloading
                                ? null
                                : () => AppUpdater.openExternalUrl(info.apkFullUrl),
                            child: const Text('Browser'),
                          ),
                        ),
                        const SizedBox(width: 10),
                        Expanded(
                          flex: 2,
                          child: ElevatedButton(
                            onPressed: downloading
                                ? null
                                : () async {
                                    setSheet(() {
                                      downloading = true;
                                      progress = 0;
                                      errMsg = null;
                                    });
                                    try {
                                      await AppUpdater.downloadAndInstall(
                                        fullUrl: info.apkFullUrl,
                                        onProgress: (p) {
                                          if (ctx.mounted) setSheet(() => progress = p);
                                        },
                                      );
                                      if (ctx.mounted) Navigator.of(ctx).pop();
                                    } catch (e) {
                                      if (ctx.mounted) {
                                        setSheet(() {
                                          downloading = false;
                                          errMsg = e.toString();
                                        });
                                      }
                                    }
                                  },
                            child: Text(downloading ? 'Mengunduh...' : 'Unduh & Pasang'),
                          ),
                        ),
                      ],
                    )
                  else
                    ElevatedButton(
                      onPressed: () => Navigator.of(ctx).pop(),
                      child: const Text('Tutup'),
                    ),
                ],
              ),
            ),
          );
        },
      ),
    );
  }

  @override
  void dispose() {
    _streamHandle?.cancel();
    _scrollCtrl.removeListener(_onScrollChanged);
    _inputCtrl.dispose();
    _searchCtrl.dispose();
    _scrollCtrl.dispose();
    super.dispose();
  }

  void _toast(String msg) {
    if (!mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(msg)));
  }

  bool get _hasCustomSources =>
      !_sourcesFilter.quran || !_sourcesFilter.hadith || !_sourcesFilter.rumaysho || !_sourcesFilter.almanhaj;

  List<_QuickAction> _quickActions(KaidahColors c) => [
        _QuickAction(
          title: 'Hukum & keutamaan shalat tahajud',
          subtitle: 'Fiqih ibadah',
          prompt: 'Bagaimana hukum dan keutamaan shalat tahajud menurut dalil shahih?',
          icon: Icons.menu_book_outlined,
          color: c.primary,
          bg: c.primarySoft,
        ),
        _QuickAction(
          title: 'Cek derajat puasa khusus Rajab',
          subtitle: 'Cek hadits',
          prompt: 'Apakah hadits tentang keutamaan puasa khusus bulan Rajab itu shahih?',
          icon: Icons.verified_outlined,
          color: c.primary,
          bg: c.primarySoft,
        ),
        _QuickAction(
          title: 'Syarat diterimanya taubat nasuha',
          subtitle: 'Al-Qur\'an & tafsir',
          prompt: 'Jelaskan syarat diterimanya taubat nasuha beserta ayat Al-Qur\'annya.',
          icon: Icons.article_outlined,
          color: c.primary,
          bg: c.primarySoft,
        ),
      ];

  String _formatForWhatsApp(String md) {
    var out = md.replaceAll('\r\n', '\n');
    out = out.replaceAllMapped(RegExp(r'^#{1,3}\s+(.+)$', multiLine: true), (m) => '*${m.group(1)!.trim()}*');
    out = out.replaceAllMapped(RegExp(r'\*\*([^*]+)\*\*'), (m) => '*${m.group(1)}*');
    out = out.replaceAllMapped(RegExp(r'\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)'), (m) => '${m.group(1)} (${m.group(2)})');
    out = out.replaceAll(RegExp(r'\n{3,}'), '\n\n');
    return out.trim();
  }

  void _scrollToBottom({bool animate = true}) {
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!_scrollCtrl.hasClients) return;
      final target = _scrollCtrl.position.maxScrollExtent;
      if (animate) {
        _scrollCtrl.animateTo(target, duration: const Duration(milliseconds: 220), curve: Curves.easeOut);
      } else {
        _scrollCtrl.jumpTo(target);
      }
      if (_userScrolledUp && mounted) {
        setState(() => _userScrolledUp = false);
      }
    });
  }

  Future<void> _loadSessions() async {
    setState(() => _loadingSessions = true);
    try {
      final list = await widget.api.listSessions();
      if (!mounted) return;
      setState(() => _sessions = list);
    } on KaidahApiException catch (e) {
      if (e.statusCode == 401) {
        await widget.onLogout();
        return;
      }
      _toast(e.message);
    } finally {
      if (mounted) setState(() => _loadingSessions = false);
    }
  }

  Future<void> _openSession(ChatSessionSummary s) async {
    _streamHandle?.cancel();
    setState(() {
      _currentSessionId = s.id;
      _currentTitle = s.title;
      _tab = 1;
      _loadingMessages = true;
      _isStreaming = false;
    });
    try {
      final msgs = await widget.api.getSessionMessages(s.id);
      if (!mounted) return;
      setState(() => _messages = msgs);
      _scrollToBottom(animate: false);
    } on KaidahApiException catch (e) {
      _toast(e.message);
    } finally {
      if (mounted) setState(() => _loadingMessages = false);
    }
  }

  void _startNewChat({bool openChat = true}) {
    _streamHandle?.cancel();
    setState(() {
      _currentSessionId = null;
      _currentTitle = 'Obrolan Baru';
      _messages = [];
      _isStreaming = false;
      if (openChat) _tab = 1;
    });
  }

  Future<void> _deleteSession(ChatSessionSummary s) async {
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Hapus Obrolan?', style: TextStyle(fontSize: 16, fontWeight: FontWeight.w700)),
        content: Text('Riwayat "${s.title}" akan dihapus permanen.'),
        actions: [
          TextButton(onPressed: () => Navigator.of(ctx).pop(false), child: const Text('Batal')),
          TextButton(
            onPressed: () => Navigator.of(ctx).pop(true),
            child: Text('Hapus', style: TextStyle(color: KaidahColors.of(ctx).danger)),
          ),
        ],
      ),
    );
    if (ok != true) return;
    try {
      await widget.api.deleteSession(s.id);
      if (_currentSessionId == s.id) {
        _startNewChat(openChat: false);
      }
      await _loadSessions();
    } on KaidahApiException catch (e) {
      _toast(e.message);
    }
  }

  Future<void> _sendMessage([String? preset]) async {
    final text = (preset ?? _inputCtrl.text).trim();
    if (text.isEmpty || _isStreaming) return;
    if (!_sourcesFilter.anyEnabled) {
      _toast('Aktifkan minimal satu sumber rujukan.');
      return;
    }

    FocusScope.of(context).unfocus();
    if (preset == null) _inputCtrl.clear();

    final now = DateTime.now().toIso8601String();
    final assistantMsg = KaidahMessage(
      role: 'assistant',
      content: '',
      createdAt: now,
      statusText: 'Menelusuri dalil...',
      isStreaming: true,
    );

    setState(() {
      _tab = 1;
      _messages.add(KaidahMessage(role: 'user', content: text, createdAt: now));
      _messages.add(assistantMsg);
      _isStreaming = true;
      _manualStop = false;
      _streamCompleted = false;
    });
    _scrollToBottom();

    void handleEvent(SseEvent ev) {
      if (!mounted) return;
      setState(() {
        switch (ev.event) {
          case 'session':
            _currentSessionId = (ev.data['id'] ?? _currentSessionId)?.toString();
            final t = (ev.data['title'] ?? '').toString().trim();
            if (t.isNotEmpty) _currentTitle = t;
            break;
          case 'status':
            assistantMsg.statusText = (ev.data['message'] ?? ev.data['text'] ?? '').toString();
            break;
          case 'step':
            final rawSteps = ev.data['steps'];
            if (rawSteps is List) {
              assistantMsg.steps = rawSteps.whereType<Map>().map((m) => Map<String, dynamic>.from(m)).toList();
            }
            break;
          case 'sources':
            assistantMsg.sources = ev.data;
            break;
          case 'delta':
            assistantMsg.content += (ev.data['content'] ?? '').toString();
            assistantMsg.statusText = '';
            break;
          case 'done':
            _streamCompleted = true;
            assistantMsg.isStreaming = false;
            assistantMsg.statusText = '';
            if (ev.data['usage'] is Map) {
              assistantMsg.usage = Map<String, dynamic>.from(ev.data['usage'] as Map);
            }
            if (ev.data['meta'] is Map) {
              assistantMsg.meta = Map<String, dynamic>.from(ev.data['meta'] as Map);
            }
            if (ev.data['steps'] is List) {
              assistantMsg.steps = (ev.data['steps'] as List)
                  .whereType<Map>()
                  .map((m) => Map<String, dynamic>.from(m))
                  .toList();
            }
            break;
          case 'error':
            _streamCompleted = true;
            assistantMsg.isStreaming = false;
            assistantMsg.isError = true;
            assistantMsg.statusText = '';
            final errMsg = (ev.data['message'] ?? 'Terjadi kesalahan saat memproses jawaban.').toString();
            if (assistantMsg.content.isEmpty) {
              assistantMsg.content = errMsg;
            } else {
              _toast(errMsg);
            }
            break;
        }
      });
      if (ev.event == 'delta' && !_userScrolledUp) {
        _scrollToBottom(animate: false);
      }
    }

    Future<void> attemptResume(int attempt, String lastErr) async {
      const delaysMs = [1500, 2500, 4000, 6000, 6000, 6000, 6000, 6000];
      if (!mounted || _manualStop || _streamCompleted || _currentSessionId == null || attempt >= delaysMs.length) {
        if (!mounted) return;
        setState(() {
          assistantMsg.isStreaming = false;
          assistantMsg.isError = assistantMsg.content.isEmpty;
          assistantMsg.statusText = '';
          if (assistantMsg.content.isEmpty) assistantMsg.content = lastErr;
          _isStreaming = false;
        });
        _toast(lastErr);
        return;
      }

      setState(() {
        assistantMsg.isStreaming = true;
        assistantMsg.statusText = 'Menyambung ulang otomatis (${attempt + 1}/${delaysMs.length})...';
      });
      await Future<void>.delayed(Duration(milliseconds: delaysMs[attempt]));
      if (!mounted || _manualStop || _streamCompleted || _currentSessionId == null) return;

      try {
        _streamHandle = await widget.api.resumeChat(
          sessionId: _currentSessionId!,
          offset: assistantMsg.content.length,
          onEvent: handleEvent,
          onDone: () {
            if (!mounted) return;
            if (_streamCompleted || _manualStop) {
              setState(() {
                assistantMsg.isStreaming = false;
                assistantMsg.statusText = '';
                _isStreaming = false;
              });
              _loadSessions();
            } else {
              attemptResume(attempt + 1, 'Koneksi terputus saat melanjutkan jawaban.');
            }
          },
          onError: (err) => attemptResume(attempt + 1, err),
        );
      } catch (e) {
        attemptResume(attempt + 1, e.toString());
      }
    }

    try {
      _streamHandle = await widget.api.streamChat(
        message: text,
        sessionId: _currentSessionId,
        mode: _mode,
        sources: _sourcesFilter,
        onEvent: handleEvent,
        onDone: () {
          if (!mounted) return;
          if (_streamCompleted || _manualStop) {
            setState(() {
              assistantMsg.isStreaming = false;
              assistantMsg.statusText = '';
              _isStreaming = false;
            });
            _loadSessions();
          } else {
            attemptResume(0, 'Koneksi terputus sebelum jawaban selesai.');
          }
        },
        onError: (err) {
          if (!mounted) return;
          if (_currentSessionId != null && !_manualStop && !_streamCompleted) {
            attemptResume(0, err);
          } else {
            setState(() {
              assistantMsg.isStreaming = false;
              assistantMsg.isError = assistantMsg.content.isEmpty;
              assistantMsg.statusText = '';
              if (assistantMsg.content.isEmpty) assistantMsg.content = err;
              _isStreaming = false;
            });
            _toast(err);
          }
        },
      );
    } catch (e) {
      if (!mounted) return;
      if (_currentSessionId != null && !_manualStop && !_streamCompleted) {
        attemptResume(0, e.toString());
      } else {
        setState(() {
          assistantMsg.isStreaming = false;
          assistantMsg.isError = true;
          assistantMsg.statusText = '';
          assistantMsg.content = e.toString();
          _isStreaming = false;
        });
      }
    }
  }

  void _stopStreaming() {
    _manualStop = true;
    final sid = _currentSessionId;
    if (sid != null) widget.api.stopChat(sid);
    _streamHandle?.cancel();
    setState(() {
      _isStreaming = false;
      for (final m in _messages) {
        if (m.isStreaming) {
          m.isStreaming = false;
          m.statusText = '';
        }
      }
    });
    _loadSessions();
  }

  String _formatTime(String iso) {
    final dt = DateTime.tryParse(iso)?.toLocal();
    if (dt == null) return '';
    return '${dt.hour.toString().padLeft(2, '0')}:${dt.minute.toString().padLeft(2, '0')}';
  }

  String _formatRupiah(num value) {
    if (value <= 0) return 'Rp0';
    if (value < 1) return 'Rp${value.toStringAsFixed(2).replaceAll('.', ',')}';
    final rounded = value.round().toString();
    final buf = StringBuffer();
    for (var i = 0; i < rounded.length; i++) {
      final pos = rounded.length - i;
      buf.write(rounded[i]);
      if (pos > 1 && pos % 3 == 1) buf.write('.');
    }
    return 'Rp$buf';
  }

  int _countSources(Map<String, dynamic>? src) {
    if (src == null) return 0;
    var total = 0;
    for (final k in ['quran', 'hadith', 'rumaysho', 'almanhaj']) {
      final v = src[k];
      if (v is List) total += v.length;
    }
    return total;
  }

  void _openSourcesSheet() {
    showModalBottomSheet<void>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setSheet) {
          final c = KaidahColors.of(ctx);

          void toggle(String key) {
            final next = switch (key) {
              'quran' => !_sourcesFilter.quran,
              'hadith' => !_sourcesFilter.hadith,
              'rumaysho' => !_sourcesFilter.rumaysho,
              'almanhaj' => !_sourcesFilter.almanhaj,
              _ => true,
            };
            if (!next) {
              final count = [
                _sourcesFilter.quran,
                _sourcesFilter.hadith,
                _sourcesFilter.rumaysho,
                _sourcesFilter.almanhaj,
              ].where((v) => v).length;
              if (count <= 1) {
                _toast('Minimal satu sumber harus aktif.');
                return;
              }
            }
            setState(() {
              if (key == 'quran') _sourcesFilter.quran = next;
              if (key == 'hadith') _sourcesFilter.hadith = next;
              if (key == 'rumaysho') _sourcesFilter.rumaysho = next;
              if (key == 'almanhaj') _sourcesFilter.almanhaj = next;
            });
            setSheet(() {});
          }

          Widget row(String key, String title, String sub, IconData icon, Color col, Color bg, bool active) {
            return Container(
              margin: const EdgeInsets.only(bottom: 10),
              decoration: BoxDecoration(
                color: c.surface,
                borderRadius: BorderRadius.circular(16),
                border: Border.all(color: active ? col.withValues(alpha: 0.45) : c.border),
              ),
              child: ListTile(
                shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
                leading: Container(
                  width: 40,
                  height: 40,
                  decoration: BoxDecoration(color: bg, borderRadius: BorderRadius.circular(12)),
                  child: Icon(icon, color: col, size: 20),
                ),
                title: Text(title, style: TextStyle(fontSize: 14.5, fontWeight: FontWeight.w700, color: c.text)),
                subtitle: Text(sub, style: TextStyle(fontSize: 12, color: c.muted)),
                trailing: Switch.adaptive(
                  value: active,
                  activeTrackColor: c.primary,
                  onChanged: (_) => toggle(key),
                ),
                onTap: () => toggle(key),
              ),
            );
          }

          return SafeArea(
            child: Padding(
              padding: const EdgeInsets.fromLTRB(20, 12, 20, 20),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Center(
                    child: Container(
                      width: 40,
                      height: 4,
                      decoration: BoxDecoration(color: c.border, borderRadius: BorderRadius.circular(2)),
                    ),
                  ),
                  const SizedBox(height: 16),
                  Row(
                    children: [
                      Expanded(
                        child: Text('Sumber & Mode', style: TextStyle(fontSize: 17, fontWeight: FontWeight.w700, color: c.text)),
                      ),
                      SegmentedButton<String>(
                        showSelectedIcon: false,
                        style: ButtonStyle(
                          visualDensity: VisualDensity.compact,
                          padding: WidgetStateProperty.all(const EdgeInsets.symmetric(horizontal: 12)),
                        ),
                        segments: const [
                          ButtonSegment(value: 'deep', label: Text('Mendalam', style: TextStyle(fontSize: 12))),
                          ButtonSegment(value: 'fast', label: Text('Cepat', style: TextStyle(fontSize: 12))),
                        ],
                        selected: {_mode},
                        onSelectionChanged: (sel) {
                          setState(() => _mode = sel.first);
                          setSheet(() {});
                        },
                      ),
                    ],
                  ),
                  const SizedBox(height: 14),
                  row('quran', "Al-Qur'an & Tafsir", '6.236 ayat & tafsir Kemenag', Icons.menu_book_rounded, c.primary, c.primarySoft, _sourcesFilter.quran),
                  row('hadith', 'Hadits Shahih & Hasan', 'Kutubus Sittah tersaring ketat', Icons.verified_outlined, c.primary, c.primarySoft, _sourcesFilter.hadith),
                  row('rumaysho', 'Rumaysho.com', 'Artikel fiqih & faedah', Icons.article_outlined, c.primary, c.primarySoft, _sourcesFilter.rumaysho),
                  row('almanhaj', 'Almanhaj.or.id', 'Rujukan manhaj salaf', Icons.library_books_outlined, c.primary, c.primarySoft, _sourcesFilter.almanhaj),
                ],
              ),
            ),
          );
        },
      ),
    );
  }

  void _openReferencesSheet(KaidahMessage msg) {
    showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      builder: (ctx) {
        final c = KaidahColors.of(ctx);
        final src = msg.sources ?? {};
        final children = <Widget>[];

        if (msg.steps.isNotEmpty) {
          children.add(Text('Langkah Penelusuran', style: TextStyle(fontSize: 13, fontWeight: FontWeight.w700, color: c.muted)));
          children.add(const SizedBox(height: 8));
          for (final s in msg.steps) {
            children.add(Padding(
              padding: const EdgeInsets.only(bottom: 6),
              child: Row(
                children: [
                  Icon(
                    s['status'] == 'done' ? Icons.check_circle_rounded : Icons.radio_button_unchecked,
                    size: 16,
                    color: s['status'] == 'done' ? c.success : c.muted,
                  ),
                  const SizedBox(width: 8),
                  Expanded(
                    child: Text(
                      '${s['label'] ?? s['name'] ?? 'Proses'}${s['duration_ms'] != null ? ' · ${((s['duration_ms'] as num) / 1000).toStringAsFixed(1)} dtk' : ''}',
                      style: TextStyle(fontSize: 13, color: c.text),
                    ),
                  ),
                ],
              ),
            ));
          }
          children.add(const SizedBox(height: 12));
        }

        void addGroup(String title, dynamic items, Color col, Color bg) {
          if (items is! List || items.isEmpty) return;
          children.add(Text('$title (${items.length})', style: TextStyle(fontSize: 13, fontWeight: FontWeight.w700, color: c.muted)));
          children.add(const SizedBox(height: 6));
          for (final raw in items) {
            if (raw is! Map) continue;
            final label = (raw['title'] ??
                    raw['reference'] ??
                    raw['surah_name'] ??
                    '${raw['book_name'] ?? raw['book'] ?? ''} ${raw['number'] ?? raw['hadith_number'] ?? ''}')
                .toString()
                .trim();
            final grade = (raw['grade_status'] ?? raw['grade'] ?? '').toString().trim();
            final url = (raw['url'] ?? raw['link'] ?? '').toString().trim();
            final hasUrl = url.startsWith('http://') || url.startsWith('https://');
            final snippet = (raw['translation'] ?? raw['text_id'] ?? raw['excerpt'] ?? '').toString().trim();

            final cardContent = Padding(
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      Expanded(
                        child: Text(
                          label.isEmpty ? 'Rujukan' : label,
                          style: TextStyle(
                            fontSize: 13.5,
                            color: hasUrl ? c.primary : c.text,
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                      ),
                      if (grade.isNotEmpty)
                        Container(
                          margin: const EdgeInsets.only(left: 8),
                          padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                          decoration: BoxDecoration(color: bg, borderRadius: BorderRadius.circular(6)),
                          child: Text(grade.toUpperCase(), style: TextStyle(fontSize: 10, fontWeight: FontWeight.w700, color: col)),
                        ),
                      if (hasUrl) ...[
                        const SizedBox(width: 6),
                        Icon(Icons.open_in_new_rounded, size: 15, color: c.primary),
                      ],
                    ],
                  ),
                  if (snippet.isNotEmpty) ...[
                    const SizedBox(height: 4),
                    Text(
                      snippet,
                      maxLines: 2,
                      overflow: TextOverflow.ellipsis,
                      style: TextStyle(fontSize: 12, color: c.muted, height: 1.4),
                    ),
                  ],
                  if (hasUrl) ...[
                    const SizedBox(height: 3),
                    Text(
                      url.replaceFirst(RegExp(r'^https?://'), ''),
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: TextStyle(fontSize: 11, color: c.muted),
                    ),
                  ],
                ],
              ),
            );

            children.add(Container(
              margin: const EdgeInsets.only(bottom: 8),
              decoration: BoxDecoration(
                color: c.surfaceAlt,
                borderRadius: BorderRadius.circular(12),
              ),
              child: hasUrl
                  ? Material(
                      color: Colors.transparent,
                      child: InkWell(
                        borderRadius: BorderRadius.circular(12),
                        onTap: () => AppUpdater.openExternalUrl(url),
                        child: cardContent,
                      ),
                    )
                  : cardContent,
            ));
          }
          children.add(const SizedBox(height: 6));
        }

        addGroup("Al-Qur'an", src['quran'], c.primary, c.primarySoft);
        addGroup('Hadits Shahih/Hasan', src['hadith'], c.success, c.successBg);
        addGroup('Rumaysho.com', src['rumaysho'], c.primary, c.primarySoft);
        addGroup('Almanhaj.or.id', src['almanhaj'], c.primary, c.primarySoft);

        return DraggableScrollableSheet(
          initialChildSize: 0.55,
          minChildSize: 0.35,
          maxChildSize: 0.88,
          expand: false,
          builder: (_, sc) => Padding(
            padding: const EdgeInsets.fromLTRB(20, 12, 20, 20),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Center(
                  child: Container(
                    width: 40,
                    height: 4,
                    decoration: BoxDecoration(color: c.border, borderRadius: BorderRadius.circular(2)),
                  ),
                ),
                const SizedBox(height: 14),
                Text('Rujukan & Langkah', style: TextStyle(fontSize: 17, fontWeight: FontWeight.w700, color: c.text)),
                const SizedBox(height: 12),
                Expanded(
                  child: ListView(controller: sc, children: children),
                ),
              ],
            ),
          ),
        );
      },
    );
  }

  Widget _circleIconButton({
    required KaidahColors c,
    required IconData icon,
    required VoidCallback onTap,
    String? tooltip,
    bool showDot = false,
  }) {
    return Tooltip(
      message: tooltip ?? '',
      child: Material(
        color: c.surface,
        shape: const CircleBorder(),
        child: InkWell(
          customBorder: const CircleBorder(),
          onTap: onTap,
          child: Container(
            width: 42,
            height: 42,
            decoration: BoxDecoration(
              shape: BoxShape.circle,
              boxShadow: c.cardShadow,
            ),
            child: Stack(
              alignment: Alignment.center,
              children: [
                Icon(icon, size: 20, color: c.text),
                if (showDot)
                  Positioned(
                    right: 9,
                    top: 9,
                    child: Container(
                      width: 8,
                      height: 8,
                      decoration: BoxDecoration(color: c.primary, shape: BoxShape.circle),
                    ),
                  ),
              ],
            ),
          ),
        ),
      ),
    );
  }

  Widget _buildQuickActionsGrid(KaidahColors c) {
    final actions = _quickActions(c);
    return Column(
      children: [
        for (final a in actions)
          Container(
            margin: const EdgeInsets.only(bottom: 8),
            decoration: BoxDecoration(
              color: c.surface,
              borderRadius: BorderRadius.circular(14),
              boxShadow: c.cardShadow,
            ),
            child: ListTile(
              dense: true,
              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
              contentPadding: const EdgeInsets.symmetric(horizontal: 14, vertical: 2),
              title: Text(
                a.title,
                style: TextStyle(fontSize: 13.5, fontWeight: FontWeight.w600, color: c.text),
              ),
              subtitle: Text(a.subtitle, style: TextStyle(fontSize: 11.5, color: c.muted)),
              trailing: Icon(Icons.chevron_right_rounded, size: 18, color: c.muted),
              onTap: () => _sendMessage(a.prompt),
            ),
          ),
      ],
    );
  }

  Widget _buildHomeTab(KaidahColors c) {
    final q = _searchQuery.trim().toLowerCase();
    final filtered = q.isEmpty
        ? _sessions
        : _sessions.where((s) => s.title.toLowerCase().contains(q)).toList();

    return SafeArea(
      bottom: false,
      child: RefreshIndicator(
        color: c.primary,
        onRefresh: _loadSessions,
        child: ListView(
          padding: const EdgeInsets.fromLTRB(18, 10, 18, 110),
          children: [
            Row(
              children: [
                Image.asset('assets/img/logo-kaidah.png', width: 34, height: 34),
                const SizedBox(width: 10),
                Expanded(
                  child: Text(
                    widget.user.displayName,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: TextStyle(fontSize: 15, fontWeight: FontWeight.w700, color: c.text),
                  ),
                ),
                _circleIconButton(
                  c: c,
                  icon: _showSearch ? Icons.close_rounded : Icons.search_rounded,
                  tooltip: 'Cari obrolan',
                  onTap: () {
                    setState(() {
                      _showSearch = !_showSearch;
                      if (!_showSearch) {
                        _searchCtrl.clear();
                        _searchQuery = '';
                      }
                    });
                  },
                ),
                const SizedBox(width: 8),
                _circleIconButton(
                  c: c,
                  icon: widget.isDarkMode ? Icons.light_mode_outlined : Icons.dark_mode_outlined,
                  tooltip: 'Ubah tema',
                  onTap: widget.onToggleTheme,
                ),
              ],
            ),
            if (_showSearch) ...[
              const SizedBox(height: 12),
              TextField(
                controller: _searchCtrl,
                autofocus: true,
                onChanged: (v) => setState(() => _searchQuery = v),
                decoration: InputDecoration(
                  hintText: 'Cari riwayat obrolan...',
                  fillColor: c.surface,
                  prefixIcon: Icon(Icons.search_rounded, color: c.muted, size: 20),
                ),
              ),
            ],
            const SizedBox(height: 22),
            if (_updateInfo != null && _updateInfo!.hasUpdate) ...[
              Material(
                color: c.primarySoft,
                borderRadius: BorderRadius.circular(18),
                child: InkWell(
                  borderRadius: BorderRadius.circular(18),
                  onTap: () => _openUpdateSheet(_updateInfo!),
                  child: Padding(
                    padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
                    child: Row(
                      children: [
                        Container(
                          width: 38,
                          height: 38,
                          decoration: BoxDecoration(color: c.surface, borderRadius: BorderRadius.circular(12)),
                          child: Icon(Icons.system_update_rounded, color: c.primary, size: 20),
                        ),
                        const SizedBox(width: 12),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                'Pembaruan v${_updateInfo!.remoteVersion} tersedia',
                                style: TextStyle(fontSize: 13.5, fontWeight: FontWeight.w700, color: c.text),
                              ),
                              Text(
                                'Ketuk untuk unduh & pasang langsung',
                                style: TextStyle(fontSize: 12, color: c.muted),
                              ),
                            ],
                          ),
                        ),
                        Icon(Icons.arrow_forward_ios_rounded, size: 14, color: c.primary),
                      ],
                    ),
                  ),
                ),
              ),
              const SizedBox(height: 18),
            ],
            Center(
              child: Image.asset('assets/img/logo-kaidah.png', width: 58, height: 58),
            ),
            const SizedBox(height: 12),
            Text(
              'Assalamu\'alaikum!\nAda yang ingin ditanyakan?',
              textAlign: TextAlign.center,
              style: TextStyle(fontSize: 22, fontWeight: FontWeight.w700, color: c.text, height: 1.28),
            ),
            const SizedBox(height: 16),
            Material(
              color: c.surface,
              borderRadius: BorderRadius.circular(18),
              child: InkWell(
                borderRadius: BorderRadius.circular(18),
                onTap: () => setState(() => _tab = 3),
                child: Container(
                  padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
                  decoration: BoxDecoration(
                    borderRadius: BorderRadius.circular(18),
                    border: Border.all(color: c.border),
                    boxShadow: c.cardShadow,
                  ),
                  child: Row(
                    children: [
                      Container(
                        width: 40,
                        height: 40,
                        decoration: BoxDecoration(color: c.primarySoft, borderRadius: BorderRadius.circular(12)),
                        child: Icon(Icons.wb_sunny_outlined, size: 20, color: c.primary),
                      ),
                      const SizedBox(width: 12),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              DailyStore.categoryLabel(DailyStore.recommendedCategory()),
                              style: TextStyle(fontSize: 13.5, fontWeight: FontWeight.w700, color: c.text),
                            ),
                            Text(
                              'Checklist ibadah hari ini: $_dailyDone / $_dailyTotal',
                              style: TextStyle(fontSize: 12, color: c.muted),
                            ),
                          ],
                        ),
                      ),
                      Icon(Icons.arrow_forward_ios_rounded, size: 14, color: c.muted),
                    ],
                  ),
                ),
              ),
            ),
            const SizedBox(height: 20),
            Text('Contoh Pertanyaan', style: TextStyle(fontSize: 13.5, fontWeight: FontWeight.w700, color: c.muted)),
            const SizedBox(height: 8),
            _buildQuickActionsGrid(c),
            const SizedBox(height: 20),
            Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                Text('Obrolan Terbaru', style: TextStyle(fontSize: 14.5, fontWeight: FontWeight.w700, color: c.text)),
                if (_sessions.isNotEmpty)
                  Text('${filtered.length} sesi', style: TextStyle(fontSize: 12, color: c.muted)),
              ],
            ),
            const SizedBox(height: 10),
            if (_loadingSessions && _sessions.isEmpty)
              Padding(
                padding: const EdgeInsets.all(24),
                child: Center(child: CircularProgressIndicator(color: c.primary)),
              )
            else if (filtered.isEmpty)
              Container(
                padding: const EdgeInsets.all(20),
                decoration: BoxDecoration(
                  color: c.surface,
                  borderRadius: BorderRadius.circular(18),
                  boxShadow: c.cardShadow,
                ),
                child: Text(
                  q.isEmpty ? 'Belum ada obrolan. Pilih aksi cepat di atas atau tekan tombol + di bawah.' : 'Tidak ada obrolan yang cocok.',
                  textAlign: TextAlign.center,
                  style: TextStyle(fontSize: 13.5, color: c.muted, height: 1.45),
                ),
              )
            else
              for (final s in filtered)
                Container(
                  margin: const EdgeInsets.only(bottom: 10),
                  decoration: BoxDecoration(
                    color: c.surface,
                    borderRadius: BorderRadius.circular(18),
                    boxShadow: c.cardShadow,
                  ),
                  child: ListTile(
                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(18)),
                    contentPadding: const EdgeInsets.fromLTRB(14, 4, 6, 4),
                    leading: Container(
                      width: 40,
                      height: 40,
                      decoration: BoxDecoration(color: c.primarySoft, borderRadius: BorderRadius.circular(12)),
                      child: Icon(Icons.chat_bubble_outline_rounded, size: 19, color: c.primary),
                    ),
                    title: Text(
                      s.title,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: TextStyle(fontSize: 14, fontWeight: FontWeight.w600, color: c.text),
                    ),
                    subtitle: Text('${s.messageCount} pesan', style: TextStyle(fontSize: 12, color: c.muted)),
                    trailing: IconButton(
                      icon: Icon(Icons.delete_outline_rounded, size: 19, color: c.muted),
                      onPressed: () => _deleteSession(s),
                    ),
                    onTap: () => _openSession(s),
                  ),
                ),
          ],
        ),
      ),
    );
  }

  Widget _buildChatTab(KaidahColors c) {
    return SafeArea(
      bottom: false,
      child: Column(
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(14, 10, 14, 6),
            child: Row(
              children: [
                _circleIconButton(
                  c: c,
                  icon: Icons.arrow_back_ios_new_rounded,
                  tooltip: 'Kembali ke Beranda',
                  onTap: () => setState(() => _tab = 0),
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: Column(
                    children: [
                      Text(
                        _currentTitle,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: TextStyle(fontSize: 15, fontWeight: FontWeight.w700, color: c.text),
                      ),
                      Text(
                        _mode == 'deep' ? 'Mode Mendalam' : 'Mode Cepat',
                        style: TextStyle(fontSize: 11, color: c.muted),
                      ),
                    ],
                  ),
                ),
                const SizedBox(width: 10),
                PopupMenuButton<String>(
                  onSelected: (v) {
                    if (v == 'new') _startNewChat();
                    if (v == 'sources') _openSourcesSheet();
                  },
                  itemBuilder: (_) => const [
                    PopupMenuItem(value: 'new', child: Text('Obrolan Baru')),
                    PopupMenuItem(value: 'sources', child: Text('Sumber & Mode')),
                  ],
                  child: Container(
                    width: 42,
                    height: 42,
                    decoration: BoxDecoration(
                      color: c.surface,
                      shape: BoxShape.circle,
                      boxShadow: c.cardShadow,
                    ),
                    child: Icon(Icons.more_vert_rounded, size: 20, color: c.text),
                  ),
                ),
              ],
            ),
          ),
          Expanded(
            child: _loadingMessages
                ? Center(child: CircularProgressIndicator(color: c.primary))
                : _messages.isEmpty
                    ? SingleChildScrollView(
                        padding: const EdgeInsets.fromLTRB(18, 22, 18, 18),
                        child: Column(
                          children: [
                            Image.asset('assets/img/logo-kaidah.png', width: 58, height: 58),
                            const SizedBox(height: 12),
                            Text(
                              'Mulai obrolan baru',
                              style: TextStyle(fontSize: 19, fontWeight: FontWeight.w700, color: c.text),
                            ),
                            const SizedBox(height: 4),
                            Text(
                              'Pilih topik di bawah atau ketik pertanyaan Anda.',
                              textAlign: TextAlign.center,
                              style: TextStyle(fontSize: 13, color: c.muted),
                            ),
                            const SizedBox(height: 20),
                            _buildQuickActionsGrid(c),
                          ],
                        ),
                      )
                    : Stack(
                        children: [
                          ListView.builder(
                            controller: _scrollCtrl,
                            padding: const EdgeInsets.fromLTRB(14, 10, 14, 18),
                            itemCount: _messages.length,
                            itemBuilder: (_, idx) => _buildChatMessage(_messages[idx], c),
                          ),
                          if (_userScrolledUp)
                            Positioned(
                              right: 16,
                              bottom: 12,
                              child: _circleIconButton(
                                c: c,
                                icon: Icons.arrow_downward_rounded,
                                tooltip: 'Ke bawah',
                                onTap: () => _scrollToBottom(),
                              ),
                            ),
                        ],
                      ),
          ),
          _buildFloatingComposer(c),
        ],
      ),
    );
  }

  Widget _buildChatMessage(KaidahMessage msg, KaidahColors c) {
    final timeStr = _formatTime(msg.createdAt);

    if (msg.role == 'user') {
      return Padding(
        padding: const EdgeInsets.only(bottom: 14, left: 42),
        child: Align(
          alignment: Alignment.centerRight,
          child: Container(
            padding: const EdgeInsets.fromLTRB(15, 11, 15, 9),
            decoration: BoxDecoration(
              color: c.userBubble,
              borderRadius: const BorderRadius.only(
                topLeft: Radius.circular(18),
                topRight: Radius.circular(18),
                bottomLeft: Radius.circular(18),
                bottomRight: Radius.circular(5),
              ),
              boxShadow: c.cardShadow,
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.end,
              children: [
                SelectableText(
                  msg.content,
                  style: TextStyle(fontSize: 14.5, height: 1.45, color: c.userBubbleText),
                ),
                if (timeStr.isNotEmpty) ...[
                  const SizedBox(height: 4),
                  Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Text(timeStr, style: TextStyle(fontSize: 10.5, color: c.muted)),
                      const SizedBox(width: 4),
                      Icon(Icons.done_all_rounded, size: 13, color: c.success),
                    ],
                  ),
                ],
              ],
            ),
          ),
        ),
      );
    }

    final totalSources = _countSources(msg.sources);
    final totalTokens = (msg.usage?['total_tokens'] as num?)?.toInt() ?? 0;
    final costIdr = (msg.usage?['cost_idr'] as num?)?.toDouble() ??
        (msg.usage?['estimated_cost_idr'] as num?)?.toDouble() ??
        0.0;

    return Padding(
      padding: const EdgeInsets.only(bottom: 16, right: 16),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.end,
        children: [
          Padding(
            padding: const EdgeInsets.only(right: 8, bottom: 2),
            child: CircleAvatar(
              radius: 14,
              backgroundColor: c.surface,
              child: Image.asset('assets/img/logo-kaidah.png', width: 22, height: 22),
            ),
          ),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Container(
                  width: double.infinity,
                  padding: const EdgeInsets.fromLTRB(15, 13, 15, 13),
                  decoration: BoxDecoration(
                    color: msg.isError ? c.dangerBg : c.surface,
                    borderRadius: const BorderRadius.only(
                      topLeft: Radius.circular(18),
                      topRight: Radius.circular(18),
                      bottomRight: Radius.circular(18),
                      bottomLeft: Radius.circular(5),
                    ),
                    boxShadow: c.cardShadow,
                  ),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      if (msg.isStreaming && msg.content.isEmpty)
                        Row(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            _StreamingDots(color: c.primary),
                            if (msg.statusText.isNotEmpty) ...[
                              const SizedBox(width: 10),
                              Flexible(
                                child: Text(
                                  msg.statusText,
                                  style: TextStyle(fontSize: 12.5, color: c.muted),
                                ),
                              ),
                            ],
                          ],
                        )
                      else ...[
                        KaidahMarkdown(text: msg.content),
                        if (msg.isStreaming && msg.statusText.isNotEmpty) ...[
                          const SizedBox(height: 8),
                          Text(msg.statusText, style: TextStyle(fontSize: 11.5, color: c.primary)),
                        ],
                      ],
                    ],
                  ),
                ),
                if (!msg.isStreaming && msg.content.isNotEmpty && !msg.isError)
                  Padding(
                    padding: const EdgeInsets.only(top: 6, left: 4),
                    child: Wrap(
                      spacing: 8,
                      runSpacing: 4,
                      crossAxisAlignment: WrapCrossAlignment.center,
                      children: [
                        InkWell(
                          borderRadius: BorderRadius.circular(14),
                          onTap: () {
                            Clipboard.setData(ClipboardData(text: msg.content));
                            _toast('Jawaban disalin.');
                          },
                          child: Padding(
                            padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 4),
                            child: Icon(Icons.copy_rounded, size: 15, color: c.muted),
                          ),
                        ),
                        InkWell(
                          borderRadius: BorderRadius.circular(14),
                          onTap: () {
                            Clipboard.setData(ClipboardData(text: _formatForWhatsApp(msg.content)));
                            _toast('Teks rapi untuk WhatsApp disalin.');
                          },
                          child: Padding(
                            padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 4),
                            child: Text('WA', style: TextStyle(fontSize: 11.5, fontWeight: FontWeight.w700, color: c.muted)),
                          ),
                        ),
                        if (totalSources > 0 || msg.steps.isNotEmpty)
                          InkWell(
                            borderRadius: BorderRadius.circular(14),
                            onTap: () => _openReferencesSheet(msg),
                            child: Container(
                              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                              decoration: BoxDecoration(
                                color: c.primarySoft,
                                borderRadius: BorderRadius.circular(14),
                              ),
                              child: Text(
                                totalSources > 0 ? 'Rujukan ($totalSources)' : 'Langkah',
                                style: TextStyle(fontSize: 11.5, fontWeight: FontWeight.w700, color: c.primary),
                              ),
                            ),
                          ),
                        if (totalTokens > 0)
                          Text(
                            '$totalTokens token${costIdr > 0 ? ' · ${_formatRupiah(costIdr)}' : ''}',
                            style: TextStyle(fontSize: 11, color: c.muted),
                          ),
                      ],
                    ),
                  ),
              ],
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildFloatingComposer(KaidahColors c) {
    return SafeArea(
      top: false,
      child: Padding(
        padding: const EdgeInsets.fromLTRB(14, 6, 14, 12),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.end,
          children: [
            _circleIconButton(
              c: c,
              icon: Icons.tune_rounded,
              tooltip: 'Sumber & Mode',
              showDot: _hasCustomSources,
              onTap: _openSourcesSheet,
            ),
            const SizedBox(width: 8),
            Expanded(
              child: Container(
                padding: const EdgeInsets.only(left: 16, right: 6, top: 4, bottom: 4),
                decoration: BoxDecoration(
                  color: c.surface,
                  borderRadius: BorderRadius.circular(28),
                  boxShadow: c.pillShadow,
                ),
                child: Row(
                  crossAxisAlignment: CrossAxisAlignment.end,
                  children: [
                    Expanded(
                      child: TextField(
                        controller: _inputCtrl,
                        minLines: 1,
                        maxLines: 4,
                        textInputAction: TextInputAction.send,
                        onSubmitted: (_) => _sendMessage(),
                        style: TextStyle(fontSize: 14.5, color: c.text),
                        decoration: InputDecoration(
                          hintText: 'Tanya Kaidah...',
                          filled: false,
                          border: InputBorder.none,
                          enabledBorder: InputBorder.none,
                          focusedBorder: InputBorder.none,
                          isDense: true,
                          contentPadding: const EdgeInsets.symmetric(vertical: 11),
                          hintStyle: TextStyle(color: c.muted, fontSize: 14.5),
                        ),
                      ),
                    ),
                    const SizedBox(width: 4),
                    Material(
                      color: _isStreaming ? c.danger : c.primary,
                      shape: const CircleBorder(),
                      child: InkWell(
                        customBorder: const CircleBorder(),
                        onTap: _isStreaming ? _stopStreaming : () => _sendMessage(),
                        child: SizedBox(
                          width: 42,
                          height: 42,
                          child: Icon(
                            _isStreaming ? Icons.stop_rounded : Icons.send_rounded,
                            color: Colors.white,
                            size: 20,
                          ),
                        ),
                      ),
                    ),
                  ],
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildAccountTab(KaidahColors c) {
    Widget menuCard({
      required IconData icon,
      required Color col,
      required Color bg,
      required String title,
      required String sub,
      required VoidCallback onTap,
      bool danger = false,
    }) {
      return Container(
        margin: const EdgeInsets.only(bottom: 10),
        decoration: BoxDecoration(
          color: c.surface,
          borderRadius: BorderRadius.circular(18),
          boxShadow: c.cardShadow,
        ),
        child: ListTile(
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(18)),
          leading: Container(
            width: 40,
            height: 40,
            decoration: BoxDecoration(color: bg, borderRadius: BorderRadius.circular(12)),
            child: Icon(icon, color: col, size: 20),
          ),
          title: Text(
            title,
            style: TextStyle(fontSize: 14.5, fontWeight: FontWeight.w600, color: danger ? c.danger : c.text),
          ),
          subtitle: Text(sub, style: TextStyle(fontSize: 12, color: c.muted)),
          trailing: Icon(Icons.chevron_right_rounded, color: c.muted),
          onTap: onTap,
        ),
      );
    }

    return SafeArea(
      bottom: false,
      child: ListView(
        padding: const EdgeInsets.fromLTRB(18, 16, 18, 110),
        children: [
          Text('Akun', style: TextStyle(fontSize: 22, fontWeight: FontWeight.w700, color: c.text)),
          const SizedBox(height: 16),
          Container(
            padding: const EdgeInsets.all(18),
            decoration: BoxDecoration(
              color: c.surface,
              borderRadius: BorderRadius.circular(20),
              boxShadow: c.cardShadow,
            ),
            child: Row(
              children: [
                CircleAvatar(
                  radius: 26,
                  backgroundColor: c.primarySoft,
                  child: Image.asset('assets/img/logo-kaidah.png', width: 36, height: 36),
                ),
                const SizedBox(width: 14),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(widget.user.displayName, style: TextStyle(fontSize: 16, fontWeight: FontWeight.w700, color: c.text)),
                      const SizedBox(height: 2),
                      Text(
                        '${widget.user.username} · ${widget.user.isAdmin ? 'Admin' : 'Standar'}',
                        style: TextStyle(fontSize: 12.5, color: c.muted),
                      ),
                    ],
                  ),
                ),
              ],
            ),
          ),
          const SizedBox(height: 18),
          menuCard(
            icon: widget.isDarkMode ? Icons.light_mode_outlined : Icons.dark_mode_outlined,
            col: c.primary,
            bg: c.primarySoft,
            title: widget.isDarkMode ? 'Mode Terang' : 'Mode Gelap',
            sub: 'Ubah tampilan siang / malam',
            onTap: widget.onToggleTheme,
          ),
          menuCard(
            icon: Icons.dns_outlined,
            col: c.primary,
            bg: c.primarySoft,
            title: 'Server & Password',
            sub: widget.api.baseUrl.replaceFirst(RegExp(r'^https?://'), ''),
            onTap: () => Navigator.of(context).push(
              MaterialPageRoute(builder: (_) => SettingsScreen(api: widget.api, user: widget.user)),
            ),
          ),
          if (widget.user.isAdmin)
            menuCard(
              icon: Icons.admin_panel_settings_outlined,
              col: c.primary,
              bg: c.primarySoft,
              title: 'Panel Admin',
              sub: 'Pengguna, indeks sumber, gateway & domain',
              onTap: () => Navigator.of(context).push(
                MaterialPageRoute(builder: (_) => AdminScreen(api: widget.api)),
              ),
            ),
          Container(
            margin: const EdgeInsets.only(bottom: 10),
            decoration: BoxDecoration(
              color: c.surface,
              borderRadius: BorderRadius.circular(18),
              boxShadow: c.cardShadow,
            ),
            child: ListTile(
              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(18)),
              leading: Container(
                width: 40,
                height: 40,
                decoration: BoxDecoration(
                  color: (_updateInfo?.hasUpdate == true) ? c.primarySoft : c.successBg,
                  borderRadius: BorderRadius.circular(12),
                ),
                child: Icon(
                  (_updateInfo?.hasUpdate == true) ? Icons.system_update_rounded : Icons.verified_rounded,
                  color: (_updateInfo?.hasUpdate == true) ? c.primary : c.success,
                  size: 20,
                ),
              ),
              title: Text(
                'Pembaruan Aplikasi',
                style: TextStyle(fontSize: 14.5, fontWeight: FontWeight.w600, color: c.text),
              ),
              subtitle: Padding(
                padding: const EdgeInsets.only(top: 3),
                child: Row(
                  children: [
                    Text(
                      'v${_updateInfo?.localVersion ?? AppUpdater.fallbackVersionName}',
                      style: TextStyle(fontSize: 12, color: c.muted),
                    ),
                    if (_updateInfo != null) ...[
                      const SizedBox(width: 8),
                      Container(
                        padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
                        decoration: BoxDecoration(
                          color: _updateInfo!.hasUpdate ? c.primarySoft : c.successBg,
                          borderRadius: BorderRadius.circular(10),
                        ),
                        child: Text(
                          _updateInfo!.hasUpdate
                              ? 'Update v${_updateInfo!.remoteVersion}'
                              : 'Sudah versi terbaru',
                          style: TextStyle(
                            fontSize: 10.5,
                            fontWeight: FontWeight.w700,
                            color: _updateInfo!.hasUpdate ? c.primary : c.success,
                          ),
                        ),
                      ),
                    ],
                  ],
                ),
              ),
              trailing: _checkingUpdate
                  ? SizedBox(
                      width: 18,
                      height: 18,
                      child: CircularProgressIndicator(strokeWidth: 2, color: c.primary),
                    )
                  : Icon(Icons.chevron_right_rounded, color: c.muted),
              onTap: () => _checkUpdate(silent: false),
            ),
          ),
          const SizedBox(height: 6),
          menuCard(
            icon: Icons.logout_rounded,
            col: c.danger,
            bg: c.dangerBg,
            title: 'Keluar',
            sub: 'Akhiri sesi akun ini di perangkat',
            onTap: widget.onLogout,
            danger: true,
          ),
          const SizedBox(height: 12),
          Center(
            child: Text(
              'Kaidah Native v${_updateInfo?.localVersion ?? AppUpdater.fallbackVersionName}',
              style: TextStyle(fontSize: 12, color: c.muted),
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildFloatingNav(KaidahColors c) {
    Widget navItem(int idx, IconData icon, String label, {bool showDot = false}) {
      final active = _tab == idx;
      return Expanded(
        child: InkWell(
          borderRadius: BorderRadius.circular(24),
          onTap: () => setState(() => _tab = idx),
          child: Padding(
            padding: const EdgeInsets.symmetric(vertical: 8),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                Stack(
                  clipBehavior: Clip.none,
                  children: [
                    Icon(icon, size: 22, color: active ? c.primary : c.muted),
                    if (showDot)
                      Positioned(
                        right: -3,
                        top: -2,
                        child: Container(
                          width: 8,
                          height: 8,
                          decoration: BoxDecoration(color: c.primary, shape: BoxShape.circle),
                        ),
                      ),
                  ],
                ),
                const SizedBox(height: 2),
                Text(
                  label,
                  style: TextStyle(
                    fontSize: 11,
                    fontWeight: active ? FontWeight.w700 : FontWeight.w500,
                    color: active ? c.primary : c.muted,
                  ),
                ),
              ],
            ),
          ),
        ),
      );
    }

    return SafeArea(
      top: false,
      child: Padding(
        padding: const EdgeInsets.fromLTRB(22, 0, 22, 14),
        child: Container(
          padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
          decoration: BoxDecoration(
            color: c.surface,
            borderRadius: BorderRadius.circular(34),
            boxShadow: c.pillShadow,
          ),
          child: Row(
            children: [
              navItem(0, Icons.home_rounded, 'Beranda'),
              navItem(3, Icons.wb_sunny_outlined, 'Harian'),
              Padding(
                padding: const EdgeInsets.symmetric(horizontal: 6),
                child: Material(
                  color: c.primary,
                  shape: const CircleBorder(),
                  child: InkWell(
                    customBorder: const CircleBorder(),
                    onTap: () => _startNewChat(openChat: true),
                    child: const SizedBox(
                      width: 48,
                      height: 48,
                      child: Icon(Icons.add_rounded, color: Colors.white, size: 26),
                    ),
                  ),
                ),
              ),
              navItem(1, Icons.chat_bubble_rounded, 'Obrolan'),
              navItem(2, Icons.person_rounded, 'Akun', showDot: _updateInfo?.hasUpdate == true),
            ],
          ),
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final c = KaidahColors.of(context);
    return Scaffold(
      body: Stack(
        children: [
          IndexedStack(
            index: _tab,
            children: [
              _buildHomeTab(c),
              _buildChatTab(c),
              _buildAccountTab(c),
              DailyScreen(onProgressChanged: _loadDailySummary),
            ],
          ),
          if (_tab != 1)
            Positioned(
              left: 0,
              right: 0,
              bottom: 0,
              child: _buildFloatingNav(c),
            ),
        ],
      ),
    );
  }
}

class _StreamingDots extends StatefulWidget {
  final Color color;

  const _StreamingDots({required this.color});

  @override
  State<_StreamingDots> createState() => _StreamingDotsState();
}

class _StreamingDotsState extends State<_StreamingDots> with SingleTickerProviderStateMixin {
  late final AnimationController _ctrl;

  @override
  void initState() {
    super.initState();
    _ctrl = AnimationController(vsync: this, duration: const Duration(milliseconds: 900))..repeat();
  }

  @override
  void dispose() {
    _ctrl.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return AnimatedBuilder(
      animation: _ctrl,
      builder: (_, _) {
        return Row(
          mainAxisSize: MainAxisSize.min,
          children: List.generate(3, (i) {
            final phase = (_ctrl.value * 3 - i).clamp(0.0, 1.0);
            final opacity = 0.3 + 0.7 * (phase < 0.5 ? phase * 2 : (1 - phase) * 2);
            return Container(
              width: 7,
              height: 7,
              margin: const EdgeInsets.only(right: 5),
              decoration: BoxDecoration(
                color: widget.color.withValues(alpha: opacity),
                shape: BoxShape.circle,
              ),
            );
          }),
        );
      },
    );
  }
}
