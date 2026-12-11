import 'dart:convert';
import 'dart:io' show Platform;
import 'package:http/http.dart' as http;
import '../models/bootstrap_models.dart';
import '../models/instance_session.dart';
import '../models/media_models.dart';
import '../models/page_models.dart';

class LightFrameApiException implements Exception {
  final int statusCode;
  final String message;
  final bool requiresReauth;

  const LightFrameApiException({
    required this.statusCode,
    required this.message,
    this.requiresReauth = false,
  });

  @override
  String toString() => message;
}

typedef SessionUpdatedCallback = Future<void> Function(InstanceSession updated);

class LightFrameApi {
  final http.Client _client;
  final String appVersion;

  LightFrameApi({http.Client? client, this.appVersion = '1.0.0'})
      : _client = client ?? http.Client();

  String _detectPlatform() {
    try {
      if (Platform.isIOS) return 'ios';
      if (Platform.isAndroid) return 'android';
    } catch (_) {
      // Non-IO test environments
    }
    return 'other';
  }

  String _defaultDeviceName() {
    try {
      if (Platform.isIOS) return 'iPhone';
      if (Platform.isAndroid) return 'Android';
    } catch (_) {
      // Non-IO test environments
    }
    return 'LightFrame Mobile';
  }

  Uri _uri(String origin, String path) {
    final cleanOrigin = origin.replaceAll(RegExp(r'/+$'), '');
    final cleanPath = path.startsWith('/') ? path : '/$path';
    return Uri.parse('$cleanOrigin$cleanPath');
  }

  Map<String, dynamic> _decodeJsonMap(http.Response response) {
    if (response.body.isEmpty) return const {};
    try {
      final decoded = jsonDecode(response.body);
      if (decoded is Map<String, dynamic>) return decoded;
      return const {};
    } catch (_) {
      return const {};
    }
  }

  String _extractErrorMessage(http.Response response, String fallback) {
    final body = _decodeJsonMap(response);
    final raw = body['message'] ?? body['error'];
    if (raw is String && raw.trim().isNotEmpty) return raw.trim();
    return fallback;
  }

  /// Exchanges a 5-minute pairing code for rotating mobile session tokens.
  Future<InstanceSession> pairWithCode({
    required String origin,
    required String code,
    String? deviceName,
  }) async {
    final normalizedOrigin = normalizeOrigin(origin);
    if (normalizedOrigin == null) {
      throw const LightFrameApiException(
        statusCode: 400,
        message: 'Adresse du site invalide.',
      );
    }

    final response = await _client.post(
      _uri(normalizedOrigin, '/api/mobile/v1/pair/exchange'),
      headers: const {'content-type': 'application/json'},
      body: jsonEncode({
        'code': code.trim(),
        'deviceName': (deviceName?.trim().isNotEmpty == true)
            ? deviceName!.trim()
            : _defaultDeviceName(),
        'platform': _detectPlatform(),
        'appVersion': appVersion,
      }),
    );

    if (response.statusCode < 200 || response.statusCode >= 300) {
      throw LightFrameApiException(
        statusCode: response.statusCode,
        message: _extractErrorMessage(
          response,
          'Code invalide ou expiré. Générez un nouveau code dans votre profil.',
        ),
      );
    }

    final payload = _decodeJsonMap(response);
    final device = (payload['device'] as Map<String, dynamic>?) ?? const {};
    final resolvedOrigin =
        normalizeOrigin((payload['instanceOrigin'] as String?) ?? '') ??
            normalizedOrigin;
    final deviceId = (device['id'] as String?) ?? '';
    return InstanceSession(
      id: '$resolvedOrigin#$deviceId',
      origin: resolvedOrigin,
      deviceId: deviceId,
      deviceName: (device['deviceName'] as String?) ?? _defaultDeviceName(),
      accessToken: payload['accessToken'] as String,
      accessExpiresAt: DateTime.parse(payload['accessExpiresAt'] as String),
      refreshToken: payload['refreshToken'] as String,
      refreshExpiresAt: DateTime.parse(payload['refreshExpiresAt'] as String),
    );
  }

