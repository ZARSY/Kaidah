import 'dart:io';

import 'package:flutter/services.dart';

import 'kaidah_api.dart';

class AppUpdateInfo {
  final String localVersion;
  final int localVersionCode;
  final String remoteVersion;
  final int remoteVersionCode;
  final String releaseNotes;
  final String apkFullUrl;
  final int apkSizeBytes;
  final bool apkAvailable;
  final bool hasUpdate;

  const AppUpdateInfo({
    required this.localVersion,
    required this.localVersionCode,
    required this.remoteVersion,
    required this.remoteVersionCode,
    required this.releaseNotes,
    required this.apkFullUrl,
    required this.apkSizeBytes,
    required this.apkAvailable,
    required this.hasUpdate,
  });

  String get formattedSize {
    if (apkSizeBytes <= 0) return '-';
    final mb = apkSizeBytes / (1024 * 1024);
    return '${mb.toStringAsFixed(1)} MB';
  }
}

class AppUpdater {
  static const _channel = MethodChannel('id.vizul.kaidah/updater');
  static const fallbackVersionName = '2.3.0';
  static const fallbackVersionCode = 8;

  static Future<Map<String, dynamic>> getLocalAppInfo() async {
    try {
      final res = await _channel.invokeMapMethod<String, dynamic>('getAppInfo');
      if (res != null) return res;
    } catch (_) {}
    return {
      'versionName': fallbackVersionName,
      'versionCode': fallbackVersionCode,
      'cacheDir': Directory.systemTemp.path,
    };
  }

  static Future<AppUpdateInfo> checkForUpdate(KaidahApi api) async {
    final local = await getLocalAppInfo();
    final localVer = (local['versionName'] ?? fallbackVersionName).toString();
    final localCode = (local['versionCode'] as num?)?.toInt() ?? fallbackVersionCode;

    final cfg = await api.getAppConfig();
    final remoteVer = (cfg['app_version'] ?? localVer).toString();
    final remoteCode = (cfg['app_version_code'] as num?)?.toInt() ?? localCode;
    final notes = (cfg['release_notes'] ?? '').toString().trim();
    final apkPath = (cfg['apk_url'] ?? '/download/kaidah.apk').toString().trim();
    final apkAvailable = cfg['apk_available'] == true;
    final apkSize = (cfg['apk_size_bytes'] as num?)?.toInt() ?? 0;

    final fullUrl = (apkPath.startsWith('http://') || apkPath.startsWith('https://'))
        ? apkPath
        : '${api.baseUrl}${apkPath.startsWith('/') ? apkPath : '/$apkPath'}';

    return AppUpdateInfo(
      localVersion: localVer,
      localVersionCode: localCode,
      remoteVersion: remoteVer,
      remoteVersionCode: remoteCode,
      releaseNotes: notes,
      apkFullUrl: fullUrl,
      apkSizeBytes: apkSize,
      apkAvailable: apkAvailable,
      hasUpdate: apkAvailable && remoteCode > localCode,
    );
  }

  static Future<void> downloadAndInstall({
    required String fullUrl,
    required void Function(double progress) onProgress,
  }) async {
    final local = await getLocalAppInfo();
    final cacheDir = (local['cacheDir'] ?? Directory.systemTemp.path).toString();
    final outFile = File('$cacheDir/kaidah-update.apk');
    if (await outFile.exists()) {
      await outFile.delete();
    }

    final client = HttpClient();
    client.connectionTimeout = const Duration(seconds: 20);
    IOSink? sink;
    try {
      final req = await client.getUrl(Uri.parse(fullUrl));
      final res = await req.close();
      if (res.statusCode < 200 || res.statusCode >= 300) {
        throw Exception('Gagal mengunduh pembaruan (HTTP ${res.statusCode}).');
      }
      final total = res.contentLength;
      var received = 0;
      sink = outFile.openWrite();

      await for (final chunk in res) {
        sink.add(chunk);
        received += chunk.length;
        if (total > 0) {
          onProgress((received / total).clamp(0.0, 1.0));
        }
      }
      await sink.flush();
      await sink.close();
      sink = null;
      onProgress(1.0);

      await _channel.invokeMethod('installApk', {'path': outFile.path});
    } finally {
      if (sink != null) {
        await sink.close();
      }
      client.close(force: true);
    }
  }

  static Future<void> openExternalUrl(String url) async {
    await _channel.invokeMethod('openUrl', {'url': url});
  }
}
