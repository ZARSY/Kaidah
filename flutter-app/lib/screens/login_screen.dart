import 'package:flutter/material.dart';

import '../models/kaidah_models.dart';
import '../services/kaidah_api.dart';
import '../theme/kaidah_theme.dart';

class LoginScreen extends StatefulWidget {
  final KaidahApi api;
  final void Function(KaidahUser user) onLoggedIn;

  const LoginScreen({
    super.key,
    required this.api,
    required this.onLoggedIn,
  });

  @override
  State<LoginScreen> createState() => _LoginScreenState();
}

class _LoginScreenState extends State<LoginScreen> {
  final _formKey = GlobalKey<FormState>();
  final _userCtrl = TextEditingController();
  final _passCtrl = TextEditingController();
  bool _obscure = true;
  bool _loading = false;
  String? _error;

  @override
  void dispose() {
    _userCtrl.dispose();
    _passCtrl.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    if (!(_formKey.currentState?.validate() ?? false)) return;
    FocusScope.of(context).unfocus();
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final user = await widget.api.login(_userCtrl.text, _passCtrl.text);
      if (!mounted) return;
      widget.onLoggedIn(user);
    } on KaidahApiException catch (e) {
      if (!mounted) return;
      setState(() => _error = e.message);
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _openServerDialog() async {
    final ctrl = TextEditingController(text: widget.api.baseUrl);
    String? testMsg;
    bool testing = false;
    bool testOk = false;

    await showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setDlgState) {
          final c = KaidahColors.of(ctx);
          return Padding(
            padding: EdgeInsets.fromLTRB(20, 12, 20, MediaQuery.of(ctx).viewInsets.bottom + 24),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Center(
                  child: Container(
                    width: 40,
                    height: 4,
                    decoration: BoxDecoration(color: c.border, borderRadius: BorderRadius.circular(2)),
                  ),
                ),
                const SizedBox(height: 18),
                Text('Alamat Server', style: TextStyle(fontSize: 18, fontWeight: FontWeight.w700, color: c.text)),
                const SizedBox(height: 4),
                Text(
                  'Atur domain server Kaidah tanpa install ulang aplikasi.',
                  style: TextStyle(fontSize: 13.5, color: c.muted),
                ),
                const SizedBox(height: 16),
                TextField(
                  controller: ctrl,
                  keyboardType: TextInputType.url,
                  autocorrect: false,
                  decoration: const InputDecoration(
                    labelText: 'URL Server',
                    hintText: 'https://akidah.vizul.my.id',
                  ),
                ),
                if (testMsg != null) ...[
                  const SizedBox(height: 12),
                  Container(
                    padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
                    decoration: BoxDecoration(
                      color: testOk ? c.successBg : c.dangerBg,
                      borderRadius: BorderRadius.circular(12),
                    ),
                    child: Text(
                      testMsg!,
                      style: TextStyle(fontSize: 13, color: testOk ? c.success : c.danger),
                    ),
                  ),
                ],
                const SizedBox(height: 16),
                Row(
                  children: [
                    Expanded(
                      child: OutlinedButton(
                        onPressed: testing
                            ? null
                            : () async {
                                final url = ctrl.text.trim();
                                if (!url.startsWith('http://') && !url.startsWith('https://')) {
                                  setDlgState(() {
                                    testOk = false;
                                    testMsg = 'URL wajib diawali http:// atau https://';
                                  });
                                  return;
                                }
                                setDlgState(() {
                                  testing = true;
                                  testMsg = null;
                                });
                                try {
                                  final ok = await widget.api.checkHealth(url);
                                  setDlgState(() {
                                    testOk = ok;
                                    testMsg = ok ? 'Koneksi berhasil.' : 'Server belum siap.';
                                  });
                                } catch (e) {
                                  setDlgState(() {
                                    testOk = false;
                                    testMsg = e.toString();
                                  });
                                } finally {
                                  setDlgState(() => testing = false);
                                }
                              },
                        child: Text(testing ? 'Menguji...' : 'Uji Koneksi'),
                      ),
                    ),
                    const SizedBox(width: 10),
                    Expanded(
                      child: ElevatedButton(
                        onPressed: () async {
                          final url = ctrl.text.trim();
                          if (!url.startsWith('http://') && !url.startsWith('https://')) {
                            setDlgState(() {
                              testOk = false;
                              testMsg = 'URL wajib diawali http:// atau https://';
                            });
                            return;
                          }
                          await widget.api.storage.setServerUrl(url);
                          if (!ctx.mounted) return;
                          Navigator.of(ctx).pop();
                          setState(() {});
                        },
                        child: const Text('Simpan'),
                      ),
                    ),
                  ],
                ),
              ],
            ),
          );
        },
      ),
    );
    ctrl.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final c = KaidahColors.of(context);

    return Scaffold(
      body: SafeArea(
        child: Center(
          child: SingleChildScrollView(
            padding: const EdgeInsets.symmetric(horizontal: 24, vertical: 24),
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 400),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Image.asset(
                    'assets/img/logo-kaidah.png',
                    width: 80,
                    height: 80,
                    fit: BoxFit.contain,
                  ),
                  const SizedBox(height: 16),
                  Text(
                    'Selamat datang di Kaidah',
                    textAlign: TextAlign.center,
                    style: TextStyle(
                      fontSize: 24,
                      fontWeight: FontWeight.w700,
                      color: c.text,
                      height: 1.25,
                    ),
                  ),
                  const SizedBox(height: 6),
                  Text(
                    'Asisten dalil Al-Qur\'an, Hadits Shahih/Hasan,\nRumaysho & Almanhaj',
                    textAlign: TextAlign.center,
                    style: TextStyle(fontSize: 13.5, color: c.muted, height: 1.45),
                  ),
                  const SizedBox(height: 28),
                  Container(
                    padding: const EdgeInsets.all(22),
                    decoration: BoxDecoration(
                      color: c.surface,
                      borderRadius: BorderRadius.circular(22),
                      boxShadow: c.cardShadow,
                    ),
                    child: Form(
                      key: _formKey,
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.stretch,
                        children: [
                          TextFormField(
                            controller: _userCtrl,
                            textInputAction: TextInputAction.next,
                            autocorrect: false,
                            decoration: const InputDecoration(
                              hintText: 'Username',
                              prefixIcon: Icon(Icons.person_outline_rounded, size: 20),
                            ),
                            validator: (v) => (v == null || v.trim().isEmpty) ? 'Username wajib diisi' : null,
                          ),
                          const SizedBox(height: 12),
                          TextFormField(
                            controller: _passCtrl,
                            obscureText: _obscure,
                            textInputAction: TextInputAction.done,
                            onFieldSubmitted: (_) => _submit(),
                            decoration: InputDecoration(
                              hintText: 'Password',
                              prefixIcon: const Icon(Icons.lock_outline_rounded, size: 20),
                              suffixIcon: IconButton(
                                tooltip: _obscure ? 'Tampilkan' : 'Sembunyikan',
                                onPressed: () => setState(() => _obscure = !_obscure),
                                icon: Icon(
                                  _obscure ? Icons.visibility_outlined : Icons.visibility_off_outlined,
                                  size: 20,
                                ),
                              ),
                            ),
                            validator: (v) => (v == null || v.isEmpty) ? 'Password wajib diisi' : null,
                          ),
                          if (_error != null) ...[
                            const SizedBox(height: 12),
                            Container(
                              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
                              decoration: BoxDecoration(
                                color: c.dangerBg,
                                borderRadius: BorderRadius.circular(12),
                              ),
                              child: Text(_error!, style: TextStyle(fontSize: 13, color: c.danger)),
                            ),
                          ],
                          const SizedBox(height: 18),
                          ElevatedButton(
                            onPressed: _loading ? null : _submit,
                            child: _loading
                                ? SizedBox(
                                    width: 20,
                                    height: 20,
                                    child: CircularProgressIndicator(strokeWidth: 2.2, color: c.onPrimary),
                                  )
                                : const Text('Masuk'),
                          ),
                        ],
                      ),
                    ),
                  ),
                  const SizedBox(height: 18),
                  Material(
                    color: c.surface,
                    borderRadius: BorderRadius.circular(24),
                    child: InkWell(
                      borderRadius: BorderRadius.circular(24),
                      onTap: _openServerDialog,
                      child: Container(
                        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 9),
                        decoration: BoxDecoration(
                          borderRadius: BorderRadius.circular(24),
                          boxShadow: c.cardShadow,
                        ),
                        child: Row(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            Icon(Icons.dns_outlined, size: 15, color: c.primary),
                            const SizedBox(width: 6),
                            Text(
                              widget.api.baseUrl.replaceFirst(RegExp(r'^https?://'), ''),
                              style: TextStyle(fontSize: 12.5, color: c.muted, fontWeight: FontWeight.w500),
                            ),
                          ],
                        ),
                      ),
                    ),
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}
