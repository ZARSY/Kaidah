import 'package:flutter/material.dart';
import '../services/reminder_service.dart';
import '../theme/kaidah_theme.dart';

class RemindersScreen extends StatefulWidget {
  const RemindersScreen({super.key});

  @override
  State<RemindersScreen> createState() => _RemindersScreenState();
}

class _RemindersScreenState extends State<RemindersScreen> {
  List<ReminderConfig> _items = [];
  bool _hasPermission = true;
  bool _loading = true;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    final items = await ReminderService.loadConfigs();
    final perm = await ReminderService.hasPermission();
    if (!mounted) return;
    setState(() {
      _items = items;
      _hasPermission = perm;
      _loading = false;
    });
  }

  Future<void> _ensurePermission() async {
    if (_hasPermission) return;
    final granted = await ReminderService.requestPermission();
    if (!mounted) return;
    setState(() => _hasPermission = granted);
    if (!granted) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Izin notifikasi diperlukan agar pengingat muncul di HP.')),
      );
    }
  }

  Future<void> _toggle(ReminderConfig cfg, bool value) async {
    if (value && !_hasPermission) {
      await _ensurePermission();
      if (!_hasPermission) return;
    }
    final updated = cfg.copyWith(enabled: value);
    setState(() {
      _items = _items.map((e) => e.id == cfg.id ? updated : e).toList();
    });
    await ReminderService.updateOne(_items, updated);
  }

  Future<void> _pickTime(ReminderConfig cfg) async {
    final picked = await showTimePicker(
      context: context,
      initialTime: TimeOfDay(hour: cfg.hour, minute: cfg.minute),
    );
    if (picked == null) return;
    final updated = cfg.copyWith(hour: picked.hour, minute: picked.minute);
    setState(() {
      _items = _items.map((e) => e.id == cfg.id ? updated : e).toList();
    });
    await ReminderService.updateOne(_items, updated);
  }

  Future<void> _sendTest() async {
    if (!_hasPermission) {
      await _ensurePermission();
      if (!_hasPermission) return;
    }
    final ok = await ReminderService.sendTestNotification();
    if (!mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(
        content: Text(
          ok
              ? 'Notifikasi uji coba dikirim.'
              : 'Pengingat notifikasi tersedia pada aplikasi Android.',
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final c = KaidahColors.of(context);
    final dzikirItems = _items.where((e) => e.group == 'dzikir').toList();
    final shalatItems = _items.where((e) => e.group == 'shalat').toList();

    return Scaffold(
      appBar: AppBar(title: const Text('Pengingat Harian')),
      body: _loading
          ? Center(child: CircularProgressIndicator(color: c.primary))
          : ListView(
              padding: const EdgeInsets.fromLTRB(16, 8, 16, 32),
              children: [
                if (!_hasPermission)
                  Container(
                    margin: const EdgeInsets.only(bottom: 14),
                    padding: const EdgeInsets.all(14),
                    decoration: BoxDecoration(
                      color: c.warnBg,
                      borderRadius: BorderRadius.circular(14),
                      border: Border.all(color: c.warn.withValues(alpha: 0.35)),
                    ),
                    child: Row(
                      children: [
                        Icon(Icons.notifications_off_outlined, color: c.warn, size: 22),
                        const SizedBox(width: 12),
                        Expanded(
                          child: Text(
                            'Izin notifikasi belum aktif. Izinkan agar pengingat shalat dan dzikir bisa tampil.',
                            style: TextStyle(fontSize: 12.5, color: c.text, height: 1.4),
                          ),
                        ),
                        const SizedBox(width: 8),
                        TextButton(
                          onPressed: _ensurePermission,
                          child: const Text('Izinkan'),
                        ),
                      ],
                    ),
                  ),
                Text(
                  'Dzikir Harian',
                  style: TextStyle(fontSize: 13, fontWeight: FontWeight.w700, color: c.muted),
                ),
                const SizedBox(height: 8),
                _buildGroupCard(c, dzikirItems),
                const SizedBox(height: 18),
                Text(
                  'Pengingat Waktu Shalat',
                  style: TextStyle(fontSize: 13, fontWeight: FontWeight.w700, color: c.muted),
                ),
                const SizedBox(height: 6),
                Text(
                  'Sesuaikan jam dengan jadwal shalat daerahmu.',
                  style: TextStyle(fontSize: 12, color: c.muted),
                ),
                const SizedBox(height: 8),
                _buildGroupCard(c, shalatItems),
                const SizedBox(height: 20),
                OutlinedButton.icon(
                  onPressed: _sendTest,
                  icon: const Icon(Icons.notifications_active_outlined, size: 18),
                  label: const Text('Uji Notifikasi'),
                ),
              ],
            ),
    );
  }

  Widget _buildGroupCard(KaidahColors c, List<ReminderConfig> items) {
    return Container(
      decoration: BoxDecoration(
        color: c.surface,
        borderRadius: BorderRadius.circular(18),
        border: Border.all(color: c.border),
        boxShadow: c.cardShadow,
      ),
      child: Column(
        children: [
          for (var i = 0; i < items.length; i++) ...[
            if (i > 0) Divider(color: c.border, height: 1, indent: 16, endIndent: 16),
            _buildRow(c, items[i]),
          ],
        ],
      ),
    );
  }

  Widget _buildRow(KaidahColors c, ReminderConfig cfg) {
    return InkWell(
      onTap: () => _pickTime(cfg),
      borderRadius: BorderRadius.circular(14),
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
        child: Row(
          children: [
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    cfg.label,
                    style: TextStyle(fontSize: 14.5, fontWeight: FontWeight.w600, color: c.text),
                  ),
                  const SizedBox(height: 2),
                  Text(
                    'Pukul ${cfg.timeLabel}',
                    style: TextStyle(
                      fontSize: 12.5,
                      color: cfg.enabled ? c.primary : c.muted,
                      fontWeight: cfg.enabled ? FontWeight.w600 : FontWeight.w400,
                    ),
                  ),
                ],
              ),
            ),
            Switch.adaptive(
              value: cfg.enabled,
              activeTrackColor: c.primary,
              onChanged: (v) => _toggle(cfg, v),
            ),
          ],
        ),
      ),
    );
  }
}