  Future<InstanceSession> refreshTokens(InstanceSession session) async {
    final response = await _client.post(
      _uri(session.origin, '/api/mobile/v1/auth/refresh'),
      headers: const {'content-type': 'application/json'},
      body: jsonEncode({'refreshToken': session.refreshToken}),
    );

    if (response.statusCode < 200 || response.statusCode >= 300) {
      throw LightFrameApiException(
        statusCode: response.statusCode,
        message: _extractErrorMessage(
          response,
          'Session expirée. Reconnectez ce site par QR code.',
        ),
        requiresReauth: response.statusCode == 401 || response.statusCode == 403,
      );
    }

    final payload = _decodeJsonMap(response);
    return session.copyWith(
      accessToken: payload['accessToken'] as String,
      accessExpiresAt: DateTime.parse(payload['accessExpiresAt'] as String),
      refreshToken: payload['refreshToken'] as String,
      refreshExpiresAt: DateTime.parse(payload['refreshExpiresAt'] as String),
    );
  }

  Future<http.Response> _authedRequest({
    required InstanceSession session,
    required SessionUpdatedCallback onSessionUpdated,
    required Future<http.Response> Function(String accessToken) send,
  }) async {
    var current = session;
    final now = DateTime.now().toUtc();
    if (current.accessExpiresAt.toUtc().isBefore(now.add(const Duration(minutes: 2)))) {
      current = await refreshTokens(current);
      await onSessionUpdated(current);
    }

    var response = await send(current.accessToken);
    if (response.statusCode == 401) {
      current = await refreshTokens(current);
      await onSessionUpdated(current);
      response = await send(current.accessToken);
    }
    return response;
  }

  Future<BootstrapPayload> fetchBootstrap({
    required InstanceSession session,
    required SessionUpdatedCallback onSessionUpdated,
  }) async {
    final response = await _authedRequest(
      session: session,
      onSessionUpdated: onSessionUpdated,
      send: (token) => _client.get(
        _uri(session.origin, '/api/mobile/v1/bootstrap'),
        headers: {'authorization': 'Bearer $token'},
      ),
    );

    if (response.statusCode < 200 || response.statusCode >= 300) {
      throw LightFrameApiException(
        statusCode: response.statusCode,
        message: _extractErrorMessage(
          response,
          'Impossible de charger les informations du site.',
        ),
        requiresReauth: response.statusCode == 401,
      );
    }
    return BootstrapPayload.fromJson(_decodeJsonMap(response));
  }

  Future<void> logout(InstanceSession session) async {
    try {
      await _client.post(
        _uri(session.origin, '/api/mobile/v1/auth/logout'),
        headers: {'authorization': 'Bearer ${session.accessToken}'},
      );
    } catch (_) {
      // Best-effort remote revoke; local credentials are always removed.
    }
  }

  Future<List<CmsPage>> listPages({
    required InstanceSession session,
    required SessionUpdatedCallback onSessionUpdated,
    required String siteId,
  }) async {
    final response = await _authedRequest(
      session: session,
      onSessionUpdated: onSessionUpdated,
      send: (token) => _client.get(
        _uri(session.origin, '/api/sites/$siteId/pages'),
        headers: {'authorization': 'Bearer $token'},
      ),
    );
    if (response.statusCode < 200 || response.statusCode >= 300) {
      throw LightFrameApiException(
        statusCode: response.statusCode,
        message: _extractErrorMessage(response, 'Impossible de charger les pages.'),
      );
    }
    final payload = _decodeJsonMap(response);
    final rawPages = (payload['pages'] as List<dynamic>?) ?? const [];
    return rawPages
        .whereType<Map<String, dynamic>>()
        .map(CmsPage.fromJson)
        .toList(growable: false);
  }

