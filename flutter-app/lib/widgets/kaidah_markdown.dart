import 'package:flutter/gestures.dart';
import 'package:flutter/material.dart';

import '../services/app_updater.dart';
import '../theme/kaidah_theme.dart';

class KaidahMarkdown extends StatefulWidget {
  final String text;

  const KaidahMarkdown({super.key, required this.text});

  @override
  State<KaidahMarkdown> createState() => _KaidahMarkdownState();
}

class _KaidahMarkdownState extends State<KaidahMarkdown> {
  static final RegExp _arabicChars = RegExp(r'[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF]');
  static final RegExp _inlinePattern = RegExp(
    r'(\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)|(https?:\/\/[^\s<>()]+)|\*\*[^*]+\*\*|\*[^*\n]+\*|`[^`\n]+`)',
  );

  final List<TapGestureRecognizer> _recognizers = [];

  @override
  void dispose() {
    _clearRecognizers();
    super.dispose();
  }

  void _clearRecognizers() {
    for (final r in _recognizers) {
      r.dispose();
    }
    _recognizers.clear();
  }

  bool _isArabicDominant(String line) {
    final trimmed = line.trim();
    if (trimmed.isEmpty) return false;
    final arabicCount = _arabicChars.allMatches(trimmed).length;
    if (arabicCount < 4) return false;
    final letters = trimmed.replaceAll(RegExp(r'[\s\d\p{P}\p{S}]', unicode: true), '').length;
    if (letters == 0) return false;
    return arabicCount / letters >= 0.45;
  }

  TapGestureRecognizer _linkRecognizer(String url) {
    final r = TapGestureRecognizer()..onTap = () => AppUpdater.openExternalUrl(url);
    _recognizers.add(r);
    return r;
  }

