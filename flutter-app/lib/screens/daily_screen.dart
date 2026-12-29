import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import '../services/daily_store.dart';
import '../theme/kaidah_theme.dart';
import 'dzikir_screen.dart';
import 'reminders_screen.dart';

class DailyScreen extends StatefulWidget {
  final VoidCallback? onProgressChanged;

  const DailyScreen({super.key, this.onProgressChanged});

  @override
  State<DailyScreen> createState() => _DailyScreenState();
}

class _DailyScreenState extends State<DailyScreen> {
  List<ChecklistItem> _items = [];
  Set<String> _done = {};
  List<DailySummaryPoint> _week = [];
  Map<String, int> _dzikirCounts = {};
  List<DzikirItem> _dzikirItems = [];
  bool _loading = true;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    final items = await DailyStore.getAllChecklistItems();
    final done = await DailyStore.getChecklistDone();
    final week = await DailyStore.getLast7DaysSummary();
    final dzikirItems = await DailyStore.loadDzikirItems();
    final dzikirCounts = await DailyStore.getDzikirCounts();
    if (!mounted) return;
    setState(() {
      _items = items;
      _done = done;
      _week = week;
      _dzikirItems = dzikirItems;
      _dzikirCounts = dzikirCounts;
      _loading = false;
    });
  }

  Future<void> _openDzikir(String category) async {
    await Navigator.of(context).push(
      MaterialPageRoute(builder: (_) => DzikirScreen(initialCategory: category)),
    );
    await _load();
    widget.onProgressChanged?.call();
  }

  Future<void> _openReminders() async {
    await Navigator.of(context).push(
      MaterialPageRoute(builder: (_) => const RemindersScreen()),
    );
  }

  Future<void> _toggle(ChecklistItem item) async {
    HapticFeedback.selectionClick();
    final done = await DailyStore.toggleChecklistItem(item.id);
    final week = await DailyStore.getLast7DaysSummary();
    if (!mounted) return;
    setState(() {
      _done = done;
      _week = week;
    });
    widget.onProgressChanged?.call();
  }

  Future<void> _addCustom() async {
    final ctrl = TextEditingController();
    final label = await showDialog<String>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Tambah Amalan'),
        content: TextField(
          controller: ctrl,
          autofocus: true,
          textCapitalization: TextCapitalization.sentences,
          decoration: const InputDecoration(hintText: 'Mis. Sedekah harian, Murajaah 1 halaman'),
          onSubmitted: (v) => Navigator.pop(ctx, v.trim()),
        ),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('Batal')),
          TextButton(onPressed: () => Navigator.pop(ctx, ctrl.text.trim()), child: const Text('Simpan')),
        ],
      ),
    );
    ctrl.dispose();
    if (label == null || label.isEmpty) return;
    await DailyStore.addCustomChecklistItem(label);
    await _load();
    widget.onProgressChanged?.call();
  }

  Future<void> _removeCustom(ChecklistItem item) async {
    await DailyStore.removeCustomChecklistItem(item.id);
    await _load();
    widget.onProgressChanged?.call();
  }

  String _dayShort(DateTime d) {
    const days = ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'];
    return days[d.weekday - 1];
  }

  @override
  Widget build(BuildContext context) {
    final c = KaidahColors.of(context);
    final recCat = DailyStore.recommendedCategory();
    final recList = _dzikirItems.where((e) => e.category == recCat).toList();
    final recDone = recList.where((e) => (_dzikirCounts[e.id] ?? 0) >= e.repeat).length;
    final doneToday = _items.where((e) => _done.contains(e.id)).length;

    return SafeArea(
      bottom: false,
      child: RefreshIndicator(
        color: c.primary,
        onRefresh: _load,
        child: ListView(
          padding: const EdgeInsets.fromLTRB(18, 10, 18, 110),
          children: [
            Row(
              children: [
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        'Harian',
                        style: TextStyle(fontSize: 22, fontWeight: FontWeight.w700, color: c.text),
                      ),
                      Text(
                        'Dzikir shahih & checklist ibadah pribadi',
                        style: TextStyle(fontSize: 12.5, color: c.muted),
                      ),
                    ],
                  ),
                ),
                IconButton(
                  tooltip: 'Pengingat notifikasi',
                  style: IconButton.styleFrom(
                    backgroundColor: c.surface,
                    side: BorderSide(color: c.border),
                  ),
                  icon: Icon(Icons.notifications_outlined, color: c.text, size: 20),
                  onPressed: _openReminders,
                ),
              ],
            ),
            const SizedBox(height: 16),
            _buildDzikirHero(c, recCat, recDone, recList.length),
            const SizedBox(height: 12),
            SizedBox(
              height: 44,
              child: ListView.separated(
                scrollDirection: Axis.horizontal,
                itemCount: DailyStore.dzikirCategories.length,
                separatorBuilder: (_, _) => const SizedBox(width: 8),
                itemBuilder: (_, idx) {
                  final entry = DailyStore.dzikirCategories[idx];
                  final isRec = entry.key == recCat;
                  return ActionChip(
                    label: Text(entry.value),
                    backgroundColor: isRec ? c.primarySoft : c.surface,
                    side: BorderSide(color: isRec ? c.primary : c.border),
                    labelStyle: TextStyle(
                      fontSize: 13,
                      fontWeight: FontWeight.w600,
                      color: isRec ? c.primary : c.text,
                    ),
                    onPressed: () => _openDzikir(entry.key),
                  );
                },
              ),
            ),
            const SizedBox(height: 20),
            Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                Text(
                  'Checklist Ibadah Hari Ini',
                  style: TextStyle(fontSize: 15, fontWeight: FontWeight.w700, color: c.text),
                ),
                Text(
                  '$doneToday / ${_items.length}',
                  style: TextStyle(
                    fontSize: 13,
                    fontWeight: FontWeight.w700,
                    color: doneToday == _items.length && _items.isNotEmpty ? c.success : c.primary,
                  ),
                ),
              ],
            ),
            const SizedBox(height: 10),
            if (!_loading && _week.isNotEmpty) _buildWeekStrip(c),
            const SizedBox(height: 12),
            if (_loading)
              Padding(
                padding: const EdgeInsets.all(24),
                child: Center(child: CircularProgressIndicator(color: c.primary)),
              )
            else
              Container(
                decoration: BoxDecoration(
                  color: c.surface,
                  borderRadius: BorderRadius.circular(18),
                  border: Border.all(color: c.border),
                  boxShadow: c.cardShadow,
                ),
                child: Column(
                  children: [
                    for (var i = 0; i < _items.length; i++) ...[
                      if (i > 0) Divider(color: c.border, height: 1, indent: 52, endIndent: 16),
                      _buildChecklistRow(c, _items[i]),
                    ],
                  ],
                ),
              ),
            const SizedBox(height: 12),
            OutlinedButton.icon(
              onPressed: _addCustom,
              icon: const Icon(Icons.add_rounded, size: 18),
              label: const Text('Tambah amalan'),
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildDzikirHero(KaidahColors c, String recCat, int done, int total) {
    final completed = total > 0 && done >= total;
    return Material(
      color: c.surface,
      borderRadius: BorderRadius.circular(18),
      child: InkWell(
        borderRadius: BorderRadius.circular(18),
        onTap: () => _openDzikir(recCat),
        child: Container(
          padding: const EdgeInsets.all(16),
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(18),
            border: Border.all(color: completed ? c.success.withValues(alpha: 0.45) : c.border),
            boxShadow: c.cardShadow,
          ),
          child: Row(
            children: [
              Container(
                width: 46,
                height: 46,
                decoration: BoxDecoration(
                  color: completed ? c.successBg : c.primarySoft,
                  borderRadius: BorderRadius.circular(14),
                ),
                child: Icon(
                  completed
                      ? Icons.check_circle_rounded
                      : (recCat == 'tidur' ? Icons.nights_stay_outlined : Icons.wb_sunny_outlined),
                  color: completed ? c.success : c.primary,
                  size: 23,
                ),
              ),
              const SizedBox(width: 14),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      DailyStore.categoryLabel(recCat),
                      style: TextStyle(fontSize: 15.5, fontWeight: FontWeight.w700, color: c.text),
                    ),
                    const SizedBox(height: 2),
                    Text(
                      total == 0
                          ? 'Baca offline dengan hitungan ketukan'
                          : (completed ? 'Alhamdulillah, selesai hari ini' : '$done dari $total bacaan selesai • Offline'),
                      style: TextStyle(fontSize: 12.5, color: c.muted),
                    ),
                  ],
                ),
              ),
              Icon(Icons.arrow_forward_ios_rounded, size: 15, color: c.muted),
            ],
          ),
        ),
      ),
    );
  }

  Widget _buildWeekStrip(KaidahColors c) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 12),
      decoration: BoxDecoration(
        color: c.surface,
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: c.border),
      ),
      child: Row(
        mainAxisAlignment: MainAxisAlignment.spaceAround,
        children: [
          for (var i = 0; i < _week.length; i++)
            Builder(builder: (_) {
              final p = _week[i];
              final ratio = p.total == 0 ? 0.0 : p.done / p.total;
              final isToday = i == _week.length - 1;
              final fill = ratio == 0
                  ? c.surfaceAlt
                  : (ratio >= 0.8 ? c.success : c.primary.withValues(alpha: 0.35 + 0.65 * ratio));
              return Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Container(
                    width: 24,
                    height: 24,
                    alignment: Alignment.center,
                    decoration: BoxDecoration(
                      color: fill,
                      shape: BoxShape.circle,
                      border: isToday ? Border.all(color: c.text.withValues(alpha: 0.35), width: 1.5) : null,
                    ),
                    child: ratio >= 1.0
                        ? const Icon(Icons.check_rounded, size: 13, color: Colors.white)
                        : null,
                  ),
                  const SizedBox(height: 4),
                  Text(
                    _dayShort(p.date),
                    style: TextStyle(
                      fontSize: 10.5,
                      fontWeight: isToday ? FontWeight.w700 : FontWeight.w500,
                      color: isToday ? c.text : c.muted,
                    ),
                  ),
                ],
              );
            }),
        ],
      ),
    );
  }

  Widget _buildChecklistRow(KaidahColors c, ChecklistItem item) {
    final checked = _done.contains(item.id);
    return InkWell(
      onTap: () => _toggle(item),
      child: ConstrainedBox(
        constraints: const BoxConstraints(minHeight: 50),
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 8),
          child: Row(
            children: [
              Container(
                width: 24,
                height: 24,
                alignment: Alignment.center,
                decoration: BoxDecoration(
                  color: checked ? c.success : Colors.transparent,
                  borderRadius: BorderRadius.circular(7),
                  border: Border.all(
                    color: checked ? c.success : c.muted.withValues(alpha: 0.6),
                    width: 1.6,
                  ),
                ),
                child: checked
                    ? const Icon(Icons.check_rounded, size: 16, color: Colors.white)
                    : null,
              ),
              const SizedBox(width: 14),
              Expanded(
                child: Text(
                  item.label,
                  style: TextStyle(
                    fontSize: 14,
                    color: checked ? c.muted : c.text,
                    decoration: checked ? TextDecoration.lineThrough : null,
                    fontWeight: checked ? FontWeight.w400 : FontWeight.w500,
                  ),
                ),
              ),
              if (item.isCustom)
                IconButton(
                  icon: Icon(Icons.close_rounded, size: 18, color: c.muted),
                  onPressed: () => _removeCustom(item),
                ),
            ],
          ),
        ),
      ),
    );
  }
}
