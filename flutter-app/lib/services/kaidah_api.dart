import 'dart:async';
import 'dart:convert';
import 'dart:io';

import '../models/kaidah_models.dart';
import 'kaidah_storage.dart';

class KaidahApiException implements Exception {
  final String message;
  final int statusCode;

  const KaidahApiException(this.message, {this.statusCode = 0});

  @override
  String toString() => message;
}

class ChatStreamHandle {
  final HttpClientRequest request;
  bool _cancelled = false;

  ChatStreamHandle(this.request);

  bool get isCancelled => _cancelled;

  void cancel() {
    _cancelled = true;
    try {
      request.abort();
    } catch (_) {}
  }
}

class KaidahApi {
  final KaidahStorage storage;
  final HttpClient _client;

  KaidahApi(this.storage) : _client = HttpClient() {
    _client.connectionTimeout = const Duration(seconds: 12);
    _client.idleTimeout = const Duration(seconds: 30);
  }

  String get baseUrl => storage.serverUrl;

  Uri _uri(String path, [String? overrideBase]) {
    final root = KaidahStorage.normalizeUrl(overrideBase ?? baseUrl);
    return Uri.parse('$root$path');
  }

  void _applyHeaders(HttpClientRequest req, {bool jsonBody = false}) {
    req.headers.set(HttpHeaders.acceptHeader, 'application/json');
    if (jsonBody) {
      req.headers.set(HttpHeaders.contentTypeHeader, 'application/json; charset=utf-8');
    }
    final tok = storage.sessionToken;
    if (tok.isNotEmpty) {
      req.headers.set(HttpHeaders.cookieHeader, 'kaidah_token=$tok');
    }
  }

  String? _extractCookieToken(HttpClientResponse res) {
    for (final c in res.cookies) {
      if (c.name == 'kaidah_token' && c.value.isNotEmpty) {
        return c.value;
      }
    }
    final rawHeaders = res.headers[HttpHeaders.setCookieHeader];
    if (rawHeaders != null) {
      for (final h in rawHeaders) {
        final match = RegExp(r'kaidah_token=([^;\s]+)').firstMatch(h);
        if (match != null && match.group(1)!.isNotEmpty) {
          return match.group(1);
        }
      }
    }
    return null;
  }

  Future<Map<String, dynamic>> _request(
    String method,
    String path, {
    Map<String, dynamic>? body,
    String? overrideBase,
    bool captureCookie = false,
  }) async {
    HttpClientRequest req;
    try {
      req = await _client.openUrl(method, _uri(path, overrideBase));
      _applyHeaders(req, jsonBody: body != null);
      if (body != null) {
        final bytes = utf8.encode(jsonEncode(body));
        req.contentLength = bytes.length;
        req.add(bytes);
      }
      final res = await req.close().timeout(const Duration(seconds: 25));
      if (captureCookie) {
        final tok = _extractCookieToken(res);
        if (tok != null) {
          await storage.setSessionToken(tok);
        }
      }
      final text = await res.transform(utf8.decoder).join();
      Map<String, dynamic> decoded;
      try {
        final raw = jsonDecode(text);
        decoded = raw is Map ? Map<String, dynamic>.from(raw) : {'ok': res.statusCode < 400};
      } catch (_) {
        throw KaidahApiException(
          'Respons server tidak valid (HTTP ${res.statusCode}).',
          statusCode: res.statusCode,
        );
      }
      if (res.statusCode >= 400 || decoded['ok'] == false) {
        throw KaidahApiException(
          (decoded['error'] ?? decoded['message'] ?? 'Permintaan gagal (HTTP ${res.statusCode}).').toString(),
          statusCode: res.statusCode,
        );
      }
      return decoded;
    } on KaidahApiException {
      rethrow;
    } on SocketException {
      throw const KaidahApiException('Tidak dapat terhubung ke server. Periksa internet atau alamat server.');
    } on TimeoutException {
      throw const KaidahApiException('Koneksi ke server melebihi batas waktu.');
    } catch (e) {
      throw KaidahApiException('Kendala koneksi: $e');
    }
  }

