import 'dart:convert';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import '../models/instance_session.dart';

class StoredVaultState {
  final List<InstanceSession> sessions;
  final String? activeSessionId;
  final bool biometricLockEnabled;

  const StoredVaultState({
    required this.sessions,
    this.activeSessionId,
    required this.biometricLockEnabled,
  });
}

/// Encrypted Keychain (iOS) / Keystore (Android) storage for multi-instance tokens.
class SessionVault {
  static const _sessionsKey = 'lf_mobile_sessions_v1';
  static const _activeSessionKey = 'lf_mobile_active_session_v1';
  static const _biometricKey = 'lf_mobile_biometric_lock_v1';

  final FlutterSecureStorage _storage;

  SessionVault({FlutterSecureStorage? storage})
      : _storage = storage ??
            const FlutterSecureStorage(
              iOptions: IOSOptions(
                accessibility: KeychainAccessibility.first_unlock,
              ),
            );

  Future<StoredVaultState> read() async {
    final rawSessions = await _storage.read(key: _sessionsKey);
    final activeId = await _storage.read(key: _activeSessionKey);
    final bioRaw = await _storage.read(key: _biometricKey);

    final sessions = <InstanceSession>[];
    if (rawSessions != null && rawSessions.isNotEmpty) {
      try {
        final decoded = jsonDecode(rawSessions);
        if (decoded is List<dynamic>) {
          for (final entry in decoded) {
            if (entry is Map<String, dynamic>) {
              sessions.add(InstanceSession.fromJson(entry));
            }
          }
        }
      } catch (_) {
        // Ignore corrupted vault entries rather than crashing startup.
      }
    }

    return StoredVaultState(
      sessions: sessions,
      activeSessionId: activeId,
      biometricLockEnabled: bioRaw == 'true',
    );
  }

  Future<void> saveSessions(
    List<InstanceSession> sessions, {
    required String? activeSessionId,
  }) async {
    final encoded = jsonEncode(sessions.map((s) => s.toJson()).toList());
    await _storage.write(key: _sessionsKey, value: encoded);
    if (activeSessionId == null) {
      await _storage.delete(key: _activeSessionKey);
    } else {
      await _storage.write(key: _activeSessionKey, value: activeSessionId);
    }
  }

  Future<void> setBiometricLockEnabled(bool enabled) async {
    await _storage.write(
      key: _biometricKey,
      value: enabled ? 'true' : 'false',
    );
  }
}
