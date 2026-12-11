import 'dart:convert';

class CmsBlock {
  final String id;
  final String component;
  final Map<String, dynamic> props;
  final Map<String, dynamic> styles;
  final Map<String, dynamic> raw;

  const CmsBlock({
    required this.id,
    required this.component,
    required this.props,
    required this.styles,
    required this.raw,
  });

  CmsBlock copyWithProps(Map<String, dynamic> nextProps) {
    final nextRaw = Map<String, dynamic>.from(raw);
    nextRaw['props'] = nextProps;
    return CmsBlock(
      id: id,
      component: component,
      props: nextProps,
      styles: styles,
      raw: nextRaw,
    );
  }

  Map<String, dynamic> toJson() {
    final map = Map<String, dynamic>.from(raw);
    map['id'] = id;
    map['component'] = component;
    map['props'] = props;
    map['styles'] = styles;
    return map;
  }

  factory CmsBlock.fromJson(Map<String, dynamic> json) {
    return CmsBlock(
      id: (json['id'] as String?) ?? '',
      component: (json['component'] as String?) ?? 'Section',
      props: Map<String, dynamic>.from(
        (json['props'] as Map<String, dynamic>?) ?? const {},
      ),
      styles: Map<String, dynamic>.from(
        (json['styles'] as Map<String, dynamic>?) ?? const {},
      ),
      raw: Map<String, dynamic>.from(json),
    );
  }
}

class CmsPage {
  final String id;
  final String siteId;
  final String title;
  final String slug;
  final bool isHomepage;
  final String status;
  final int revision;
  final bool hasUnpublishedChanges;
  final Map<String, dynamic> seo;
  final List<CmsBlock> blocks;
  final String? updatedAt;

  const CmsPage({
    required this.id,
    required this.siteId,
    required this.title,
    required this.slug,
    required this.isHomepage,
    required this.status,
    required this.revision,
    required this.hasUnpublishedChanges,
    required this.seo,
    required this.blocks,
    this.updatedAt,
  });

  String get publicPath {
    if (isHomepage || slug.trim().isEmpty) return '/';
    return slug.startsWith('/') ? slug : '/$slug';
  }

  String get seoTitle => (seo['title'] as String?) ?? '';
  String get seoDescription => (seo['description'] as String?) ?? '';

  CmsPage copyWith({
    String? title,
    String? slug,
    String? status,
    int? revision,
    bool? hasUnpublishedChanges,
    Map<String, dynamic>? seo,
    List<CmsBlock>? blocks,
    String? updatedAt,
  }) {
    return CmsPage(
      id: id,
      siteId: siteId,
      title: title ?? this.title,
      slug: slug ?? this.slug,
      isHomepage: isHomepage,
      status: status ?? this.status,
      revision: revision ?? this.revision,
      hasUnpublishedChanges:
          hasUnpublishedChanges ?? this.hasUnpublishedChanges,
      seo: seo ?? this.seo,
      blocks: blocks ?? this.blocks,
      updatedAt: updatedAt ?? this.updatedAt,
    );
  }

  factory CmsPage.fromJson(Map<String, dynamic> json) {
    final content = (json['content'] as Map<String, dynamic>?) ?? const {};
    final publishedContent = json['published_content'];
    final status = (json['status'] as String?) ?? 'draft';
    final computedPending = json['has_unpublished_changes'] == true ||
        (status == 'published' &&
            publishedContent is Map<String, dynamic> &&
            jsonEncode(content) != jsonEncode(publishedContent));
    final rawBlocks = (content['blocks'] as List<dynamic>?) ?? const [];
    return CmsPage(
      id: json['id'] as String,
      siteId: (json['site_id'] as String?) ?? '',
      title: (json['title'] as String?) ?? 'Sans titre',
      slug: (json['slug'] as String?) ?? '',
      isHomepage: json['is_homepage'] == true || json['is_homepage'] == 1,
      status: status,
      revision: (json['revision'] as num?)?.toInt() ?? 0,
      hasUnpublishedChanges: computedPending,
      seo: json['seo'] is Map
          ? Map<String, dynamic>.from(json['seo'] as Map)
          : const {},
      blocks: rawBlocks
          .whereType<Map<String, dynamic>>()
          .map(CmsBlock.fromJson)
          .toList(growable: false),
      updatedAt: json['updated_at'] as String?,
    );
  }
}

class AiChatMessage {
  final String id;
  final String role;
  final String content;
  final int editsCount;
  final String? model;
  final String? createdAt;

  const AiChatMessage({
    required this.id,
    required this.role,
    required this.content,
    required this.editsCount,
    this.model,
    this.createdAt,
  });

  factory AiChatMessage.fromJson(Map<String, dynamic> json) {
    return AiChatMessage(
      id: (json['id'] as String?) ?? '',
      role: (json['role'] as String?) ?? 'assistant',
      content: (json['content'] as String?) ?? '',
      editsCount: (json['editsCount'] as num?)?.toInt() ??
          (json['edits_count'] as num?)?.toInt() ??
          0,
      model: json['model'] as String?,
      createdAt: (json['createdAt'] as String?) ?? (json['created_at'] as String?),
    );
  }
}

class AiChatStatePayload {
  final List<AiChatMessage> messages;
  final bool configured;
  final String modelLabel;

  const AiChatStatePayload({
    required this.messages,
    required this.configured,
    required this.modelLabel,
  });

  factory AiChatStatePayload.fromJson(Map<String, dynamic> json) {
    final config = (json['config'] as Map<String, dynamic>?) ?? const {};
    final rawMessages = (json['messages'] as List<dynamic>?) ?? const [];
    return AiChatStatePayload(
      messages: rawMessages
          .whereType<Map<String, dynamic>>()
          .map(AiChatMessage.fromJson)
          .toList(growable: false),
      configured: config['configured'] == true,
      modelLabel: (config['modelLabel'] as String?) ?? '',
    );
  }
}

class AiChatTurnResult {
  final AiChatMessage? userMessage;
  final AiChatMessage? assistantMessage;
  final List<CmsBlock> blocks;
  final int editsCount;
  final String modelLabel;

  const AiChatTurnResult({
    this.userMessage,
    this.assistantMessage,
    required this.blocks,
    required this.editsCount,
    required this.modelLabel,
  });

  factory AiChatTurnResult.fromJson(Map<String, dynamic> json) {
    final rawBlocks = (json['blocks'] as List<dynamic>?) ?? const [];
    return AiChatTurnResult(
      userMessage: json['userMessage'] is Map<String, dynamic>
          ? AiChatMessage.fromJson(json['userMessage'] as Map<String, dynamic>)
          : null,
      assistantMessage: json['assistantMessage'] is Map<String, dynamic>
          ? AiChatMessage.fromJson(
              json['assistantMessage'] as Map<String, dynamic>,
            )
          : null,
      blocks: rawBlocks
          .whereType<Map<String, dynamic>>()
          .map(CmsBlock.fromJson)
          .toList(growable: false),
      editsCount: (json['editsCount'] as num?)?.toInt() ?? 0,
      modelLabel: (json['modelLabel'] as String?) ?? '',
    );
  }
}
