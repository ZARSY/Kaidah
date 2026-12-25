import 'package:flutter/material.dart';

import '../models/kaidah_models.dart';
import '../services/kaidah_api.dart';
import '../theme/kaidah_theme.dart';

class SettingsScreen extends StatefulWidget {
  final KaidahApi api;
  final KaidahUser user;

  const SettingsScreen({super.key, required this.api, required this.user});

  @override
  State<SettingsScreen> createState() => _SettingsScreenState();
}

class _SettingsScreenState extends State<SettingsScreen> {
  late final TextEditingController _serverCtrl;
  final _oldPassCtrl = TextEditingController();
  final _newPassCtrl = TextEditingController();

  bool _testing = false;
  bool _savingPass = false;
  String? _connMsg;
  bool _connOk = false;

  @override
  void initState() {
    super.initState();
    _serverCtrl = TextEditingController(text: widget.api.baseUrl);
  }

  @override
  void dispose() {
    _serverCtrl.dispose();
    _oldPassCtrl.dispose();
    _newPassCtrl.dispose();
    super.dispose();
  }

  void _toast(String msg) {
    if (!mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(msg)));
  }

  Future<void> _testAndSaveServer() async {
    final url = _serverCtrl.text.trim();
    if (!url.startsWith('http://') && !url.startsWith('https://')) {
      setState(() {
        _connOk = false;
        _connMsg = 'URL wajib diawali http:// atau https://';
      });
      return;
    }
    setState(() {
      _testing = true;
      _connMsg = null;
    });
    try {
      final ok = await widget.api.checkHealth(url);
      if (ok) {
        await widget.api.storage.setServerUrl(url);
        setState(() {
          _connOk = true;
          _connMsg = 'Terhubung dan alamat server disimpan.';
        });
      } else {
        setState(() {
          _connOk = false;
          _connMsg = 'Server tidak merespons siap.';
        });
      }
    } catch (e) {
      setState(() {
        _connOk = false;
        _connMsg = e.toString();
      });
    } finally {
      if (mounted) setState(() => _testing = false);
    }
  }

  Future<void> _changePassword() async {
    if (_oldPassCtrl.text.isEmpty || _newPassCtrl.text.length < 4) {
      _toast('Isi password lama dan password baru (minimal 4 karakter).');
      return;
    }
    setState(() => _savingPass = true);
    try {
      final msg = await widget.api.changePassword(_oldPassCtrl.text, _newPassCtrl.text);
      _oldPassCtrl.clear();
      _newPassCtrl.clear();
      _toast(msg);
    } on KaidahApiException catch (e) {
      _toast(e.message);
    } finally {
      if (mounted) setState(() => _savingPass = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final c = KaidahColors.of(context);
    return Scaffold(
      appBar: AppBar(title: const Text('Pengaturan')),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          Container(
            padding: const EdgeInsets.all(18),
            decoration: BoxDecoration(
              color: c.surface,
              borderRadius: BorderRadius.circular(18),
              boxShadow: c.cardShadow,
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Text('Koneksi Server', style: TextStyle(fontSize: 15, fontWeight: FontWeight.w700, color: c.text)),
                const SizedBox(height: 10),
                TextField(
                  controller: _serverCtrl,
                  keyboardType: TextInputType.url,
                  autocorrect: false,
                  decoration: const InputDecoration(
                    labelText: 'Alamat Domain Utama',
                    hintText: 'https://akidah.vizul.my.id',
                  ),
                ),
                if (_connMsg != null) ...[
                  const SizedBox(height: 10),
                  Container(
                    padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
                    decoration: BoxDecoration(
                      color: _connOk ? c.successBg : c.dangerBg,
                      borderRadius: BorderRadius.circular(8),
                    ),
                    child: Text(_connMsg!, style: TextStyle(fontSize: 12.5, color: _connOk ? c.success : c.danger)),
                  ),
                ],
                const SizedBox(height: 12),
                ElevatedButton(
                  onPressed: _testing ? null : _testAndSaveServer,
                  child: Text(_testing ? 'Menguji Koneksi...' : 'Uji & Simpan Server'),
                ),
              ],
            ),
          ),
          const SizedBox(height: 16),
          Container(
            padding: const EdgeInsets.all(18),
            decoration: BoxDecoration(
              color: c.surface,
              borderRadius: BorderRadius.circular(18),
              boxShadow: c.cardShadow,
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Text('Ganti Password', style: TextStyle(fontSize: 15, fontWeight: FontWeight.w700, color: c.text)),
                const SizedBox(height: 10),
                TextField(
                  controller: _oldPassCtrl,
                  obscureText: true,
                  decoration: const InputDecoration(labelText: 'Password Lama'),
                ),
                const SizedBox(height: 10),
                TextField(
                  controller: _newPassCtrl,
                  obscureText: true,
                  decoration: const InputDecoration(labelText: 'Password Baru'),
                ),
                const SizedBox(height: 12),
                OutlinedButton(
                  onPressed: _savingPass ? null : _changePassword,
                  child: Text(_savingPass ? 'Menyimpan...' : 'Perbarui Password'),
                ),
              ],
            ),
          ),
          const SizedBox(height: 20),
          Center(
            child: Text(
              'Kaidah Native Mobile v2.3.0\nAkun: ${widget.user.username}',
              textAlign: TextAlign.center,
              style: TextStyle(fontSize: 12, color: c.muted, height: 1.5),
            ),
          ),
        ],
      ),
    );
  }
}
