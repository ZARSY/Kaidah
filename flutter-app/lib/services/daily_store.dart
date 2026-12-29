import 'dart:convert';
import 'package:flutter/services.dart';
import 'package:shared_preferences/shared_preferences.dart';

class DzikirItem {
  final String id;
  final String category;
  final String title;
  final String arabic;
  final String latin;
  final String translation;
  final String source;
  final int repeat;
  final String benefit;

  const DzikirItem({
    required this.id,
    required this.category,
    required this.title,
    required this.arabic,
    required this.latin,
    required this.translation,
    required this.source,
    required this.repeat,
    required this.benefit,
  });

  factory DzikirItem.fromJson(Map<String, dynamic> json) {
    return DzikirItem(
      id: (json['id'] ?? '').toString(),
      category: (json['category'] ?? '').toString(),
      title: (json['title'] ?? '').toString(),
      arabic: (json['arabic'] ?? '').toString(),
      latin: (json['latin'] ?? '').toString(),
      translation: (json['translation'] ?? '').toString(),
      source: (json['source'] ?? '').toString(),
      repeat: (json['repeat'] is int) ? json['repeat'] as int : int.tryParse('${json['repeat']}') ?? 1,
      benefit: (json['benefit'] ?? '').toString(),
    );
  }
}

class ChecklistItem {
  final String id;
  final String label;
  final bool isCustom;

  const ChecklistItem({
    required this.id,
    required this.label,
    this.isCustom = false,
  });

  Map<String, dynamic> toJson() => {'id': id, 'label': label};

  factory ChecklistItem.fromJson(Map<String, dynamic> json) => ChecklistItem(
        id: (json['id'] ?? '').toString(),
        label: (json['label'] ?? '').toString(),
        isCustom: true,
      );
}

class DailySummaryPoint {
  final DateTime date;
  final int done;
  final int total;

  const DailySummaryPoint({
    required this.date,
    required this.done,
    required this.total,
  });
}

class DailyStore {
  static const _dzikirCountsPrefix = 'kaidah_dzikir_counts_';
  static const _checklistDonePrefix = 'kaidah_checklist_done_';
  static const _customItemsKey = 'kaidah_checklist_custom_items';
  static const _showLatinKey = 'kaidah_dzikir_show_latin';

  static const List<ChecklistItem> defaultChecklistItems = [
    ChecklistItem(id: 'shalat_subuh', label: 'Shalat Subuh tepat waktu'),
    ChecklistItem(id: 'dzikir_pagi', label: 'Dzikir Pagi'),
    ChecklistItem(id: 'shalat_dzuhur', label: 'Shalat Dzuhur tepat waktu'),
    ChecklistItem(id: 'shalat_ashar', label: 'Shalat Ashar tepat waktu'),
    ChecklistItem(id: 'dzikir_petang', label: 'Dzikir Petang'),
    ChecklistItem(id: 'shalat_maghrib', label: 'Shalat Maghrib tepat waktu'),
    ChecklistItem(id: 'shalat_isya', label: 'Shalat Isya tepat waktu'),
    ChecklistItem(id: 'rawatib_dhuha', label: 'Shalat Rawatib / Dhuha'),
    ChecklistItem(id: 'tilawah', label: 'Tilawah Al-Qur\'an'),
    ChecklistItem(id: 'witir', label: 'Witir / Qiyamullail'),
  ];

  static const List<MapEntry<String, String>> dzikirCategories = [
    MapEntry('pagi', 'Pagi'),
    MapEntry('petang', 'Petang'),
    MapEntry('shalat', 'Shalat'),
    MapEntry('tidur', 'Tidur'),
    MapEntry('doa', 'Doa'),
  ];

  static List<DzikirItem>? _cachedItems;

  static String dateKey([DateTime? dt]) {
    final d = dt ?? DateTime.now();
    final m = d.month.toString().padLeft(2, '0');
    final day = d.day.toString().padLeft(2, '0');
    return '${d.year}-$m-$day';
  }

  static String recommendedCategory([DateTime? dt]) {
    final h = (dt ?? DateTime.now()).hour;
    if (h >= 4 && h < 12) return 'pagi';
    if (h >= 15 && h < 20) return 'petang';
    if (h >= 20 || h < 4) return 'tidur';
    return 'shalat';
  }

  static String categoryLabel(String category) {
    switch (category) {
      case 'pagi':
        return 'Dzikir Pagi';
      case 'petang':
        return 'Dzikir Petang';
      case 'shalat':
        return 'Setelah Shalat';
      case 'tidur':
        return 'Sebelum Tidur';
      case 'doa':
        return 'Doa Harian';
      default:
        return 'Dzikir';
    }
  }

  static List<DzikirItem> parseDzikirJson(String raw) {
    final decoded = jsonDecode(raw) as List<dynamic>;
    return decoded
        .whereType<Map<String, dynamic>>()
        .map(DzikirItem.fromJson)
        .toList();
  }

