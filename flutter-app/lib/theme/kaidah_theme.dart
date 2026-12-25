import 'package:flutter/material.dart';

class KaidahColors {
  final Color bg;
  final Color surface;
  final Color surfaceAlt;
  final Color border;
  final Color text;
  final Color muted;
  final Color primary;
  final Color primarySoft;
  final Color onPrimary;
  final Color userBubble;
  final Color userBubbleText;
  final Color gold;
  final Color arabicBg;
  final Color success;
  final Color successBg;
  final Color warn;
  final Color warnBg;
  final Color danger;
  final Color dangerBg;
  final Color indigo;
  final Color indigoBg;
  final bool isDark;

  const KaidahColors({
    required this.bg,
    required this.surface,
    required this.surfaceAlt,
    required this.border,
    required this.text,
    required this.muted,
    required this.primary,
    required this.primarySoft,
    required this.onPrimary,
    required this.userBubble,
    required this.userBubbleText,
    required this.gold,
    required this.arabicBg,
    required this.success,
    required this.successBg,
    required this.warn,
    required this.warnBg,
    required this.danger,
    required this.dangerBg,
    required this.indigo,
    required this.indigoBg,
    required this.isDark,
  });

  static const light = KaidahColors(
    bg: Color(0xFFF4F7FA),
    surface: Color(0xFFFFFFFF),
    surfaceAlt: Color(0xFFEDF2F7),
    border: Color(0xFFE4ECF4),
    text: Color(0xFF102033),
    muted: Color(0xFF66788C),
    primary: Color(0xFF1E9CE6),
    primarySoft: Color(0xFFE2F3FD),
    onPrimary: Color(0xFFFFFFFF),
    userBubble: Color(0xFFDCF0FC),
    userBubbleText: Color(0xFF102033),
    gold: Color(0xFFB5893D),
    arabicBg: Color(0xFFF5F8FC),
    success: Color(0xFF16A34A),
    successBg: Color(0xFFE9FBF0),
    warn: Color(0xFFD97706),
    warnBg: Color(0xFFFFF6E6),
    danger: Color(0xFFDC2626),
    dangerBg: Color(0xFFFEF2F2),
    indigo: Color(0xFF4F46E5),
    indigoBg: Color(0xFFEEF2FF),
    isDark: false,
  );

  static const dark = KaidahColors(
    bg: Color(0xFF0D1520),
    surface: Color(0xFF152130),
    surfaceAlt: Color(0xFF1C2B3D),
    border: Color(0xFF26374C),
    text: Color(0xFFEAF1F8),
    muted: Color(0xFF90A4BA),
    primary: Color(0xFF38BDF8),
    primarySoft: Color(0xFF16324A),
    onPrimary: Color(0xFF08121D),
    userBubble: Color(0xFF183954),
    userBubbleText: Color(0xFFEAF4FC),
    gold: Color(0xFFD4AF6A),
    arabicBg: Color(0xFF182738),
    success: Color(0xFF4ADE80),
    successBg: Color(0xFF12291E),
    warn: Color(0xFFFBBF24),
    warnBg: Color(0xFF2A2112),
    danger: Color(0xFFF87171),
    dangerBg: Color(0xFF2D1619),
    indigo: Color(0xFF818CF8),
    indigoBg: Color(0xFF1E1F3A),
    isDark: true,
  );

  static KaidahColors of(BuildContext context) {
    return Theme.of(context).brightness == Brightness.dark ? dark : light;
  }

  List<BoxShadow> get cardShadow => isDark
      ? [
          BoxShadow(
            color: Colors.black.withValues(alpha: 0.25),
            blurRadius: 14,
            offset: const Offset(0, 4),
          ),
        ]
      : [
          BoxShadow(
            color: const Color(0xFF1E3A5F).withValues(alpha: 0.055),
            blurRadius: 18,
            offset: const Offset(0, 5),
          ),
        ];

  List<BoxShadow> get pillShadow => isDark
      ? [
          BoxShadow(
            color: Colors.black.withValues(alpha: 0.32),
            blurRadius: 18,
            offset: const Offset(0, 6),
          ),
        ]
      : [
          BoxShadow(
            color: const Color(0xFF1E3A5F).withValues(alpha: 0.09),
            blurRadius: 22,
            offset: const Offset(0, 8),
          ),
        ];
}

class KaidahTheme {
  static ThemeData build(Brightness brightness) {
    final c = brightness == Brightness.dark ? KaidahColors.dark : KaidahColors.light;
    final base = ThemeData(
      useMaterial3: true,
      brightness: brightness,
      scaffoldBackgroundColor: c.bg,
      colorScheme: ColorScheme(
        brightness: brightness,
        primary: c.primary,
        onPrimary: c.onPrimary,
        secondary: c.gold,
        onSecondary: Colors.white,
        error: c.danger,
        onError: Colors.white,
        surface: c.surface,
        onSurface: c.text,
      ),
    );

    return base.copyWith(
      appBarTheme: AppBarTheme(
        backgroundColor: c.bg,
        foregroundColor: c.text,
        elevation: 0,
        scrolledUnderElevation: 0,
        surfaceTintColor: Colors.transparent,
        centerTitle: true,
        titleTextStyle: TextStyle(
          fontSize: 17,
          fontWeight: FontWeight.w700,
          color: c.text,
        ),
      ),
      dividerTheme: DividerThemeData(color: c.border, thickness: 1, space: 1),
      inputDecorationTheme: InputDecorationTheme(
        filled: true,
        fillColor: c.surfaceAlt,
        contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 14),
        border: OutlineInputBorder(
          borderRadius: BorderRadius.circular(14),
          borderSide: BorderSide.none,
        ),
        enabledBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(14),
          borderSide: BorderSide.none,
        ),
        focusedBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(14),
          borderSide: BorderSide(color: c.primary, width: 1.5),
        ),
        hintStyle: TextStyle(color: c.muted, fontSize: 14),
        labelStyle: TextStyle(color: c.muted, fontSize: 14),
      ),
      elevatedButtonTheme: ElevatedButtonThemeData(
        style: ElevatedButton.styleFrom(
          backgroundColor: c.primary,
          foregroundColor: c.onPrimary,
          minimumSize: const Size(0, 50),
          elevation: 0,
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
          textStyle: const TextStyle(fontWeight: FontWeight.w700, fontSize: 15),
        ),
      ),
      outlinedButtonTheme: OutlinedButtonThemeData(
        style: OutlinedButton.styleFrom(
          foregroundColor: c.text,
          minimumSize: const Size(0, 48),
          side: BorderSide(color: c.border),
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
          textStyle: const TextStyle(fontWeight: FontWeight.w600, fontSize: 14),
        ),
      ),
      snackBarTheme: SnackBarThemeData(
        backgroundColor: c.text,
        contentTextStyle: TextStyle(color: c.surface, fontSize: 13),
        behavior: SnackBarBehavior.floating,
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
      ),
      dialogTheme: DialogThemeData(
        backgroundColor: c.surface,
        surfaceTintColor: Colors.transparent,
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(20)),
      ),
      bottomSheetTheme: BottomSheetThemeData(
        backgroundColor: c.surface,
        surfaceTintColor: Colors.transparent,
        shape: const RoundedRectangleBorder(
          borderRadius: BorderRadius.vertical(top: Radius.circular(26)),
        ),
      ),
    );
  }
}