  Future<CmsPage> getPage({
    required InstanceSession session,
    required SessionUpdatedCallback onSessionUpdated,
    required String pageId,
  }) async {
    final response = await _authedRequest(
      session: session,
      onSessionUpdated: onSessionUpdated,
      send: (token) => _client.get(
        _uri(session.origin, '/api/pages/$pageId'),
        headers: {'authorization': 'Bearer $token'},
      ),
    );
    if (response.statusCode < 200 || response.statusCode >= 300) {
      throw LightFrameApiException(
        statusCode: response.statusCode,
        message: _extractErrorMessage(response, 'Impossible de charger la page.'),
      );
    }
    final payload = _decodeJsonMap(response);
    return CmsPage.fromJson(payload['page'] as Map<String, dynamic>);
  }

  Future<CmsPage> updatePageDraft({
    required InstanceSession session,
    required SessionUpdatedCallback onSessionUpdated,
    required String pageId,
    String? title,
    String? slug,
    Map<String, dynamic>? seo,
    List<CmsBlock>? blocks,
    int? expectedRevision,
    bool saveVersion = false,
  }) async {
    final body = <String, dynamic>{};
    if (title != null) body['title'] = title;
    if (slug != null) body['slug'] = slug;
    if (seo != null) body['seo'] = seo;
    if (blocks != null) {
      body['content'] = {'blocks': blocks.map((b) => b.toJson()).toList()};
    }
    if (expectedRevision != null) body['expected_revision'] = expectedRevision;
    if (saveVersion) body['save_version'] = true;

    final response = await _authedRequest(
      session: session,
      onSessionUpdated: onSessionUpdated,
      send: (token) => _client.put(
        _uri(session.origin, '/api/pages/$pageId'),
        headers: {
          'authorization': 'Bearer $token',
          'content-type': 'application/json',
        },
        body: jsonEncode(body),
      ),
    );
    if (response.statusCode < 200 || response.statusCode >= 300) {
      throw LightFrameApiException(
        statusCode: response.statusCode,
        message: _extractErrorMessage(
          response,
          'Impossible d’enregistrer le brouillon.',
        ),
      );
    }
    final payload = _decodeJsonMap(response);
    return CmsPage.fromJson(payload['page'] as Map<String, dynamic>);
  }

  Future<CmsPage> publishPage({
    required InstanceSession session,
    required SessionUpdatedCallback onSessionUpdated,
    required String pageId,
  }) async {
    final response = await _authedRequest(
      session: session,
      onSessionUpdated: onSessionUpdated,
      send: (token) => _client.post(
        _uri(session.origin, '/api/pages/$pageId/publish'),
        headers: {
          'authorization': 'Bearer $token',
          'content-type': 'application/json',
        },
        body: '{}',
      ),
    );
    if (response.statusCode < 200 || response.statusCode >= 300) {
      throw LightFrameApiException(
        statusCode: response.statusCode,
        message: _extractErrorMessage(response, 'Publication refusée.'),
      );
    }
    final payload = _decodeJsonMap(response);
    return CmsPage.fromJson(payload['page'] as Map<String, dynamic>);
  }

  Future<String> createPreviewUrl({
    required InstanceSession session,
    required SessionUpdatedCallback onSessionUpdated,
    required String siteId,
    required String pagePath,
  }) async {
    final response = await _authedRequest(
      session: session,
      onSessionUpdated: onSessionUpdated,
      send: (token) => _client.post(
        _uri(session.origin, '/api/mobile/v1/preview-token'),
        headers: {
          'authorization': 'Bearer $token',
          'content-type': 'application/json',
        },
        body: jsonEncode({'siteId': siteId, 'pagePath': pagePath}),
      ),
    );
    if (response.statusCode < 200 || response.statusCode >= 300) {
      throw LightFrameApiException(
        statusCode: response.statusCode,
        message: _extractErrorMessage(
          response,
          'Impossible de générer le lien d’aperçu.',
        ),
      );
    }
    final payload = _decodeJsonMap(response);
    return payload['previewUrl'] as String;
  }

