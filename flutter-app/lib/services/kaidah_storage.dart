import 'package:shared_preferences/shared_preferences.dart';

class KaidahStorage {
  static const defaultServerUrl = 'https://akidah.vizul.my.id';
  static const _kServerUrl = 'kaidah_server_url';
  static const _kFallbackUrl = 'kaidah_fallback_url';
  static const _kToken = 'kaidah_session_token';
  static const _kDarkMode = 'kaidah_dark_mode';

  final SharedPreferences _prefs;

  KaidahStorage._(this._prefs);

  static Future<KaidahStorage> load() async {
    final prefs = await SharedPreferences.getInstance();
    return KaidahStorage._(prefs);
  }

  String get serverUrl {
    final raw = (_prefs.getString(_kServerUrl) ?? defaultServerUrl).trim();
    return normalizeUrl(raw.isEmpty ? defaultServerUrl : raw);
  }

  Future<void> setServerUrl(String url) => _prefs.setString(_kServerUrl, normalizeUrl(url));

  String get fallbackUrl => normalizeUrl((_prefs.getString(_kFallbackUrl) ?? '').trim());

  Future<void> setFallbackUrl(String url) => _prefs.setString(_kFallbackUrl, normalizeUrl(url));

  String get sessionToken => _prefs.getString(_kToken) ?? '';

  Future<void> setSessionToken(String token) => _prefs.setString(_kToken, token);

  Future<void> clearSessionToken() => _prefs.remove(_kToken);

  bool get isDarkMode => _prefs.getBool(_kDarkMode) ?? false;

  Future<void> setDarkMode(bool value) => _prefs.setBool(_kDarkMode, value);

  static String normalizeUrl(String raw) {
    var s = raw.trim();
    while (s.endsWith('/')) {
      s = s.substring(0, s.length - 1);
    }
    return s;
  }
}