  Future<bool> checkHealth([String? overrideBase]) async {
    final res = await _request('GET', '/api/health', overrideBase: overrideBase);
    return res['ok'] == true;
  }

  Future<void> syncAppConfig() async {
    try {
      final res = await _request('GET', '/api/app-config');
      final fb = (res['fallback_url'] ?? '').toString().trim();
      if (fb.isNotEmpty) {
        await storage.setFallbackUrl(fb);
      }
    } catch (_) {
      final fb = storage.fallbackUrl;
      if (fb.isNotEmpty && fb != baseUrl) {
        try {
          if (await checkHealth(fb)) {
            await storage.setServerUrl(fb);
          }
        } catch (_) {}
      }
    }
  }

  Future<KaidahUser> login(String username, String password) async {
    final res = await _request(
      'POST',
      '/api/login',
      body: {'username': username.trim(), 'password': password},
      captureCookie: true,
    );
    return KaidahUser.fromJson(Map<String, dynamic>.from(res['user'] as Map));
  }

  Future<void> logout() async {
    try {
      await _request('POST', '/api/logout');
    } catch (_) {}
    await storage.clearSessionToken();
  }

  Future<KaidahUser> me() async {
    final res = await _request('GET', '/api/me');
    return KaidahUser.fromJson(Map<String, dynamic>.from(res['user'] as Map));
  }

  Future<String> changePassword(String oldPassword, String newPassword) async {
    final res = await _request('POST', '/api/me/password', body: {
      'old_password': oldPassword,
      'new_password': newPassword,
    });
    return (res['message'] ?? 'Password berhasil diperbarui.').toString();
  }

  Future<Map<String, dynamic>> getSourcesStatus() async {
    final res = await _request('GET', '/api/sources/status');
    return Map<String, dynamic>.from((res['status'] ?? {}) as Map);
  }

  Future<List<ChatSessionSummary>> listSessions() async {
    final res = await _request('GET', '/api/sessions');
    final list = res['sessions'] as List? ?? [];
    return list.map((e) => ChatSessionSummary.fromJson(Map<String, dynamic>.from(e as Map))).toList();
  }

  Future<List<KaidahMessage>> getSessionMessages(String sessionId) async {
    final res = await _request('GET', '/api/sessions/$sessionId');
    final sess = Map<String, dynamic>.from((res['session'] ?? {}) as Map);
    final rawMsgs = sess['messages'] as List? ?? [];
    return rawMsgs.map((e) => KaidahMessage.fromJson(Map<String, dynamic>.from(e as Map))).toList();
  }

  Future<void> deleteSession(String sessionId) async {
    await _request('DELETE', '/api/sessions/$sessionId');
  }

  Future<ChatStreamHandle> _consumeSseRequest({
    required HttpClientRequest req,
    required void Function(SseEvent event) onEvent,
    required void Function() onDone,
    required void Function(String error) onError,
  }) async {
    final handle = ChatStreamHandle(req);

    () async {
      try {
        final res = await req.close();
        if (res.statusCode >= 400) {
          final bodyText = await res.transform(utf8.decoder).join();
          String msg = 'Gagal mengirim pesan (HTTP ${res.statusCode}).';
          try {
            final j = jsonDecode(bodyText);
            if (j is Map && j['error'] != null) msg = j['error'].toString();
          } catch (_) {}
          if (!handle.isCancelled) onError(msg);
          return;
        }

        String currentEvent = 'message';
        final dataLines = <String>[];

        void flushEvent() {
          if (dataLines.isEmpty) return;
          final rawData = dataLines.join('\n').trim();
          dataLines.clear();
          final evName = currentEvent;
          currentEvent = 'message';
          if (rawData.isEmpty) return;
          try {
            final decoded = jsonDecode(rawData);
            if (decoded is Map) {
              onEvent(SseEvent(evName, Map<String, dynamic>.from(decoded)));
            }
          } catch (_) {}
        }

        final lineStream = res.transform(utf8.decoder).transform(const LineSplitter());
        await for (final line in lineStream) {
          if (handle.isCancelled) break;
          if (line.isEmpty) {
            flushEvent();
          } else if (line.startsWith(':')) {
            continue;
          } else if (line.startsWith('event:')) {
            currentEvent = line.substring(6).trim();
          } else if (line.startsWith('data:')) {
            dataLines.add(line.substring(5).trim());
          }
        }
        flushEvent();
        if (!handle.isCancelled) onDone();
      } catch (e) {
        if (!handle.isCancelled) {
          onError('Koneksi streaming terputus: $e');
        }
      }
    }();

    return handle;
  }

