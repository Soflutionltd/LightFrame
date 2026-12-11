class PairingLink {
  final String origin;
  final String code;

  const PairingLink({required this.origin, required this.code});

  /// Parses `lightframe://pair?origin=https://...&code=...` or returns null.
  static PairingLink? tryParse(String raw) {
    final trimmed = raw.trim();
    if (trimmed.isEmpty) return null;
    final uri = Uri.tryParse(trimmed);
    if (uri == null) return null;
    if (uri.scheme != 'lightframe' || uri.host != 'pair') return null;

    final origin = normalizeOrigin(uri.queryParameters['origin'] ?? '');
    final code = (uri.queryParameters['code'] ?? '').trim();
    if (origin == null || code.isEmpty) return null;
    return PairingLink(origin: origin, code: code);
  }
}

/// Normalizes a user-typed instance URL into a clean HTTPS/HTTP origin without trailing slash.
String? normalizeOrigin(String raw) {
  var value = raw.trim();
  if (value.isEmpty) return null;
  if (!value.contains('://')) {
    value = 'https://$value';
  }
  final uri = Uri.tryParse(value);
  if (uri == null || !uri.hasScheme || uri.host.isEmpty) return null;
  if (uri.scheme != 'https' && uri.scheme != 'http') return null;
  final portPart = uri.hasPort ? ':${uri.port}' : '';
  return '${uri.scheme}://${uri.host}$portPart';
}

class InstanceSession {
  final String id;
  final String origin;
  final String deviceId;
  final String deviceName;
  final String accessToken;
  final DateTime accessExpiresAt;
  final String refreshToken;
  final DateTime refreshExpiresAt;
  final String? userEmail;
  final String? userName;
  final String? activeSiteId;

  const InstanceSession({
    required this.id,
    required this.origin,
    required this.deviceId,
    required this.deviceName,
    required this.accessToken,
    required this.accessExpiresAt,
    required this.refreshToken,
    required this.refreshExpiresAt,
    this.userEmail,
    this.userName,
    this.activeSiteId,
  });

  String get displayHost {
    final uri = Uri.tryParse(origin);
    return uri?.host.isNotEmpty == true ? uri!.host : origin;
  }

  InstanceSession copyWith({
    String? deviceName,
    String? accessToken,
    DateTime? accessExpiresAt,
    String? refreshToken,
    DateTime? refreshExpiresAt,
    String? userEmail,
    String? userName,
    String? activeSiteId,
  }) {
    return InstanceSession(
      id: id,
      origin: origin,
      deviceId: deviceId,
      deviceName: deviceName ?? this.deviceName,
      accessToken: accessToken ?? this.accessToken,
      accessExpiresAt: accessExpiresAt ?? this.accessExpiresAt,
      refreshToken: refreshToken ?? this.refreshToken,
      refreshExpiresAt: refreshExpiresAt ?? this.refreshExpiresAt,
      userEmail: userEmail ?? this.userEmail,
      userName: userName ?? this.userName,
      activeSiteId: activeSiteId ?? this.activeSiteId,
    );
  }

  Map<String, dynamic> toJson() => {
        'id': id,
        'origin': origin,
        'deviceId': deviceId,
        'deviceName': deviceName,
        'accessToken': accessToken,
        'accessExpiresAt': accessExpiresAt.toUtc().toIso8601String(),
        'refreshToken': refreshToken,
        'refreshExpiresAt': refreshExpiresAt.toUtc().toIso8601String(),
        'userEmail': userEmail,
        'userName': userName,
        'activeSiteId': activeSiteId,
      };

  factory InstanceSession.fromJson(Map<String, dynamic> json) {
    return InstanceSession(
      id: json['id'] as String,
      origin: json['origin'] as String,
      deviceId: json['deviceId'] as String,
      deviceName: (json['deviceName'] as String?) ?? 'LightFrame Mobile',
      accessToken: json['accessToken'] as String,
      accessExpiresAt: DateTime.parse(json['accessExpiresAt'] as String),
      refreshToken: json['refreshToken'] as String,
      refreshExpiresAt: DateTime.parse(json['refreshExpiresAt'] as String),
      userEmail: json['userEmail'] as String?,
      userName: json['userName'] as String?,
      activeSiteId: json['activeSiteId'] as String?,
    );
  }
}
