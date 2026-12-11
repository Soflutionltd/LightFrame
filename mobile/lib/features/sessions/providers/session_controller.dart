import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../core/models/bootstrap_models.dart';
import '../../../core/models/instance_session.dart';
import '../../../core/network/lightframe_api.dart';
import '../../../core/security/biometric_guard.dart';
import '../../../core/storage/session_vault.dart';

class AppSessionState {
  final bool initialized;
  final bool busy;
  final bool lockedByBiometrics;
  final bool biometricLockEnabled;
  final List<InstanceSession> sessions;
  final String? activeSessionId;
  final BootstrapPayload? bootstrap;
  final String? activeSiteId;
  final String? errorMessage;

  const AppSessionState({
    this.initialized = false,
    this.busy = false,
    this.lockedByBiometrics = false,
    this.biometricLockEnabled = false,
    this.sessions = const [],
    this.activeSessionId,
    this.bootstrap,
    this.activeSiteId,
    this.errorMessage,
  });

  InstanceSession? get activeSession {
    if (sessions.isEmpty) return null;
    if (activeSessionId != null) {
      for (final session in sessions) {
        if (session.id == activeSessionId) return session;
      }
    }
    return sessions.first;
  }

  SiteSummary? get activeSite {
    final sites = bootstrap?.sites ?? const [];
    if (sites.isEmpty) return null;
    if (activeSiteId != null) {
      for (final site in sites) {
        if (site.id == activeSiteId) return site;
      }
    }
    return sites.first;
  }

  AppSessionState copyWith({
    bool? initialized,
    bool? busy,
    bool? lockedByBiometrics,
    bool? biometricLockEnabled,
    List<InstanceSession>? sessions,
    String? activeSessionId,
    BootstrapPayload? bootstrap,
    String? activeSiteId,
    String? errorMessage,
    bool clearBootstrap = false,
    bool clearError = false,
  }) {
    return AppSessionState(
      initialized: initialized ?? this.initialized,
      busy: busy ?? this.busy,
      lockedByBiometrics: lockedByBiometrics ?? this.lockedByBiometrics,
      biometricLockEnabled: biometricLockEnabled ?? this.biometricLockEnabled,
      sessions: sessions ?? this.sessions,
      activeSessionId: activeSessionId ?? this.activeSessionId,
      bootstrap: clearBootstrap ? null : (bootstrap ?? this.bootstrap),
      activeSiteId: clearBootstrap ? null : (activeSiteId ?? this.activeSiteId),
      errorMessage: clearError ? null : (errorMessage ?? this.errorMessage),
    );
  }
}

final sessionVaultProvider = Provider<SessionVault>((ref) => SessionVault());
final lightFrameApiProvider = Provider<LightFrameApi>((ref) => LightFrameApi());
final biometricGuardProvider =
    Provider<BiometricGuard>((ref) => BiometricGuard());

final sessionControllerProvider =
    NotifierProvider<SessionController, AppSessionState>(SessionController.new);

class SessionController extends Notifier<AppSessionState> {
  @override
  AppSessionState build() {
    Future.microtask(_initialize);
    return const AppSessionState();
  }

  SessionVault get _vault => ref.read(sessionVaultProvider);
  LightFrameApi get _api => ref.read(lightFrameApiProvider);
  BiometricGuard get _biometrics => ref.read(biometricGuardProvider);

  Future<void> _initialize() async {
    final stored = await _vault.read();
    final hasSessions = stored.sessions.isNotEmpty;
    final activeId = stored.activeSessionId ??
        (hasSessions ? stored.sessions.first.id : null);

    state = state.copyWith(
      initialized: true,
      sessions: stored.sessions,
      activeSessionId: activeId,
      biometricLockEnabled: stored.biometricLockEnabled,
      lockedByBiometrics: hasSessions && stored.biometricLockEnabled,
      clearError: true,
    );

    if (hasSessions && !stored.biometricLockEnabled) {
      await refreshBootstrap();
    }
  }

  Future<bool> unlockWithBiometrics() async {
    final ok = await _biometrics.authenticate(
      reason: 'Déverrouiller LightFrame Mobile',
    );
    if (!ok) return false;
    state = state.copyWith(lockedByBiometrics: false, clearError: true);
    await refreshBootstrap();
    return true;
  }

