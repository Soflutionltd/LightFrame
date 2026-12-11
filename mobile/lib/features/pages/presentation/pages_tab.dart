import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';
import '../../../core/models/page_models.dart';
import '../../sessions/providers/session_controller.dart';
import 'page_detail_screen.dart';

class PagesTab extends ConsumerStatefulWidget {
  const PagesTab({super.key});

  @override
  ConsumerState<PagesTab> createState() => _PagesTabState();
}

class _PagesTabState extends ConsumerState<PagesTab> {
  final _searchController = TextEditingController();
  List<CmsPage> _pages = const [];
  String? _loadedKey;
  bool _loading = false;
  String? _error;

  @override
  void dispose() {
    _searchController.dispose();
    super.dispose();
  }

  Future<void> _fetchPages({bool force = false}) async {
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
      final list = await ref.read(lightFrameApiProvider).listPages(
            session: session,
            onSessionUpdated:
                ref.read(sessionControllerProvider.notifier).persistSessionUpdate,
            siteId: site.id,
          );
      if (!mounted) return;
      setState(() {
        _pages = list;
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

  @override
  Widget build(BuildContext context) {
    final state = ref.watch(sessionControllerProvider);
    final site = state.activeSite;
    final session = state.activeSession;

    if (session != null && site != null) {
      final key = '${session.id}::${site.id}';
      if (_loadedKey != key && !_loading) {
        Future.microtask(_fetchPages);
      }
    }

    if (site == null) {
      return const Center(child: Text('Sélectionnez un site LightFrame.'));
    }

    final query = _searchController.text.trim().toLowerCase();
    final filtered = query.isEmpty
        ? _pages
        : _pages
            .where(
              (page) =>
                  page.title.toLowerCase().contains(query) ||
                  page.publicPath.toLowerCase().contains(query),
            )
            .toList(growable: false);

    return RefreshIndicator(
      onRefresh: () => _fetchPages(force: true),
      child: Column(
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 12, 16, 8),
            child: TextField(
              controller: _searchController,
              onChanged: (_) => setState(() {}),
              decoration: const InputDecoration(
                hintText: 'Rechercher une page…',
                prefixIcon: Icon(Icons.search_rounded),
                isDense: true,
              ),
            ),
          ),
          Expanded(
            child: _loading && _pages.isEmpty
                ? const Center(child: CircularProgressIndicator())
                : _error != null && _pages.isEmpty
                    ? Center(
                        child: Padding(
                          padding: const EdgeInsets.all(24),
                          child: Column(
                            mainAxisSize: MainAxisSize.min,
                            children: [
                              Text(_error!, textAlign: TextAlign.center),
                              const SizedBox(height: 12),
                              FilledButton(
                                onPressed: () => _fetchPages(force: true),
                                child: const Text('Réessayer'),
                              ),
                            ],
                          ),
                        ),
                      )
                    : ListView.separated(
                        padding: const EdgeInsets.fromLTRB(16, 6, 16, 24),
                        itemCount: filtered.length,
                        separatorBuilder: (_, _) => const SizedBox(height: 10),
                        itemBuilder: (context, index) {
                          final page = filtered[index];
                          return Card(
                            clipBehavior: Clip.antiAlias,
                            child: ListTile(
                              leading: Icon(
                                page.isHomepage
                                    ? Icons.home_rounded
                                    : Icons.article_outlined,
                              ),
                              title: Text(
                                page.title,
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                                style: const TextStyle(
                                  fontWeight: FontWeight.w600,
                                ),
                              ),
                              subtitle: Text(
                                page.publicPath,
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                              ),
                              trailing: Row(
                                mainAxisSize: MainAxisSize.min,
                                children: [
                                  if (page.hasUnpublishedChanges)
                                    const Icon(
                                      Icons.circle,
                                      size: 10,
                                      color: Color(0xFFD97706),
                                    ),
                                  const SizedBox(width: 6),
                                  const Icon(Icons.chevron_right_rounded),
                                ],
                              ),
                              onTap: () async {
                                await Navigator.of(context).push(
                                  MaterialPageRoute(
                                    builder: (_) => PageDetailScreen(
                                      siteId: site.id,
                                      initialPage: page,
                                    ),
                                  ),
                                );
                                await _fetchPages(force: true);
                              },
                            ),
                          );
                        },
                      ),
          ),
        ],
      ),
    );
  }
}
