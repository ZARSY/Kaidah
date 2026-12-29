import 'dart:io';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:kaidah/services/daily_store.dart';

void main() {
  setUp(() {
    SharedPreferences.setMockInitialValues({});
  });

  test('dzikir_shahih.json is valid and has required fields across all 5 categories', () {
    final raw = File('assets/data/dzikir_shahih.json').readAsStringSync();
    final items = DailyStore.parseDzikirJson(raw);
    expect(items.length, greaterThanOrEqualTo(30));

    final categories = items.map((e) => e.category).toSet();
    expect(categories, containsAll(['pagi', 'petang', 'shalat', 'tidur', 'doa']));

    final ids = <String>{};
    for (final item in items) {
      expect(ids.add(item.id), isTrue, reason: 'Duplicate id: ${item.id}');
      expect(item.title.trim(), isNotEmpty);
      expect(item.arabic.trim(), isNotEmpty);
      expect(item.translation.trim(), isNotEmpty);
      expect(item.source.trim(), isNotEmpty);
      expect(item.repeat, greaterThanOrEqualTo(1));
    }
  });

  test('daily checklist toggle, custom items, and auto-tick dzikir work cleanly', () async {
    final initial = await DailyStore.getAllChecklistItems();
    expect(initial.length, DailyStore.defaultChecklistItems.length);

    final afterToggle = await DailyStore.toggleChecklistItem('shalat_subuh');
    expect(afterToggle.contains('shalat_subuh'), isTrue);

    await DailyStore.markDzikirCategoryCompleted('pagi');
    final afterDzikir = await DailyStore.getChecklistDone();
    expect(afterDzikir.contains('dzikir_pagi'), isTrue);

    final added = await DailyStore.addCustomChecklistItem('Sedekah harian');
    final withCustom = await DailyStore.getAllChecklistItems();
    expect(withCustom.any((e) => e.id == added.id && e.label == 'Sedekah harian'), isTrue);

    await DailyStore.removeCustomChecklistItem(added.id);
    final afterRemove = await DailyStore.getAllChecklistItems();
    expect(afterRemove.any((e) => e.id == added.id), isFalse);
  });

  test('recommendedCategory follows time of day', () {
    expect(DailyStore.recommendedCategory(DateTime(2026, 12, 29, 6, 0)), 'pagi');
    expect(DailyStore.recommendedCategory(DateTime(2026, 12, 29, 13, 0)), 'shalat');
    expect(DailyStore.recommendedCategory(DateTime(2026, 12, 29, 16, 30)), 'petang');
    expect(DailyStore.recommendedCategory(DateTime(2026, 12, 29, 21, 0)), 'tidur');
  });
}