  @override
  Widget build(BuildContext context) {
    _clearRecognizers();
    final c = KaidahColors.of(context);
    final lines = widget.text.replaceAll('\r\n', '\n').split('\n');
    final widgets = <Widget>[];
    final arabicBuffer = <String>[];

    void flushArabic() {
      if (arabicBuffer.isEmpty) return;
      final verse = arabicBuffer.join('\n').trim();
      arabicBuffer.clear();
      if (verse.isEmpty) return;
      widgets.add(
        Container(
          width: double.infinity,
          margin: const EdgeInsets.symmetric(vertical: 8),
          padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
          decoration: BoxDecoration(
            color: c.arabicBg,
            borderRadius: BorderRadius.circular(12),
          ),
          child: Directionality(
            textDirection: TextDirection.rtl,
            child: Text(
              verse,
              textAlign: TextAlign.right,
              style: TextStyle(
                fontFamily: 'NotoNaskhArabic',
                fontSize: 21,
                height: 1.95,
                color: c.text,
              ),
            ),
          ),
        ),
      );
    }

    for (final rawLine in lines) {
      final trimmed = rawLine.trim();

      if (_isArabicDominant(trimmed)) {
        arabicBuffer.add(trimmed);
        continue;
      }
      flushArabic();

      if (trimmed.isEmpty) {
        widgets.add(const SizedBox(height: 6));
        continue;
      }

      if (trimmed == '---' || trimmed == '***') {
        widgets.add(Padding(
          padding: const EdgeInsets.symmetric(vertical: 10),
          child: Divider(color: c.border, height: 1),
        ));
        continue;
      }

      if (trimmed.startsWith('### ')) {
        widgets.add(Padding(
          padding: const EdgeInsets.only(top: 10, bottom: 3),
          child: Text(
            trimmed.substring(4).trim(),
            style: TextStyle(
              fontFamily: 'NotoSerif',
              fontSize: 15,
              fontWeight: FontWeight.w700,
              color: c.text,
            ),
          ),
        ));
        continue;
      }

      if (trimmed.startsWith('## ')) {
        widgets.add(Padding(
          padding: const EdgeInsets.only(top: 12, bottom: 4),
          child: Text(
            trimmed.substring(3).trim(),
            style: TextStyle(
              fontFamily: 'NotoSerif',
              fontSize: 16.5,
              fontWeight: FontWeight.w700,
              color: c.text,
            ),
          ),
        ));
        continue;
      }

      if (trimmed.startsWith('> ')) {
        final quote = trimmed.substring(2).trim();
        widgets.add(Container(
          width: double.infinity,
          margin: const EdgeInsets.symmetric(vertical: 4),
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 9),
          decoration: BoxDecoration(
            color: c.surfaceAlt,
            borderRadius: BorderRadius.circular(10),
          ),
          child: _buildRichText(quote, c, italicBase: true),
        ));
        continue;
      }

      final bulletMatch = RegExp(r'^[-*•]\s+(.+)$').firstMatch(trimmed);
      if (bulletMatch != null) {
        widgets.add(Padding(
          padding: const EdgeInsets.only(left: 2, top: 2, bottom: 2),
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Padding(
                padding: const EdgeInsets.only(top: 1, right: 8),
                child: Text('–', style: TextStyle(fontSize: 14.5, color: c.muted)),
              ),
              Expanded(child: _buildRichText(bulletMatch.group(1)!, c)),
            ],
          ),
        ));
        continue;
      }

      final numMatch = RegExp(r'^(\d+)[\.)]\s+(.+)$').firstMatch(trimmed);
      if (numMatch != null) {
        widgets.add(Padding(
          padding: const EdgeInsets.only(left: 2, top: 2, bottom: 2),
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              SizedBox(
                width: 22,
                child: Text(
                  '${numMatch.group(1)}.',
                  style: TextStyle(
                    fontFamily: 'NotoSerif',
                    fontSize: 14,
                    fontWeight: FontWeight.w700,
                    color: c.muted,
                  ),
                ),
              ),
              Expanded(child: _buildRichText(numMatch.group(2)!, c)),
            ],
          ),
        ));
        continue;
      }

      widgets.add(Padding(
        padding: const EdgeInsets.symmetric(vertical: 2),
        child: _buildRichText(trimmed, c),
      ));
    }

    flushArabic();
    return SelectionArea(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: widgets,
      ),
    );
  }

  Widget _buildRichText(String input, KaidahColors c, {bool italicBase = false}) {
    final baseStyle = TextStyle(
      fontFamily: 'NotoSerif',
      fontSize: 14.5,
      height: 1.62,
      color: c.text,
      fontStyle: italicBase ? FontStyle.italic : FontStyle.normal,
    );

    final spans = <InlineSpan>[];
    var cursor = 0;

    for (final match in _inlinePattern.allMatches(input)) {
      if (match.start > cursor) {
        spans.add(TextSpan(text: input.substring(cursor, match.start)));
      }
      final mdLabel = match.group(2);
      final mdUrl = match.group(3);
      final bareUrl = match.group(4);
      final token = match.group(0)!;

      if (mdLabel != null && mdUrl != null) {
        spans.add(TextSpan(
          text: mdLabel,
          style: TextStyle(
            color: c.primary,
            decoration: TextDecoration.underline,
            decorationColor: c.primary.withValues(alpha: 0.6),
          ),
          recognizer: _linkRecognizer(mdUrl),
        ));
      } else if (bareUrl != null) {
        var cleanUrl = bareUrl;
        var trailing = '';
        while (cleanUrl.isNotEmpty && RegExp(r'[.,;:!?\)]').hasMatch(cleanUrl[cleanUrl.length - 1])) {
          trailing = cleanUrl[cleanUrl.length - 1] + trailing;
          cleanUrl = cleanUrl.substring(0, cleanUrl.length - 1);
        }
        spans.add(TextSpan(
          text: cleanUrl,
          style: TextStyle(
            color: c.primary,
            decoration: TextDecoration.underline,
            decorationColor: c.primary.withValues(alpha: 0.6),
          ),
          recognizer: _linkRecognizer(cleanUrl),
        ));
        if (trailing.isNotEmpty) {
          spans.add(TextSpan(text: trailing));
        }
      } else if (token.startsWith('**') && token.endsWith('**') && token.length > 4) {
        spans.add(TextSpan(
          text: token.substring(2, token.length - 2),
          style: const TextStyle(fontWeight: FontWeight.w700),
        ));
      } else if (token.startsWith('*') && token.endsWith('*') && token.length > 2) {
        spans.add(TextSpan(
          text: token.substring(1, token.length - 1),
          style: const TextStyle(fontStyle: FontStyle.italic),
        ));
      } else if (token.startsWith('`') && token.endsWith('`') && token.length > 2) {
        spans.add(TextSpan(
          text: token.substring(1, token.length - 1),
          style: TextStyle(
            fontFamily: 'monospace',
            fontSize: 13,
            backgroundColor: c.surfaceAlt,
            color: c.text,
          ),
        ));
      } else {
        spans.add(TextSpan(text: token));
      }
      cursor = match.end;
    }
    if (cursor < input.length) {
      spans.add(TextSpan(text: input.substring(cursor)));
    }

    return Text.rich(TextSpan(style: baseStyle, children: spans));
  }
}
