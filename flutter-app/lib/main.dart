import 'package:flutter/material.dart';

import 'models/kaidah_models.dart';
import 'screens/login_screen.dart';
import 'screens/main_shell.dart';
import 'services/kaidah_api.dart';
import 'services/kaidah_storage.dart';
import 'theme/kaidah_theme.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  final storage = await KaidahStorage.load();
  final api = KaidahApi(storage);
  runApp(KaidahApp(storage: storage, api: api));
}

class KaidahApp extends StatefulWidget {
  final KaidahStorage storage;
  final KaidahApi api;

  const KaidahApp({super.key, required this.storage, required this.api});

  @override
  State<KaidahApp> createState() => _KaidahAppState();
}

class _KaidahAppState extends State<KaidahApp> {
  late bool _darkMode;
  KaidahUser? _user;
  bool _checkingAuth = true;

  @override
  void initState() {
    super.initState();
    _darkMode = widget.storage.isDarkMode;
    _bootstrap();
  }

  Future<void> _bootstrap() async {
    await widget.api.syncAppConfig();
    if (widget.storage.sessionToken.isNotEmpty) {
      try {
        final user = await widget.api.me();
        if (mounted) setState(() => _user = user);
      } catch (_) {
        await widget.storage.clearSessionToken();
      }
    }
    if (mounted) setState(() => _checkingAuth = false);
  }

  Future<void> _toggleTheme() async {
    final next = !_darkMode;
    await widget.storage.setDarkMode(next);
    if (mounted) setState(() => _darkMode = next);
  }

  Future<void> _logout() async {
    await widget.api.logout();
    if (mounted) setState(() => _user = null);
  }

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'Kaidah',
      debugShowCheckedModeBanner: false,
      themeMode: _darkMode ? ThemeMode.dark : ThemeMode.light,
      theme: KaidahTheme.build(Brightness.light),
      darkTheme: KaidahTheme.build(Brightness.dark),
      home: _checkingAuth
          ? const _SplashView()
          : _user == null
              ? LoginScreen(
                  api: widget.api,
                  onLoggedIn: (u) => setState(() => _user = u),
                )
              : MainShell(
                  api: widget.api,
                  user: _user!,
                  isDarkMode: _darkMode,
                  onToggleTheme: _toggleTheme,
                  onLogout: _logout,
                ),
    );
  }
}

class _SplashView extends StatelessWidget {
  const _SplashView();

  @override
  Widget build(BuildContext context) {
    final c = KaidahColors.of(context);
    return Scaffold(
      body: Center(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Image.asset('assets/img/logo-kaidah.png', width: 72, height: 72),
            const SizedBox(height: 16),
            SizedBox(
              width: 24,
              height: 24,
              child: CircularProgressIndicator(strokeWidth: 2.2, color: c.primary),
            ),
          ],
        ),
      ),
    );
  }
}