  static Future<List<DzikirItem>> loadDzikirItems() async {
    if (_cachedItems != null) return _cachedItems!;
    final raw = await rootBundle.loadString('assets/data/dzikir_shahih.json');
    _cachedItems = parseDzikirJson(raw);
    return _cachedItems!;
  }

  static Future<bool> getShowLatin() async {
    final prefs = await SharedPreferences.getInstance();
    return prefs.getBool(_showLatinKey) ?? false;
  }

  static Future<void> setShowLatin(bool value) async {
    final prefs = await SharedPreferences.getInstance();
    await prefs.setBool(_showLatinKey, value);
  }

  static Future<Map<String, int>> getDzikirCounts([DateTime? dt]) async {
    final prefs = await SharedPreferences.getInstance();
    final raw = prefs.getString('$_dzikirCountsPrefix${dateKey(dt)}');
    if (raw == null || raw.isEmpty) return {};
    try {
      final decoded = jsonDecode(raw) as Map<String, dynamic>;
      return decoded.map((k, v) => MapEntry(k, (v is int) ? v : int.tryParse('$v') ?? 0));
    } catch (_) {
      return {};
    }
  }

  static Future<void> saveDzikirCounts(Map<String, int> counts, [DateTime? dt]) async {
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString('$_dzikirCountsPrefix${dateKey(dt)}', jsonEncode(counts));
  }

  static Future<List<ChecklistItem>> getCustomChecklistItems() async {
    final prefs = await SharedPreferences.getInstance();
    final raw = prefs.getString(_customItemsKey);
    if (raw == null || raw.isEmpty) return [];
    try {
      final decoded = jsonDecode(raw) as List<dynamic>;
      return decoded
          .whereType<Map<String, dynamic>>()
          .map(ChecklistItem.fromJson)
          .where((e) => e.id.isNotEmpty && e.label.trim().isNotEmpty)
          .toList();
    } catch (_) {
      return [];
    }
  }

  static Future<List<ChecklistItem>> getAllChecklistItems() async {
    final custom = await getCustomChecklistItems();
    return [...defaultChecklistItems, ...custom];
  }

  static Future<ChecklistItem> addCustomChecklistItem(String label) async {
    final clean = label.trim();
    final items = await getCustomChecklistItems();
    final item = ChecklistItem(
      id: 'custom_${DateTime.now().millisecondsSinceEpoch}',
      label: clean,
      isCustom: true,
    );
    items.add(item);
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString(
      _customItemsKey,
      jsonEncode(items.map((e) => e.toJson()).toList()),
    );
    return item;
  }

  static Future<void> removeCustomChecklistItem(String id) async {
    final items = await getCustomChecklistItems();
    items.removeWhere((e) => e.id == id);
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString(
      _customItemsKey,
      jsonEncode(items.map((e) => e.toJson()).toList()),
    );
    final done = await getChecklistDone();
    if (done.remove(id)) {
      await setChecklistDone(done);
    }
  }

  static Future<Set<String>> getChecklistDone([DateTime? dt]) async {
    final prefs = await SharedPreferences.getInstance();
    final list = prefs.getStringList('$_checklistDonePrefix${dateKey(dt)}');
    return list == null ? <String>{} : list.toSet();
  }

  static Future<void> setChecklistDone(Set<String> done, [DateTime? dt]) async {
    final prefs = await SharedPreferences.getInstance();
    await prefs.setStringList('$_checklistDonePrefix${dateKey(dt)}', done.toList());
  }

  static Future<Set<String>> toggleChecklistItem(String id, [DateTime? dt]) async {
    final done = await getChecklistDone(dt);
    if (!done.remove(id)) {
      done.add(id);
    }
    await setChecklistDone(done, dt);
    return done;
  }

  static Future<void> markDzikirCategoryCompleted(String category) async {
    if (category != 'pagi' && category != 'petang') return;
    final checklistId = category == 'pagi' ? 'dzikir_pagi' : 'dzikir_petang';
    final done = await getChecklistDone();
    if (done.add(checklistId)) {
      await setChecklistDone(done);
    }
  }

  static Future<List<DailySummaryPoint>> getLast7DaysSummary() async {
    final allItems = await getAllChecklistItems();
    final validIds = allItems.map((e) => e.id).toSet();
    final total = allItems.length;
    final today = DateTime.now();
    final points = <DailySummaryPoint>[];
    for (var i = 6; i >= 0; i--) {
      final d = DateTime(today.year, today.month, today.day).subtract(Duration(days: i));
      final doneSet = await getChecklistDone(d);
      final count = doneSet.where(validIds.contains).length;
      points.add(DailySummaryPoint(date: d, done: count, total: total));
    }
    return points;
  }
}