  Future<AiChatStatePayload> getPageAiChat({
    required InstanceSession session,
    required SessionUpdatedCallback onSessionUpdated,
    required String siteId,
    required String pageId,
  }) async {
    final response = await _authedRequest(
      session: session,
      onSessionUpdated: onSessionUpdated,
      send: (token) => _client.get(
        _uri(session.origin, '/api/sites/$siteId/pages/$pageId/ai-chat'),
        headers: {'authorization': 'Bearer $token'},
      ),
    );
    if (response.statusCode < 200 || response.statusCode >= 300) {
      throw LightFrameApiException(
        statusCode: response.statusCode,
        message: _extractErrorMessage(
          response,
          'Impossible de charger le chat IA.',
        ),
      );
    }
    return AiChatStatePayload.fromJson(_decodeJsonMap(response));
  }

  Future<AiChatTurnResult> sendPageAiChat({
    required InstanceSession session,
    required SessionUpdatedCallback onSessionUpdated,
    required String siteId,
    required CmsPage page,
    required String message,
  }) async {
    final response = await _authedRequest(
      session: session,
      onSessionUpdated: onSessionUpdated,
      send: (token) => _client.post(
        _uri(session.origin, '/api/sites/$siteId/pages/${page.id}/ai-chat'),
        headers: {
          'authorization': 'Bearer $token',
          'content-type': 'application/json',
        },
        body: jsonEncode({
          'message': message,
          'blocks': page.blocks.map((b) => b.toJson()).toList(),
          'pageTitle': page.title,
          'pageSlug': page.publicPath,
        }),
      ),
    );
    if (response.statusCode < 200 || response.statusCode >= 300) {
      throw LightFrameApiException(
        statusCode: response.statusCode,
        message: _extractErrorMessage(response, 'L’assistant IA a échoué.'),
      );
    }
    return AiChatTurnResult.fromJson(_decodeJsonMap(response));
  }

  Future<MediaLibraryPayload> listMedia({
    required InstanceSession session,
    required SessionUpdatedCallback onSessionUpdated,
    required String siteId,
  }) async {
    final response = await _authedRequest(
      session: session,
      onSessionUpdated: onSessionUpdated,
      send: (token) => _client.get(
        _uri(session.origin, '/api/sites/$siteId/media'),
        headers: {'authorization': 'Bearer $token'},
      ),
    );
    if (response.statusCode < 200 || response.statusCode >= 300) {
      throw LightFrameApiException(
        statusCode: response.statusCode,
        message: _extractErrorMessage(
          response,
          'Impossible de charger la médiathèque.',
        ),
      );
    }
    return MediaLibraryPayload.fromJson(_decodeJsonMap(response));
  }

  Future<MediaItem> uploadMediaFile({
    required InstanceSession session,
    required SessionUpdatedCallback onSessionUpdated,
    required String siteId,
    required String filePath,
  }) async {
    Future<http.Response> sendMultipart(String token) async {
      final request = http.MultipartRequest(
        'POST',
        _uri(session.origin, '/api/sites/$siteId/media'),
      );
      request.headers['authorization'] = 'Bearer $token';
      request.files.add(await http.MultipartFile.fromPath('file', filePath));
      final streamed = await _client.send(request);
      return http.Response.fromStream(streamed);
    }

    final response = await _authedRequest(
      session: session,
      onSessionUpdated: onSessionUpdated,
      send: sendMultipart,
    );
    if (response.statusCode < 200 || response.statusCode >= 300) {
      throw LightFrameApiException(
        statusCode: response.statusCode,
        message: _extractErrorMessage(
          response,
          'Envoi de la photo refusé.',
        ),
      );
    }
    return MediaItem.fromJson(_decodeJsonMap(response));
  }
}
