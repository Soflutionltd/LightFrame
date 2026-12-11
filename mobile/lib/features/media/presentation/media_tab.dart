import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:image_picker/image_picker.dart';
import 'package:material_ui/material_ui.dart';
import '../../../core/models/media_models.dart';
import '../../sessions/providers/session_controller.dart';

class MediaTab extends ConsumerStatefulWidget {
  const MediaTab({super.key});

  @override
  ConsumerState<MediaTab> createState() => _MediaTabState();
}

class _MediaTabState extends ConsumerState<MediaTab> {
  final ImagePicker _picker = ImagePicker();
  List<MediaItem> _items = const [];
  String? _loadedKey;
  bool _loading = false;
  bool _uploading = false;
  String? _error;

  Future<void> _fetchMedia({bool force = false}) async {
    final state = ref.read(sessionControllerProvider);
    final session = state.activeSession;
    final site = state.activeSite;
    if (session == null || site == null) return;
    final key = '${session.id}::${site.id}';
    if (!force && _loadedKey == key) return;

    setState(() {
      _loading = true;
      _error = null;
      _loadedKey = key;
    });
    try {
      final payload = await ref.read(lightFrameApiProvider).listMedia(
            session: session,
            onSessionUpdated:
                ref.read(sessionControllerProvider.notifier).persistSessionUpdate,
            siteId: site.id,
          );
      if (!mounted) return;
      setState(() {
        _items = payload.items;
        _loading = false;
      });
    } catch (err) {
      if (!mounted) return;
      setState(() {
        _error = err.toString();
        _loading = false;
      });
    }
  }

  Future<void> _pickAndUpload(ImageSource source) async {
    final state = ref.read(sessionControllerProvider);
    final session = state.activeSession;
    final site = state.activeSite;
    if (session == null || site == null || _uploading) return;

    final file = await _picker.pickImage(
      source: source,
      imageQuality: 88,
      maxWidth: 2400,
    );
    if (file == null || !mounted) return;

    setState(() => _uploading = true);
    try {
      final uploaded = await ref.read(lightFrameApiProvider).uploadMediaFile(
            session: session,
            onSessionUpdated:
                ref.read(sessionControllerProvider.notifier).persistSessionUpdate,
            siteId: site.id,
            filePath: file.path,
          );
      if (!mounted) return;
      setState(() {
        _items = [uploaded, ..._items];
        _uploading = false;
      });
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('Photo envoyée : ${uploaded.filename}')),
      );
    } catch (err) {
      if (!mounted) return;
      setState(() => _uploading = false);
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(err.toString())),
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    final state = ref.watch(sessionControllerProvider);
    final session = state.activeSession;
    final site = state.activeSite;

    if (session != null && site != null) {
      final key = '${session.id}::${site.id}';
      if (_loadedKey != key && !_loading) {
        Future.microtask(_fetchMedia);
      }
    }

    if (session == null || site == null) {
      return const Center(child: Text('Sélectionnez un site LightFrame.'));
    }

    return Column(
      children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(16, 12, 16, 10),
          child: Row(
            children: [
              Expanded(
                child: FilledButton.icon(
                  onPressed:
                      _uploading ? null : () => _pickAndUpload(ImageSource.camera),
                  icon: const Icon(Icons.photo_camera_outlined),
                  label: const Text('Caméra'),
                ),
              ),
              const SizedBox(width: 10),
              Expanded(
                child: OutlinedButton.icon(
                  onPressed: _uploading
                      ? null
                      : () => _pickAndUpload(ImageSource.gallery),
                  icon: const Icon(Icons.photo_library_outlined),
                  label: const Text('Photothèque'),
                ),
              ),
            ],
          ),
        ),
        if (_uploading) const LinearProgressIndicator(),
        Expanded(
          child: RefreshIndicator(
            onRefresh: () => _fetchMedia(force: true),
            child: _loading && _items.isEmpty
                ? const Center(child: CircularProgressIndicator())
                : _error != null && _items.isEmpty
                    ? Center(
                        child: Padding(
                          padding: const EdgeInsets.all(24),
                          child: Column(
                            mainAxisSize: MainAxisSize.min,
                            children: [
                              Text(_error!, textAlign: TextAlign.center),
                              const SizedBox(height: 12),
                              FilledButton(
                                onPressed: () => _fetchMedia(force: true),
                                child: const Text('Réessayer'),
                              ),
                            ],
                          ),
                        ),
                      )
                    : _items.isEmpty
                        ? ListView(
                            children: const [
                              SizedBox(height: 80),
                              Center(
                                child: Text(
                                  'Aucun média pour le moment.\nPrenez une photo pour l’envoyer sur votre site.',
                                  textAlign: TextAlign.center,
                                ),
                              ),
                            ],
                          )
                        : GridView.builder(
                            padding: const EdgeInsets.fromLTRB(16, 6, 16, 24),
                            gridDelegate:
                                const SliverGridDelegateWithFixedCrossAxisCount(
                              crossAxisCount: 3,
                              mainAxisSpacing: 8,
                              crossAxisSpacing: 8,
                            ),
                            itemCount: _items.length,
                            itemBuilder: (context, index) {
                              final item = _items[index];
                              final url = item.resolveThumbnailUrl(session.origin);
                              return ClipRRect(
                                borderRadius: BorderRadius.circular(12),
                                child: Container(
                                  color: Theme.of(context)
                                      .colorScheme
                                      .surfaceContainerHighest,
                                  child: item.isImage
                                      ? Image.network(
                                          url,
                                          fit: BoxFit.cover,
                                          errorBuilder: (_, _, _) => const Center(
                                            child: Icon(
                                              Icons.broken_image_outlined,
                                            ),
                                          ),
                                        )
                                      : Center(
                                          child: Padding(
                                            padding: const EdgeInsets.all(8),
                                            child: Column(
                                              mainAxisSize: MainAxisSize.min,
                                              children: [
                                                const Icon(
                                                  Icons.insert_drive_file_outlined,
                                                ),
                                                const SizedBox(height: 4),
                                                Text(
                                                  item.filename,
                                                  maxLines: 2,
                                                  overflow: TextOverflow.ellipsis,
                                                  textAlign: TextAlign.center,
                                                  style: const TextStyle(
                                                    fontSize: 11,
                                                  ),
                                                ),
                                              ],
                                            ),
                                          ),
                                        ),
                                ),
                              );
                            },
                          ),
          ),
        ),
      ],
    );
  }
}
