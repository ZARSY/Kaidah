import 'package:flutter/material.dart';

import '../models/kaidah_models.dart';
import '../services/kaidah_api.dart';
import '../theme/kaidah_theme.dart';

class AdminScreen extends StatefulWidget {
  final KaidahApi api;

  const AdminScreen({super.key, required this.api});

  @override
  State<AdminScreen> createState() => _AdminScreenState();
}

class _AdminScreenState extends State<AdminScreen> {
  List<KaidahUser> _users = [];
  Map<String, dynamic> _sourceStatus = {};
  Map<String, dynamic> _gatewayCfg = {};
  final _srvCtrl = TextEditingController();
  final _fbCtrl = TextEditingController();
  bool _loading = true;
  bool _syncing = false;
  bool _savingDomain = false;

  @override
  void initState() {
    super.initState();
    _loadAll();
  }

  @override
  void dispose() {
    _srvCtrl.dispose();
    _fbCtrl.dispose();
    super.dispose();
  }

  void _toast(String msg) {
    if (!mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(msg)));
  }

  Future<void> _loadAll() async {
    setState(() => _loading = true);
    try {
      final results = await Future.wait([
        widget.api.adminListUsers(),
        widget.api.getSourcesStatus(),
        widget.api.adminGetGateways(),
        widget.api.getAppConfig(),
      ]);
      if (!mounted) return;
      final appCfg = results[3] as Map<String, dynamic>;
      setState(() {
        _users = results[0] as List<KaidahUser>;
        _sourceStatus = results[1] as Map<String, dynamic>;
        _gatewayCfg = results[2] as Map<String, dynamic>;
        _srvCtrl.text = (appCfg['server_url'] ?? widget.api.baseUrl).toString();
        _fbCtrl.text = (appCfg['fallback_url'] ?? '').toString();
      });
    } on KaidahApiException catch (e) {
      _toast(e.message);
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _showAddUserDialog() async {
    final uCtrl = TextEditingController();
    final nCtrl = TextEditingController();
    final pCtrl = TextEditingController();
    String role = 'standard';

    await showDialog<void>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setDlg) => AlertDialog(
          title: const Text('Tambah Pengguna', style: TextStyle(fontSize: 16, fontWeight: FontWeight.w700)),
          content: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                TextField(controller: uCtrl, autocorrect: false, decoration: const InputDecoration(labelText: 'Username')),
                const SizedBox(height: 10),
                TextField(controller: nCtrl, decoration: const InputDecoration(labelText: 'Nama Tampilan')),
                const SizedBox(height: 10),
                TextField(controller: pCtrl, obscureText: true, decoration: const InputDecoration(labelText: 'Password')),
                const SizedBox(height: 10),
                DropdownButtonFormField<String>(
                  initialValue: role,
                  decoration: const InputDecoration(labelText: 'Peran'),
                  items: const [
                    DropdownMenuItem(value: 'standard', child: Text('Standar')),
                    DropdownMenuItem(value: 'admin', child: Text('Admin')),
                  ],
                  onChanged: (v) => setDlg(() => role = v ?? 'standard'),
                ),
              ],
            ),
          ),
          actions: [
            TextButton(onPressed: () => Navigator.of(ctx).pop(), child: const Text('Batal')),
            ElevatedButton(
              style: ElevatedButton.styleFrom(minimumSize: const Size(90, 42)),
              onPressed: () async {
                try {
                  await widget.api.adminCreateUser(
                    username: uCtrl.text,
                    displayName: nCtrl.text.isEmpty ? uCtrl.text : nCtrl.text,
                    password: pCtrl.text,
                    role: role,
                  );
                  if (!ctx.mounted) return;
                  Navigator.of(ctx).pop();
                  _toast('Pengguna berhasil ditambahkan.');
                  await _loadAll();
                } on KaidahApiException catch (e) {
                  _toast(e.message);
                }
              },
              child: const Text('Simpan'),
            ),
          ],
        ),
      ),
    );
    uCtrl.dispose();
    nCtrl.dispose();
    pCtrl.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final c = KaidahColors.of(context);
    return DefaultTabController(
      length: 4,
      child: Scaffold(
        appBar: AppBar(
          title: const Text('Panel Admin'),
          actions: [
            IconButton(
              tooltip: 'Muat Ulang',
              onPressed: _loadAll,
              icon: const Icon(Icons.refresh),
            ),
          ],
          bottom: TabBar(
            isScrollable: true,
            tabAlignment: TabAlignment.start,
            labelColor: c.primary,
            unselectedLabelColor: c.muted,
            indicatorColor: c.primary,
            tabs: const [
              Tab(text: 'Pengguna'),
              Tab(text: 'Sumber'),
              Tab(text: 'Gateway'),
              Tab(text: 'Domain APK'),
            ],
          ),
        ),
        body: _loading
            ? Center(child: CircularProgressIndicator(color: c.primary))
            : TabBarView(
                children: [
                  _buildUsersTab(c),
                  _buildSourcesTab(c),
                  _buildGatewaysTab(c),
                  _buildDomainTab(c),
                ],
              ),
      ),
    );
  }

  Widget _buildUsersTab(KaidahColors c) {
    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        ElevatedButton.icon(
          onPressed: _showAddUserDialog,
          icon: const Icon(Icons.person_add_alt_1, size: 18),
          label: const Text('Tambah Pengguna'),
        ),
        const SizedBox(height: 12),
        for (final u in _users)
          Container(
            margin: const EdgeInsets.only(bottom: 8),
            decoration: BoxDecoration(
              color: c.surface,
              borderRadius: BorderRadius.circular(18),
              boxShadow: c.cardShadow,
            ),
            child: ListTile(
              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(18)),
              title: Text(u.displayName, style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 14.5)),
              subtitle: Text('${u.username} · ${u.isAdmin ? 'Admin' : 'Standar'}', style: TextStyle(fontSize: 12.5, color: c.muted)),
              trailing: IconButton(
                icon: Icon(Icons.delete_outline, color: c.danger, size: 20),
                onPressed: () async {
                  try {
                    await widget.api.adminDeleteUser(u.id);
                    _toast('Pengguna dihapus.');
                    await _loadAll();
                  } on KaidahApiException catch (e) {
                    _toast(e.message);
                  }
                },
              ),
            ),
          ),
      ],
    );
  }

  Widget _buildSourcesTab(KaidahColors c) {
    final counts = (_sourceStatus['counts'] is Map)
        ? Map<String, dynamic>.from(_sourceStatus['counts'] as Map)
        : <String, dynamic>{};

    Widget statRow(String label, String val) => Padding(
          padding: const EdgeInsets.symmetric(vertical: 6),
          child: Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Expanded(child: Text(label, style: TextStyle(fontSize: 13.5, color: c.muted))),
              Text(val, style: TextStyle(fontSize: 14, fontWeight: FontWeight.w700, color: c.text)),
            ],
          ),
        );

    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        Container(
          padding: const EdgeInsets.all(16),
          decoration: BoxDecoration(
            color: c.surface,
            borderRadius: BorderRadius.circular(18),
            boxShadow: c.cardShadow,
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Text('Status Indeks Sumber', style: TextStyle(fontSize: 15, fontWeight: FontWeight.w700, color: c.text)),
              const SizedBox(height: 10),
              statRow("Ayat Al-Qur'an", '${counts['quran'] ?? counts['quran_ayah'] ?? '-'}'),
              statRow('Hadits Shahih/Hasan (Aktif)', '${counts['hadith_valid'] ?? counts['hadith'] ?? '-'}'),
              statRow('Hadits Dhaif/Palsu (Disaring)', '${counts['hadith_filtered'] ?? '-'}'),
              statRow('Cache Rumaysho', '${counts['rumaysho_cache'] ?? '-'}'),
              statRow('Cache Almanhaj', '${counts['almanhaj_cache'] ?? '-'}'),
              const SizedBox(height: 14),
              ElevatedButton.icon(
                onPressed: _syncing
                    ? null
                    : () async {
                        setState(() => _syncing = true);
                        try {
                          final msg = await widget.api.adminSyncSources(force: false);
                          _toast(msg);
                        } on KaidahApiException catch (e) {
                          _toast(e.message);
                        } finally {
                          if (mounted) setState(() => _syncing = false);
                        }
                      },
                icon: const Icon(Icons.sync, size: 18),
                label: Text(_syncing ? 'Memulai...' : 'Sinkronisasi Sumber'),
              ),
            ],
          ),
        ),
      ],
    );
  }

  Widget _buildGatewaysTab(KaidahColors c) {
    final activeId = (_gatewayCfg['active_gateway_id'] ?? '').toString();
    final list = (_gatewayCfg['gateways'] is List) ? (_gatewayCfg['gateways'] as List) : [];

    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        for (final raw in list)
          if (raw is Map) ...[
            Builder(builder: (_) {
              final gw = Map<String, dynamic>.from(raw);
              final id = (gw['id'] ?? '').toString();
              final active = id == activeId;
              return Container(
                margin: const EdgeInsets.only(bottom: 10),
                padding: const EdgeInsets.all(14),
                decoration: BoxDecoration(
                  color: c.surface,
                  borderRadius: BorderRadius.circular(18),
                  border: active ? Border.all(color: c.primary.withValues(alpha: 0.55), width: 1.5) : null,
                  boxShadow: c.cardShadow,
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        Expanded(
                          child: Text(
                            (gw['name'] ?? id).toString(),
                            style: TextStyle(fontSize: 14.5, fontWeight: FontWeight.w700, color: c.text),
                          ),
                        ),
                        if (active)
                          Container(
                            padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                            decoration: BoxDecoration(color: c.primarySoft, borderRadius: BorderRadius.circular(6)),
                            child: Text('AKTIF', style: TextStyle(fontSize: 10.5, fontWeight: FontWeight.w700, color: c.primary)),
                          ),
                      ],
                    ),
                    const SizedBox(height: 4),
                    Text((gw['base_url'] ?? '').toString(), style: TextStyle(fontSize: 12, color: c.muted)),
                    const SizedBox(height: 10),
                    Row(
                      children: [
                        if (!active)
                          Expanded(
                            child: OutlinedButton(
                              onPressed: () async {
                                try {
                                  await widget.api.adminSetActiveGateway(id);
                                  _toast('Gateway aktif diperbarui.');
                                  await _loadAll();
                                } on KaidahApiException catch (e) {
                                  _toast(e.message);
                                }
                              },
                              child: const Text('Jadikan Aktif'),
                            ),
                          ),
                      ],
                    ),
                  ],
                ),
              );
            }),
          ],
      ],
    );
  }

  Widget _buildDomainTab(KaidahColors c) {
    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        Container(
          padding: const EdgeInsets.all(16),
          decoration: BoxDecoration(
            color: c.surface,
            borderRadius: BorderRadius.circular(18),
            boxShadow: c.cardShadow,
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Text('Konfigurasi Domain Aplikasi', style: TextStyle(fontSize: 15, fontWeight: FontWeight.w700, color: c.text)),
              const SizedBox(height: 10),
              TextField(
                controller: _srvCtrl,
                keyboardType: TextInputType.url,
                autocorrect: false,
                decoration: const InputDecoration(labelText: 'Domain Utama', hintText: 'https://akidah.vizul.my.id'),
              ),
              const SizedBox(height: 10),
              TextField(
                controller: _fbCtrl,
                keyboardType: TextInputType.url,
                autocorrect: false,
                decoration: const InputDecoration(labelText: 'Domain Cadangan (Opsional)'),
              ),
              const SizedBox(height: 14),
              ElevatedButton(
                onPressed: _savingDomain
                    ? null
                    : () async {
                        setState(() => _savingDomain = true);
                        try {
                          final msg = await widget.api.adminSaveAppConfig(
                            serverUrl: _srvCtrl.text,
                            fallbackUrl: _fbCtrl.text,
                          );
                          _toast(msg);
                        } on KaidahApiException catch (e) {
                          _toast(e.message);
                        } finally {
                          if (mounted) setState(() => _savingDomain = false);
                        }
                      },
                child: Text(_savingDomain ? 'Menyimpan...' : 'Simpan Domain'),
              ),
            ],
          ),
        ),
      ],
    );
  }
}
