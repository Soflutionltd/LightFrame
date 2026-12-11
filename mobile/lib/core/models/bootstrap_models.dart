class SiteExtensionInfo {
  final String id;
  final String name;

  const SiteExtensionInfo({required this.id, required this.name});

  factory SiteExtensionInfo.fromJson(Map<String, dynamic> json) {
    return SiteExtensionInfo(
      id: (json['id'] as String?) ?? '',
      name: (json['name'] as String?) ?? '',
    );
  }
}

class SiteCollectionInfo {
  final String id;
  final String name;
  final String slug;

  const SiteCollectionInfo({
    required this.id,
    required this.name,
    required this.slug,
  });

  factory SiteCollectionInfo.fromJson(Map<String, dynamic> json) {
    return SiteCollectionInfo(
      id: (json['id'] as String?) ?? '',
      name: (json['name'] as String?) ?? '',
      slug: (json['slug'] as String?) ?? '',
    );
  }
}

class SiteCapabilities {
  final bool canEdit;
  final bool canPublish;
  final bool canManageSettings;
  final bool canUseAi;
  final bool aiConfigured;

  const SiteCapabilities({
    required this.canEdit,
    required this.canPublish,
    required this.canManageSettings,
    required this.canUseAi,
    required this.aiConfigured,
  });

  factory SiteCapabilities.fromJson(Map<String, dynamic> json) {
    return SiteCapabilities(
      canEdit: json['canEdit'] == true,
      canPublish: json['canPublish'] == true,
      canManageSettings: json['canManageSettings'] == true,
      canUseAi: json['canUseAi'] == true,
      aiConfigured: json['aiConfigured'] == true,
    );
  }
}

class SiteSummary {
  final String id;
  final String name;
  final String slug;
  final String? customDomain;
  final String? faviconUrl;
  final bool isPublished;
  final bool staging;
  final String role;
  final List<SiteExtensionInfo> extensions;
  final List<SiteCollectionInfo> collections;
  final SiteCapabilities capabilities;

  const SiteSummary({
    required this.id,
    required this.name,
    required this.slug,
    this.customDomain,
    this.faviconUrl,
    required this.isPublished,
    required this.staging,
    required this.role,
    required this.extensions,
    required this.collections,
    required this.capabilities,
  });

  String get displayAddress =>
      (customDomain != null && customDomain!.trim().isNotEmpty)
          ? customDomain!.trim()
          : slug;

  factory SiteSummary.fromJson(Map<String, dynamic> json) {
    final rawExtensions = (json['extensions'] as List<dynamic>?) ?? const [];
    final rawCollections = (json['collections'] as List<dynamic>?) ?? const [];
    return SiteSummary(
      id: json['id'] as String,
      name: (json['name'] as String?) ?? 'Site',
      slug: (json['slug'] as String?) ?? '',
      customDomain: json['customDomain'] as String?,
      faviconUrl: json['faviconUrl'] as String?,
      isPublished: json['isPublished'] == true,
      staging: json['staging'] == true,
      role: (json['role'] as String?) ?? 'author',
      extensions: rawExtensions
          .whereType<Map<String, dynamic>>()
          .map(SiteExtensionInfo.fromJson)
          .toList(growable: false),
      collections: rawCollections
          .whereType<Map<String, dynamic>>()
          .map(SiteCollectionInfo.fromJson)
          .toList(growable: false),
      capabilities: SiteCapabilities.fromJson(
        (json['capabilities'] as Map<String, dynamic>?) ?? const {},
      ),
    );
  }
}

class BootstrapUser {
  final String id;
  final String email;
  final String? name;
  final String? username;
  final String? locale;
  final bool twoFactorEnabled;

  const BootstrapUser({
    required this.id,
    required this.email,
    this.name,
    this.username,
    this.locale,
    required this.twoFactorEnabled,
  });

  String get displayName {
    if (name != null && name!.trim().isNotEmpty) return name!.trim();
    if (username != null && username!.trim().isNotEmpty) return username!.trim();
    return email;
  }

  factory BootstrapUser.fromJson(Map<String, dynamic> json) {
    return BootstrapUser(
      id: json['id'] as String,
      email: (json['email'] as String?) ?? '',
      name: json['name'] as String?,
      username: json['username'] as String?,
      locale: json['locale'] as String?,
      twoFactorEnabled: json['twoFactorEnabled'] == true,
    );
  }
}

class BootstrapPayload {
  final int apiVersion;
  final String instanceVersion;
  final String instanceMode;
  final String origin;
  final BootstrapUser user;
  final List<SiteSummary> sites;

  const BootstrapPayload({
    required this.apiVersion,
    required this.instanceVersion,
    required this.instanceMode,
    required this.origin,
    required this.user,
    required this.sites,
  });

  factory BootstrapPayload.fromJson(Map<String, dynamic> json) {
    final instance = (json['instance'] as Map<String, dynamic>?) ?? const {};
    final rawSites = (json['sites'] as List<dynamic>?) ?? const [];
    return BootstrapPayload(
      apiVersion: (json['apiVersion'] as num?)?.toInt() ?? 1,
      instanceVersion: (instance['version'] as String?) ?? '',
      instanceMode: (instance['mode'] as String?) ?? 'site',
      origin: (instance['origin'] as String?) ?? '',
      user: BootstrapUser.fromJson(
        (json['user'] as Map<String, dynamic>?) ?? const {},
      ),
      sites: rawSites
          .whereType<Map<String, dynamic>>()
          .map(SiteSummary.fromJson)
          .toList(growable: false),
    );
  }
}
