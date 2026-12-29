import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import '../services/daily_store.dart';
import '../theme/kaidah_theme.dart';

class DzikirScreen extends StatefulWidget {
  final String initialCategory;

  const DzikirScreen({super.key, this.initialCategory = 'pagi'});

  @override
  State<DzikirScreen> createState() => _DzikirScreenState();
}

class _DzikirScreenState extends State<DzikirScreen> {
  late String _category;
  List<DzikirItem> _all = [];
  Map<String, int> _counts = {};
  bool _showLatin = false;
  bool _loading = true;

  @override
  void initState() {
    super.initState();
    _category = widget.initialCategory;
    _load();
  }

  Future<void> _load() async {
    final items = await DailyStore.loadDzikirItems();
    final counts = await DailyStore.getDzikirCounts();
    final showLatin = await DailyStore.getShowLatin();
    if (!mounted) return;
    setState(() {
      _all = items;
      _counts = counts;
      _showLatin = showLatin;
      _loading = false;
    });
  }

  List<DzikirItem> get _filtered =>
      _all.where((e) => e.category == _category).toList();

  Future<void> _toggleLatin() async {
    final next = !_showLatin;
    setState(() => _showLatin = next);
    await DailyStore.setShowLatin(next);
  }

  Future<void> _increment(DzikirItem item) async {
    final cur = _counts[item.id] ?? 0;
    if (cur >= item.repeat) return;
    final nextVal = cur + 1;
    setState(() => _counts[item.id] = nextVal);
    if (nextVal >= item.repeat) {
      HapticFeedback.mediumImpact();
    } else {
      HapticFeedback.lightImpact();
    }
    await DailyStore.saveDzikirCounts(_counts);

    final list = _filtered;
    final allDone = list.isNotEmpty && list.every((e) => (_counts[e.id] ?? 0) >= e.repeat);
    if (allDone) {
      await DailyStore.markDzikirCategoryCompleted(_category);
      if (mounted && (_category == 'pagi' || _category == 'petang')) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text('${DailyStore.categoryLabel(_category)} selesai & tercatat di checklist hari ini.'),
          ),
        );
      }
    }
  }

  Future<void> _resetCategory() async {
    final list = _filtered;
    if (list.isEmpty) return;
    final confirm = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Reset hitungan?'),
        content: Text('Hitungan untuk ${DailyStore.categoryLabel(_category)} akan dikembalikan ke 0.'),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Batal')),
          TextButton(onPressed: () => Navigator.pop(ctx, true), child: const Text('Reset')),
        ],
      ),
    );
    if (confirm != true) return;
    setState(() {
      for (final item in list) {
        _counts.remove(item.id);
      }
    });
    await DailyStore.saveDzikirCounts(_counts);
  }

  @override
  Widget build(BuildContext context) {
    final c = KaidahColors.of(context);
    final items = _filtered;
    final doneCount = items.where((e) => (_counts[e.id] ?? 0) >= e.repeat).length;

    return Scaffold(
      appBar: AppBar(
        title: Text(DailyStore.categoryLabel(_category)),
        actions: [
          IconButton(
            tooltip: _showLatin ? 'Sembunyikan Latin' : 'Tampilkan Latin',
            icon: Icon(
              _showLatin ? Icons.translate_rounded : Icons.translate_outlined,
              color: _showLatin ? c.primary : c.muted,
            ),
            onPressed: _toggleLatin,
          ),
          IconButton(
            tooltip: 'Reset hitungan kategori ini',
            icon: Icon(Icons.refresh_rounded, color: c.muted),
            onPressed: _resetCategory,
          ),
        ],
      ),
      body: Column(
        children: [
          SizedBox(
            height: 46,
            child: ListView.separated(
              padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 4),
              scrollDirection: Axis.horizontal,
              itemCount: DailyStore.dzikirCategories.length,
              separatorBuilder: (_, _) => const SizedBox(width: 8),
              itemBuilder: (_, idx) {
                final entry = DailyStore.dzikirCategories[idx];
                final active = entry.key == _category;
                return ChoiceChip(
                  label: Text(entry.value),
                  selected: active,
                  showCheckmark: false,
                  selectedColor: c.primarySoft,
                  backgroundColor: c.surface,
                  side: BorderSide(color: active ? c.primary : c.border),
                  labelStyle: TextStyle(
                    fontSize: 13,
                    fontWeight: active ? FontWeight.w700 : FontWeight.w500,
                    color: active ? c.primary : c.muted,
                  ),
                  onSelected: (_) => setState(() => _category = entry.key),
                );
              },
            ),
          ),
          if (!_loading && items.isNotEmpty)
            Padding(
              padding: const EdgeInsets.fromLTRB(18, 10, 18, 4),
              child: Row(
                children: [
                  Expanded(
                    child: ClipRRect(
                      borderRadius: BorderRadius.circular(6),
                      child: LinearProgressIndicator(
                        value: doneCount / items.length,
                        minHeight: 6,
                        backgroundColor: c.surfaceAlt,
                        color: doneCount == items.length ? c.success : c.primary,
                      ),
                    ),
                  ),
                  const SizedBox(width: 12),
                  Text(
                    '$doneCount / ${items.length} selesai',
                    style: TextStyle(fontSize: 12, fontWeight: FontWeight.w600, color: c.muted),
                  ),
                ],
              ),
            ),
          Expanded(
            child: _loading
                ? Center(child: CircularProgressIndicator(color: c.primary))
                : ListView.builder(
                    padding: const EdgeInsets.fromLTRB(16, 12, 16, 28),
                    itemCount: items.length,
                    itemBuilder: (_, idx) {
                      final item = items[idx];
                      final count = _counts[item.id] ?? 0;
                      final done = count >= item.repeat;
                      return _buildCard(c, item, count, done, idx + 1);
                    },
                  ),
          ),
        ],
      ),
    );
  }

  Widget _buildCard(KaidahColors c, DzikirItem item, int count, bool done, int number) {
    return Container(
      margin: const EdgeInsets.only(bottom: 14),
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: c.surface,
        borderRadius: BorderRadius.circular(18),
        border: Border.all(color: done ? c.success.withValues(alpha: 0.45) : c.border),
        boxShadow: c.cardShadow,
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            children: [
              Container(
                width: 26,
                height: 26,
                alignment: Alignment.center,
                decoration: BoxDecoration(
                  color: done ? c.successBg : c.primarySoft,
                  borderRadius: BorderRadius.circular(8),
                ),
                child: done
                    ? Icon(Icons.check_rounded, size: 16, color: c.success)
                    : Text(
                        '$number',
                        style: TextStyle(fontSize: 12, fontWeight: FontWeight.w700, color: c.primary),
                      ),
              ),
              const SizedBox(width: 10),
              Expanded(
                child: Text(
                  item.title,
                  style: TextStyle(fontSize: 14.5, fontWeight: FontWeight.w700, color: c.text),
                ),
              ),
              Text(
                '${item.repeat}×',
                style: TextStyle(fontSize: 12, fontWeight: FontWeight.w600, color: c.muted),
              ),
            ],
          ),
          const SizedBox(height: 14),
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 14),
            decoration: BoxDecoration(
              color: c.arabicBg,
              borderRadius: BorderRadius.circular(12),
            ),
            child: Directionality(
              textDirection: TextDirection.rtl,
              child: Text(
                item.arabic,
                textAlign: TextAlign.right,
                style: TextStyle(
                  fontFamily: 'NotoNaskhArabic',
                  fontSize: 22,
                  height: 2.0,
                  color: c.text,
                ),
              ),
            ),
          ),
          if (_showLatin && item.latin.isNotEmpty) ...[
            const SizedBox(height: 10),
            Text(
              item.latin,
              style: TextStyle(
                fontSize: 13,
                fontStyle: FontStyle.italic,
                height: 1.5,
                color: c.muted,
              ),
            ),
          ],
          const SizedBox(height: 10),
          Text(
            item.translation,
            style: TextStyle(fontSize: 13.5, height: 1.55, color: c.text),
          ),
          if (item.benefit.isNotEmpty) ...[
            const SizedBox(height: 8),
            Text(
              'Faedah: ${item.benefit}',
              style: TextStyle(fontSize: 12, height: 1.45, color: c.muted),
            ),
          ],
          const SizedBox(height: 12),
          Row(
            children: [
              Expanded(
                child: Text(
                  item.source,
                  style: TextStyle(fontSize: 11.5, color: c.gold, fontWeight: FontWeight.w600),
                ),
              ),
              const SizedBox(width: 8),
              Material(
                color: done ? c.successBg : c.primarySoft,
                borderRadius: BorderRadius.circular(24),
                child: InkWell(
                  borderRadius: BorderRadius.circular(24),
                  onTap: done ? null : () => _increment(item),
                  child: Container(
                    constraints: const BoxConstraints(minHeight: 44, minWidth: 92),
                    padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
                    alignment: Alignment.center,
                    child: Row(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Icon(
                          done ? Icons.check_circle_rounded : Icons.touch_app_rounded,
                          size: 16,
                          color: done ? c.success : c.primary,
                        ),
                        const SizedBox(width: 6),
                        Text(
                          done ? 'Selesai' : '$count / ${item.repeat}',
                          style: TextStyle(
                            fontSize: 13,
                            fontWeight: FontWeight.w700,
                            color: done ? c.success : c.primary,
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
              ),
            ],
          ),
        ],
      ),
    );
  }
}
