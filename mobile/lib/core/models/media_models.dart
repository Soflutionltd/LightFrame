class MediaItem {
  final String id;
  final String url;
  final String? thumbnailUrl;
  final String filename;
  final String mimeType;
  final int sizeBytes;
  final String? altText;
  final String? createdAt;

  const MediaItem({
    required this.id,
    required this.url,
    this.thumbnailUrl,
    required this.filename,
    required this.mimeType,
    required this.sizeBytes,
    this.altText,
    this.createdAt,
  });

  bool get isImage => mimeType.toLowerCase().startsWith('image/');

  String _resolveRelative(String instanceOrigin, String rawUrl) {
    if (rawUrl.startsWith('http://') || rawUrl.startsWith('https://')) {
      return rawUrl;
    }
    final cleanOrigin = instanceOrigin.replaceAll(RegExp(r'/+$'), '');
    final cleanPath = rawUrl.startsWith('/') ? rawUrl : '/$rawUrl';
    return '$cleanOrigin$cleanPath';
  }

  String resolveUrl(String instanceOrigin) =>
      _resolveRelative(instanceOrigin, url);

  String resolveThumbnailUrl(String instanceOrigin) =>
      _resolveRelative(instanceOrigin, thumbnailUrl ?? url);

  factory MediaItem.fromJson(Map<String, dynamic> json) {
    String? thumbUrl;
    final rawVariants = json['variants'];
    if (rawVariants is List) {
      for (final entry in rawVariants) {
        if (entry is Map<String, dynamic>) {
          final variantUrl = entry['url'];
          final width = (entry['width'] as num?)?.toInt() ?? 0;
          if (variantUrl is String && variantUrl.isNotEmpty) {
            thumbUrl = variantUrl;
            if (width >= 320) break;
          }
        }
      }
    }
    return MediaItem(
      id: (json['id'] as String?) ?? '',
      url: (json['url'] as String?) ?? '',
      thumbnailUrl: thumbUrl,
      filename: (json['original_name'] as String?) ??
          (json['filename'] as String?) ??
          (json['original_filename'] as String?) ??
          'media',
      mimeType: (json['type'] as String?) ??
          (json['mime_type'] as String?) ??
          (json['mimeType'] as String?) ??
          'application/octet-stream',
      sizeBytes: (json['size'] as num?)?.toInt() ??
          (json['size_bytes'] as num?)?.toInt() ??
          0,
      altText: (json['alt_text'] as String?) ?? (json['alt'] as String?),
      createdAt: json['created_at'] as String?,
    );
  }
}

class MediaLibraryPayload {
  final List<MediaItem> items;

  const MediaLibraryPayload({required this.items});

  factory MediaLibraryPayload.fromJson(Map<String, dynamic> json) {
    final rawItems = (json['items'] as List<dynamic>?) ?? const [];
    return MediaLibraryPayload(
      items: rawItems
          .whereType<Map<String, dynamic>>()
          .map(MediaItem.fromJson)
          .toList(growable: false),
    );
  }
}