  Future<ChatStreamHandle> streamChat({
    required String message,
    String? sessionId,
    required String mode,
    required ChatSourcesFilter sources,
    required void Function(SseEvent event) onEvent,
    required void Function() onDone,
    required void Function(String error) onError,
  }) async {
    final req = await _client.postUrl(_uri('/api/chat/stream'));
    _applyHeaders(req, jsonBody: true);
    req.headers.set(HttpHeaders.acceptHeader, 'text/event-stream');
    final payload = jsonEncode({
      'message': message,
      'session_id': sessionId,
      'mode': mode,
      'sources': sources.toJson(),
    });
    final bytes = utf8.encode(payload);
    req.contentLength = bytes.length;
    req.add(bytes);

    return _consumeSseRequest(req: req, onEvent: onEvent, onDone: onDone, onError: onError);
  }

  Future<ChatStreamHandle> resumeChat({
    required String sessionId,
    required int offset,
    required void Function(SseEvent event) onEvent,
    required void Function() onDone,
    required void Function(String error) onError,
  }) async {
    final encodedId = Uri.encodeQueryComponent(sessionId);
    final req = await _client.getUrl(_uri('/api/chat/resume?session_id=$encodedId&offset=$offset'));
    _applyHeaders(req);
    req.headers.set(HttpHeaders.acceptHeader, 'text/event-stream');
    return _consumeSseRequest(req: req, onEvent: onEvent, onDone: onDone, onError: onError);
  }

  Future<void> stopChat(String sessionId) async {
    try {
      await _request('POST', '/api/chat/stop', body: {'session_id': sessionId});
    } catch (_) {}
  }

  // Admin APIs
  Future<List<KaidahUser>> adminListUsers() async {
    final res = await _request('GET', '/api/admin/users');
    final list = res['users'] as List? ?? [];
    return list.map((e) => KaidahUser.fromJson(Map<String, dynamic>.from(e as Map))).toList();
  }

  Future<void> adminCreateUser({
    required String username,
    required String displayName,
    required String password,
    required String role,
  }) async {
    await _request('POST', '/api/admin/users', body: {
      'username': username.trim(),
      'display_name': displayName.trim(),
      'password': password,
      'role': role,
    });
  }

  Future<void> adminDeleteUser(int id) async {
    await _request('DELETE', '/api/admin/users/$id');
  }

  Future<String> adminSyncSources({bool force = false}) async {
    final res = await _request('POST', '/api/admin/sources/sync', body: {'force': force});
    return (res['message'] ?? 'Sinkronisasi dimulai.').toString();
  }

  Future<Map<String, dynamic>> adminGetGateways() async {
    final res = await _request('GET', '/api/admin/gateways');
    return Map<String, dynamic>.from((res['config'] ?? {}) as Map);
  }

  Future<void> adminSetActiveGateway(String id) async {
    await _request('POST', '/api/admin/gateways/active', body: {'id': id});
  }

  Future<Map<String, dynamic>> adminProbeGateway(Map<String, dynamic> gw) async {
    return _request('POST', '/api/admin/gateways/probe', body: gw);
  }

  Future<Map<String, dynamic>> getAppConfig() async {
    return _request('GET', '/api/app-config');
  }

  Future<String> adminSaveAppConfig({
    required String serverUrl,
    required String fallbackUrl,
  }) async {
    final res = await _request('POST', '/api/admin/app-config', body: {
      'server_url': serverUrl.trim(),
      'fallback_url': fallbackUrl.trim(),
    });
    return (res['message'] ?? 'Pengaturan domain disimpan.').toString();
  }
}
