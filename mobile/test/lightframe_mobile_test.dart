import 'dart:convert';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:lightframe_mobile/core/models/instance_session.dart';
import 'package:lightframe_mobile/core/models/media_models.dart';
import 'package:lightframe_mobile/core/models/page_models.dart';
import 'package:lightframe_mobile/core/network/lightframe_api.dart';

void main() {
  group('PairingLink & normalizeOrigin', () {
    test('parses valid lightframe://pair QR URIs', () {
      final parsed = PairingLink.tryParse(
        'lightframe://pair?origin=https%3A%2F%2Fdemo.example&code=ABCD-EFGH-JKLM-NPQR-STUV-WXYZ',
      );
      expect(parsed, isNotNull);
      expect(parsed!.origin, 'https://demo.example');
      expect(parsed.code, 'ABCD-EFGH-JKLM-NPQR-STUV-WXYZ');
    });

    test('rejects invalid schemes or missing code', () {
      expect(PairingLink.tryParse('https://demo.example'), isNull);
      expect(PairingLink.tryParse('lightframe://pair?origin=https://demo.example'), isNull);
      expect(normalizeOrigin('demo.example/'), 'https://demo.example');
      expect(normalizeOrigin('ftp://demo.example'), isNull);
    });
  });

  group('LightFrameApi automatic token refresh', () {
    test('rotates tokens automatically on 401 and retries bootstrap', () async {
      var bootstrapCalls = 0;
      var refreshCalls = 0;

      final client = MockClient((request) async {
        if (request.url.path == '/api/mobile/v1/bootstrap') {
          bootstrapCalls++;
          if (request.headers['authorization'] == 'Bearer lfm_old') {
            return http.Response('{"message":"Expired"}', 401);
          }
          expect(request.headers['authorization'], 'Bearer lfm_new');
          return http.Response(
            jsonEncode({
              'apiVersion': 1,
              'instance': {
                'version': '1.9.0',
                'mode': 'site',
                'origin': 'https://demo.example',
              },
              'user': {
                'id': 'u1',
                'email': 'alice@example.com',
                'name': 'Alice',
                'twoFactorEnabled': true,
              },
              'sites': [
                {
                  'id': 's1',
                  'name': 'Mon Site',
                  'slug': 'mon-site',
                  'isPublished': true,
                  'staging': false,
                  'role': 'owner',
                  'extensions': [
                    {'id': 'gallery', 'name': 'Galerie'},
                  ],
                  'collections': [],
                  'capabilities': {
                    'canEdit': true,
                    'canPublish': true,
                    'canManageSettings': true,
                    'canUseAi': true,
                    'aiConfigured': true,
                  },
                },
              ],
            }),
            200,
            headers: {'content-type': 'application/json'},
          );
        }

        if (request.url.path == '/api/mobile/v1/auth/refresh') {
          refreshCalls++;
          final body = jsonDecode(request.body) as Map<String, dynamic>;
          expect(body['refreshToken'], 'lfmr_old');
          return http.Response(
            jsonEncode({
              'accessToken': 'lfm_new',
              'accessExpiresAt':
                  DateTime.now().toUtc().add(const Duration(hours: 1)).toIso8601String(),
              'refreshToken': 'lfmr_new',
              'refreshExpiresAt':
                  DateTime.now().toUtc().add(const Duration(days: 90)).toIso8601String(),
            }),
            200,
            headers: {'content-type': 'application/json'},
          );
        }

        return http.Response('Not found', 404);
      });

      final api = LightFrameApi(client: client);
      final initial = InstanceSession(
        id: 'https://demo.example#d1',
        origin: 'https://demo.example',
        deviceId: 'd1',
        deviceName: 'iPhone',
        accessToken: 'lfm_old',
        accessExpiresAt: DateTime.now().toUtc().add(const Duration(minutes: 30)),
        refreshToken: 'lfmr_old',
        refreshExpiresAt: DateTime.now().toUtc().add(const Duration(days: 80)),
      );

      InstanceSession? persisted;
      final bootstrap = await api.fetchBootstrap(
        session: initial,
        onSessionUpdated: (updated) async {
          persisted = updated;
        },
      );

      expect(bootstrapCalls, 2);
      expect(refreshCalls, 1);
      expect(persisted?.accessToken, 'lfm_new');
      expect(persisted?.refreshToken, 'lfmr_new');
      expect(bootstrap.sites.single.name, 'Mon Site');
      expect(bootstrap.sites.single.extensions.single.id, 'gallery');
    });
  });

  group('MediaItem & CmsPage parsing', () {
    test('MediaItem reads server type field and prefers variant thumbnail', () {
      final item = MediaItem.fromJson({
        'id': 'm1',
        'site_id': 's1',
        'filename': 'abc.webp',
        'original_name': 'facade.webp',
        'url': '/media/s1/abc.webp',
        'type': 'image/webp',
        'size': 42000,
        'variants': [
          {'width': 320, 'url': '/media/s1/abc-320.webp'},
          {'width': 960, 'url': '/media/s1/abc-960.webp'},
        ],
      });
      expect(item.isImage, isTrue);
      expect(item.mimeType, 'image/webp');
      expect(item.filename, 'facade.webp');
      expect(
        item.resolveThumbnailUrl('https://demo.example'),
        'https://demo.example/media/s1/abc-320.webp',
      );
      expect(
        item.resolveUrl('https://demo.example'),
        'https://demo.example/media/s1/abc.webp',
      );
    });

    test('CmsPage detects unpublished changes when draft differs from published_content', () {
      final modified = CmsPage.fromJson({
        'id': 'p1',
        'site_id': 's1',
        'title': 'Accueil',
        'slug': 'accueil',
        'is_homepage': true,
        'status': 'published',
        'revision': 3,
        'content': {
          'blocks': [
            {'id': 'b1', 'component': 'Hero', 'props': {'title': 'Nouveau'}},
          ],
        },
        'published_content': {
          'blocks': [
            {'id': 'b1', 'component': 'Hero', 'props': {'title': 'Ancien'}},
          ],
        },
        'seo': {'title': 'Accueil'},
      });
      expect(modified.hasUnpublishedChanges, isTrue);

      final synced = CmsPage.fromJson({
        'id': 'p2',
        'site_id': 's1',
        'title': 'Contact',
        'slug': 'contact',
        'is_homepage': false,
        'status': 'published',
        'revision': 1,
        'content': {'blocks': []},
        'published_content': {'blocks': []},
        'seo': {},
      });
      expect(synced.hasUnpublishedChanges, isFalse);
    });
  });
}
