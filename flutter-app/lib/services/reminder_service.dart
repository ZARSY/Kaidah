import 'dart:convert';
import 'package:flutter/services.dart';
import 'package:shared_preferences/shared_preferences.dart';

class ReminderConfig {
  final String id;
  final String group;
  final String label;
  final String title;
  final String body;
  final bool enabled;
  final int hour;
  final int minute;

  const ReminderConfig({
    required this.id,
    required this.group,
    required this.label,
    required this.title,
    required this.body,
    required this.enabled,
    required this.hour,
    required this.minute,
  });

  ReminderConfig copyWith({bool? enabled, int? hour, int? minute}) => ReminderConfig(
        id: id,
        group: group,
        label: label,
        title: title,
        body: body,
        enabled: enabled ?? this.enabled,
        hour: hour ?? this.hour,
        minute: minute ?? this.minute,
      );

  String get timeLabel =>
      '${hour.toString().padLeft(2, '0')}:${minute.toString().padLeft(2, '0')}';

  Map<String, dynamic> toJson() => {
        'id': id,
        'enabled': enabled,
        'hour': hour,
        'minute': minute,
      };
}

class ReminderService {
  static const _channel = MethodChannel('id.vizul.kaidah/reminders');
  static const _prefsKey = 'kaidah_reminder_configs_v1';

  static const List<ReminderConfig> defaults = [
    ReminderConfig(
      id: 'dzikir_pagi',
      group: 'dzikir',
      label: 'Dzikir Pagi',
      title: 'Waktunya Dzikir Pagi',
      body: 'Luangkan beberapa menit untuk dzikir pagi shahih agar hari lebih tenang dan terjaga.',
      enabled: false,
      hour: 5,
      minute: 30,
    ),
    ReminderConfig(
      id: 'dzikir_petang',
      group: 'dzikir',
      label: 'Dzikir Petang',
      title: 'Waktunya Dzikir Petang',
      body: 'Jangan lupa baca dzikir petang sebagai penjagaan menjelang malam.',
      enabled: false,
      hour: 16,
      minute: 0,
    ),
    ReminderConfig(
      id: 'dzikir_tidur',
      group: 'dzikir',
      label: 'Dzikir Sebelum Tidur',
      title: 'Dzikir Sebelum Tidur',
      body: 'Tutup hari dengan Ayat Kursi, Al-Ikhlas, Al-Falaq, An-Nas, dan doa tidur.',
      enabled: false,
      hour: 21,
      minute: 0,
    ),
    ReminderConfig(
      id: 'shalat_subuh',
      group: 'shalat',
      label: 'Shalat Subuh',
      title: 'Pengingat Shalat Subuh',
      body: 'Waktunya shalat Subuh. Semoga Allah memudahkan langkah ke masjid.',
      enabled: false,
      hour: 4,
      minute: 20,
    ),
    ReminderConfig(
      id: 'shalat_dzuhur',
      group: 'shalat',
      label: 'Shalat Dzuhur',
      title: 'Pengingat Shalat Dzuhur',
      body: 'Sejenak tinggalkan kesibukan, waktunya menunaikan shalat Dzuhur.',
      enabled: false,
      hour: 11,
      minute: 40,
    ),
    ReminderConfig(
      id: 'shalat_ashar',
      group: 'shalat',
      label: 'Shalat Ashar',
      title: 'Pengingat Shalat Ashar',
      body: 'Waktunya menunaikan shalat Ashar tepat waktu.',
      enabled: false,
      hour: 15,
      minute: 0,
    ),
    ReminderConfig(
      id: 'shalat_maghrib',
      group: 'shalat',
      label: 'Shalat Maghrib',
      title: 'Pengingat Shalat Maghrib',
      body: 'Matahari terbenam, waktunya menunaikan shalat Maghrib.',
      enabled: false,
      hour: 17,
      minute: 45,
    ),
    ReminderConfig(
      id: 'shalat_isya',
      group: 'shalat',
      label: 'Shalat Isya',
      title: 'Pengingat Shalat Isya',
      body: 'Waktunya menunaikan shalat Isya tepat waktu.',
      enabled: false,
      hour: 18,
      minute: 55,
    ),
  ];

  static Future<bool> hasPermission() async {
    try {
      final res = await _channel.invokeMethod<bool>('hasPermission');
      return res ?? false;
    } on MissingPluginException {
      return false;
    } catch (_) {
      return false;
    }
  }

  static Future<bool> requestPermission() async {
    try {
      final res = await _channel.invokeMethod<bool>('requestPermission');
      return res ?? false;
    } on MissingPluginException {
      return false;
    } catch (_) {
      return false;
    }
  }

  static Future<List<ReminderConfig>> loadConfigs() async {
    final prefs = await SharedPreferences.getInstance();
    final raw = prefs.getString(_prefsKey);
    final savedMap = <String, Map<String, dynamic>>{};
    if (raw != null && raw.isNotEmpty) {
      try {
        final list = jsonDecode(raw) as List<dynamic>;
        for (final entry in list.whereType<Map<String, dynamic>>()) {
          final id = (entry['id'] ?? '').toString();
          if (id.isNotEmpty) savedMap[id] = entry;
        }
      } catch (_) {}
    }
    return defaults.map((def) {
      final saved = savedMap[def.id];
      if (saved == null) return def;
      return def.copyWith(
        enabled: saved['enabled'] == true,
        hour: saved['hour'] is int ? saved['hour'] as int : def.hour,
        minute: saved['minute'] is int ? saved['minute'] as int : def.minute,
      );
    }).toList();
  }

  static Future<void> saveAndSync(List<ReminderConfig> configs) async {
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString(
      _prefsKey,
      jsonEncode(configs.map((c) => c.toJson()).toList()),
    );
    for (final cfg in configs) {
      await _pushOne(cfg);
    }
  }

  static Future<void> updateOne(List<ReminderConfig> all, ReminderConfig updated) async {
    final next = all.map((c) => c.id == updated.id ? updated : c).toList();
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString(
      _prefsKey,
      jsonEncode(next.map((c) => c.toJson()).toList()),
    );
    await _pushOne(updated);
  }

  static Future<void> _pushOne(ReminderConfig cfg) async {
    try {
      await _channel.invokeMethod('setReminder', {
        'id': cfg.id,
        'enabled': cfg.enabled,
        'hour': cfg.hour,
        'minute': cfg.minute,
        'title': cfg.title,
        'body': cfg.body,
      });
    } on MissingPluginException {
      // Ignored in non-Android / unit test environments.
    } catch (_) {}
  }

  static Future<bool> sendTestNotification() async {
    try {
      final res = await _channel.invokeMethod<bool>('testNotification', {
        'title': 'Pengingat Kaidah Aktif',
        'body': 'Alhamdulillah, notifikasi pengingat dzikir & waktu shalat berjalan baik.',
      });
      return res ?? false;
    } on MissingPluginException {
      return false;
    } catch (_) {
      return false;
    }
  }
}