  Future<bool> toggleBiometricLock(bool enabled) async {
    if (enabled) {
      final available = await _biometrics.isAvailable();
      if (!available) return false;
      final confirmed = await _biometrics.authenticate(
        reason: 'Activer la protection biométrique',
      );
      if (!confirmed) return false;
    }
    await _vault.setBiometricLockEnabled(enabled);
    state = state.copyWith(biometricLockEnabled: enabled);
    return true;
  }

  Future<void> persistSessionUpdate(InstanceSession updated) async {
    final nextList = state.sessions
        .map((entry) => entry.id == updated.id ? updated : entry)
        .toList(growable: false);
    state = state.copyWith(sessions: nextList);
    await _vault.saveSessions(
      nextList,
      activeSessionId: state.activeSessionId,
    );
  }

  Future<void> pairInstance({
    required String origin,
    required String code,
    String? deviceName,
  }) async {
    state = state.copyWith(busy: true, clearError: true);
    try {
      final created = await _api.pairWithCode(
        origin: origin,
        code: code,
        deviceName: deviceName,
      );
      final filtered = state.sessions
          .where((entry) => entry.origin != created.origin)
          .toList();
      final nextSessions = [created, ...filtered];
      await _vault.saveSessions(nextSessions, activeSessionId: created.id);
      state = state.copyWith(
        busy: false,
        sessions: nextSessions,
        activeSessionId: created.id,
        lockedByBiometrics: false,
        clearBootstrap: true,
        clearError: true,
      );
      await refreshBootstrap();
    } catch (err) {
      state = state.copyWith(
        busy: false,
        errorMessage: err.toString(),
      );
      rethrow;
    }
  }

  Future<void> refreshBootstrap() async {
    final session = state.activeSession;
    if (session == null) return;
    state = state.copyWith(busy: true, clearError: true);
    try {
      final payload = await _api.fetchBootstrap(
        session: session,
        onSessionUpdated: persistSessionUpdate,
      );
      final resolvedSiteId = _resolveActiveSiteId(
        payload.sites,
        session.activeSiteId ?? state.activeSiteId,
      );
      final enriched = state.activeSession!.copyWith(
        userEmail: payload.user.email,
        userName: payload.user.displayName,
        activeSiteId: resolvedSiteId,
      );
      await persistSessionUpdate(enriched);
      state = state.copyWith(
        busy: false,
        bootstrap: payload,
        activeSiteId: resolvedSiteId,
        clearError: true,
      );
    } on LightFrameApiException catch (err) {
      state = state.copyWith(
        busy: false,
        errorMessage: err.message,
      );
    } catch (err) {
      state = state.copyWith(
        busy: false,
        errorMessage: 'Connexion au site impossible : $err',
      );
    }
  }

  String? _resolveActiveSiteId(List<SiteSummary> sites, String? preferred) {
    if (sites.isEmpty) return null;
    if (preferred != null && sites.any((s) => s.id == preferred)) {
      return preferred;
    }
    return sites.first.id;
  }

  Future<void> switchInstance(String sessionId) async {
    if (sessionId == state.activeSessionId) return;
    await _vault.saveSessions(state.sessions, activeSessionId: sessionId);
    state = state.copyWith(
      activeSessionId: sessionId,
      clearBootstrap: true,
      clearError: true,
    );
    await refreshBootstrap();
  }

  Future<void> selectSite(String siteId) async {
    final session = state.activeSession;
    if (session == null) return;
    state = state.copyWith(activeSiteId: siteId);
    await persistSessionUpdate(session.copyWith(activeSiteId: siteId));
  }

  Future<void> removeInstance(String sessionId) async {
    final target =
        state.sessions.where((entry) => entry.id == sessionId).firstOrNull;
    if (target != null) {
      await _api.logout(target);
    }
    final remaining =
        state.sessions.where((entry) => entry.id != sessionId).toList();
    final nextActive = remaining.isEmpty
        ? null
        : (state.activeSessionId == sessionId
            ? remaining.first.id
            : state.activeSessionId);
    await _vault.saveSessions(remaining, activeSessionId: nextActive);
    state = state.copyWith(
      sessions: remaining,
      activeSessionId: nextActive,
      clearBootstrap: remaining.isEmpty || state.activeSessionId == sessionId,
      clearError: true,
    );
    if (remaining.isNotEmpty) {
      await refreshBootstrap();
    }
  }
}
