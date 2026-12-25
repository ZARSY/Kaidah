class KaidahUser {
  final int id;
  final String username;
  final String displayName;
  final String role;
  final bool isActive;
  final String? lastLoginAt;

  const KaidahUser({
    required this.id,
    required this.username,
    required this.displayName,
    required this.role,
    required this.isActive,
    this.lastLoginAt,
  });

  bool get isAdmin => role == 'admin';

  factory KaidahUser.fromJson(Map<String, dynamic> j) => KaidahUser(
        id: (j['id'] as num?)?.toInt() ?? 0,
        username: (j['username'] ?? '').toString(),
        displayName: (j['display_name'] ?? j['username'] ?? '').toString(),
        role: (j['role'] ?? 'standard').toString(),
        isActive: j['is_active'] != false,
        lastLoginAt: j['last_login_at']?.toString(),
      );
}

class ChatSessionSummary {
  final String id;
  final String title;
  final String createdAt;
  final String updatedAt;
  final int messageCount;

  const ChatSessionSummary({
    required this.id,
    required this.title,
    required this.createdAt,
    required this.updatedAt,
    required this.messageCount,
  });

  factory ChatSessionSummary.fromJson(Map<String, dynamic> j) => ChatSessionSummary(
        id: (j['id'] ?? '').toString(),
        title: (j['title'] ?? 'Obrolan Baru').toString(),
        createdAt: (j['created_at'] ?? '').toString(),
        updatedAt: (j['updated_at'] ?? '').toString(),
        messageCount: (j['message_count'] as num?)?.toInt() ?? 0,
      );
}

class ChatSourcesFilter {
  bool quran;
  bool hadith;
  bool rumaysho;
  bool almanhaj;

  ChatSourcesFilter({
    this.quran = true,
    this.hadith = true,
    this.rumaysho = true,
    this.almanhaj = true,
  });

  bool get anyEnabled => quran || hadith || rumaysho || almanhaj;

  Map<String, bool> toJson() => {
        'quran': quran,
        'hadith': hadith,
        'rumaysho': rumaysho,
        'almanhaj': almanhaj,
      };
}

class KaidahMessage {
  final String role;
  String content;
  final String createdAt;
  String statusText;
  List<Map<String, dynamic>> steps;
  Map<String, dynamic>? sources;
  Map<String, dynamic>? usage;
  Map<String, dynamic>? meta;
  bool isStreaming;
  bool isError;

  KaidahMessage({
    required this.role,
    required this.content,
    required this.createdAt,
    this.statusText = '',
    List<Map<String, dynamic>>? steps,
    this.sources,
    this.usage,
    this.meta,
    this.isStreaming = false,
    this.isError = false,
  }) : steps = steps ?? <Map<String, dynamic>>[];

  factory KaidahMessage.fromJson(Map<String, dynamic> j) {
    final rawSteps = j['steps'];
    final parsedSteps = <Map<String, dynamic>>[];
    if (rawSteps is List) {
      for (final s in rawSteps) {
        if (s is Map) parsedSteps.add(Map<String, dynamic>.from(s));
      }
    }
    return KaidahMessage(
      role: (j['role'] ?? 'assistant').toString(),
      content: (j['content'] ?? '').toString(),
      createdAt: (j['created_at'] ?? '').toString(),
      steps: parsedSteps,
      sources: j['sources'] is Map ? Map<String, dynamic>.from(j['sources'] as Map) : null,
      usage: j['usage'] is Map ? Map<String, dynamic>.from(j['usage'] as Map) : null,
      meta: j['meta'] is Map ? Map<String, dynamic>.from(j['meta'] as Map) : null,
    );
  }
}

class SseEvent {
  final String event;
  final Map<String, dynamic> data;

  const SseEvent(this.event, this.data);
}
