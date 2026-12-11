import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';
import '../../../core/models/page_models.dart';
import '../../sessions/providers/session_controller.dart';
import 'page_ai_chat_screen.dart';
import 'preview_webview_screen.dart';

class PageDetailScreen extends ConsumerStatefulWidget {
  final String siteId;
  final CmsPage initialPage;

  const PageDetailScreen({
    super.key,
    required this.siteId,
    required this.initialPage,
  });

  @override
  ConsumerState<PageDetailScreen> createState() => _PageDetailScreenState();
}

class _PageDetailScreenState extends ConsumerState<PageDetailScreen> {
  late CmsPage _page;
  late final TextEditingController _titleController;
  late final TextEditingController _seoTitleController;
  late final TextEditingController _seoDescController;
  final Map<String, TextEditingController> _blockControllers = {};

  bool _loading = true;
  bool _saving = false;
  bool _publishing = false;

  static const _editablePropKeys = [
    'label',
    'title',
    'subtitle',
    'heading',
    'body',
    'text',
    'content',
    'description',
    'ctaText',
  ];

  @override
  void initState() {
    super.initState();
    _page = widget.initialPage;
    _titleController = TextEditingController(text: _page.title);
    _seoTitleController = TextEditingController(text: _page.seoTitle);
    _seoDescController = TextEditingController(text: _page.seoDescription);
    _syncBlockControllers();
    _loadLatestPage();
  }

  @override
  void dispose() {
    _titleController.dispose();
    _seoTitleController.dispose();
    _seoDescController.dispose();
    for (final controller in _blockControllers.values) {
      controller.dispose();
    }
    super.dispose();
  }

  void _syncBlockControllers() {
    for (final controller in _blockControllers.values) {
      controller.dispose();
    }
    _blockControllers.clear();
    for (final block in _page.blocks) {
      for (final key in _editablePropKeys) {
        final value = block.props[key];
        if (value is String) {
          _blockControllers['${block.id}::$key'] =
              TextEditingController(text: value);
        }
      }
    }
  }

  Future<void> _loadLatestPage() async {
    final session = ref.read(sessionControllerProvider).activeSession;
    if (session == null) return;
    try {
      final fresh = await ref.read(lightFrameApiProvider).getPage(
            session: session,
            onSessionUpdated:
                ref.read(sessionControllerProvider.notifier).persistSessionUpdate,
            pageId: _page.id,
          );
      if (!mounted) return;
      setState(() {
        _page = fresh;
        _titleController.text = fresh.title;
        _seoTitleController.text = fresh.seoTitle;
        _seoDescController.text = fresh.seoDescription;
        _syncBlockControllers();
        _loading = false;
      });
    } catch (_) {
      if (mounted) setState(() => _loading = false);
    }
  }

  List<CmsBlock> _buildUpdatedBlocks() {
    return _page.blocks.map((block) {
      final nextProps = Map<String, dynamic>.from(block.props);
      for (final key in _editablePropKeys) {
        final ctrl = _blockControllers['${block.id}::$key'];
        if (ctrl != null) {
          nextProps[key] = ctrl.text;
        }
      }
      return block.copyWithProps(nextProps);
    }).toList(growable: false);
  }

  Future<void> _saveDraft() async {
    final session = ref.read(sessionControllerProvider).activeSession;
    if (session == null) return;
    setState(() => _saving = true);
    try {
      final nextSeo = Map<String, dynamic>.from(_page.seo);
      nextSeo['title'] = _seoTitleController.text.trim();
      nextSeo['description'] = _seoDescController.text.trim();

      final updated = await ref.read(lightFrameApiProvider).updatePageDraft(
            session: session,
            onSessionUpdated:
                ref.read(sessionControllerProvider.notifier).persistSessionUpdate,
            pageId: _page.id,
            title: _titleController.text.trim(),
            seo: nextSeo,
            blocks: _buildUpdatedBlocks(),
            expectedRevision: _page.revision,
            saveVersion: true,
          );
      if (!mounted) return;
      setState(() {
        _page = updated;
        _syncBlockControllers();
        _saving = false;
      });
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Brouillon enregistré.')),
      );
    } catch (err) {
      if (!mounted) return;
      setState(() => _saving = false);
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(err.toString())),
      );
    }
  }

  Future<void> _publish() async {
    final session = ref.read(sessionControllerProvider).activeSession;
    if (session == null) return;
    setState(() => _publishing = true);
    try {
      final published = await ref.read(lightFrameApiProvider).publishPage(
            session: session,
            onSessionUpdated:
                ref.read(sessionControllerProvider.notifier).persistSessionUpdate,
            pageId: _page.id,
          );
      if (!mounted) return;
      setState(() {
        _page = published;
        _publishing = false;
      });
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Page publiée en ligne.')),
      );
    } catch (err) {
      if (!mounted) return;
      setState(() => _publishing = false);
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(err.toString())),
      );
    }
  }

  Future<void> _openPreview() async {
    final session = ref.read(sessionControllerProvider).activeSession;
    final site = ref.read(sessionControllerProvider).activeSite;
    if (session == null || site == null) return;
    try {
      final url = await ref.read(lightFrameApiProvider).createPreviewUrl(
            session: session,
            onSessionUpdated:
                ref.read(sessionControllerProvider.notifier).persistSessionUpdate,
            siteId: widget.siteId,
            pagePath: _page.publicPath,
          );
      if (!mounted) return;
      await Navigator.of(context).push(
        MaterialPageRoute(
          builder: (_) => PreviewWebViewScreen(
            title: _page.title,
            previewUrl: url,
            onPublish: site.capabilities.canPublish ? _publish : null,
          ),
        ),
      );
    } catch (err) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(err.toString())),
      );
    }
  }

  Future<void> _openAiChat() async {
    final updated = await Navigator.of(context).push<CmsPage>(
      MaterialPageRoute(
        builder: (_) => PageAiChatScreen(
          siteId: widget.siteId,
          initialPage: _page,
        ),
      ),
    );
    if (updated != null && mounted) {
      setState(() {
        _page = updated;
        _titleController.text = updated.title;
        _seoTitleController.text = updated.seoTitle;
        _seoDescController.text = updated.seoDescription;
        _syncBlockControllers();
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final site = ref.watch(sessionControllerProvider).activeSite;
    final canPublish = site?.capabilities.canPublish == true;
    final theme = Theme.of(context);
    final colors = theme.colorScheme;

    return Scaffold(
      appBar: AppBar(
        title: Text(_page.title, overflow: TextOverflow.ellipsis),
        actions: [
          IconButton(
            tooltip: 'Modifier avec l’IA',
            onPressed: _openAiChat,
            icon: const Icon(Icons.auto_awesome_rounded),
          ),
          IconButton(
            tooltip: 'Aperçu du brouillon',
            onPressed: _openPreview,
            icon: const Icon(Icons.visibility_outlined),
          ),
        ],
      ),
      body: _loading
          ? const Center(child: CircularProgressIndicator())
          : ListView(
              padding: const EdgeInsets.fromLTRB(16, 12, 16, 100),
              children: [
                Card(
                  child: Padding(
                    padding: const EdgeInsets.all(16),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Row(
                          children: [
                            Expanded(
                              child: Text(
                                'Informations & SEO',
                                style: theme.textTheme.titleMedium?.copyWith(
                                  fontWeight: FontWeight.w700,
                                ),
                              ),
                            ),
                            Chip(
                              label: Text(
                                _page.hasUnpublishedChanges
                                    ? 'Modifications non publiées'
                                    : (_page.status == 'published'
                                        ? 'Publiée'
                                        : 'Brouillon'),
                              ),
                              visualDensity: VisualDensity.compact,
                            ),
                          ],
                        ),
                        const SizedBox(height: 12),
                        TextField(
                          controller: _titleController,
                          decoration: const InputDecoration(
                            labelText: 'Titre de la page',
                          ),
                        ),
                        const SizedBox(height: 10),
                        TextField(
                          controller: _seoTitleController,
                          decoration: const InputDecoration(
                            labelText: 'Titre SEO (balise title)',
                          ),
                        ),
                        const SizedBox(height: 10),
                        TextField(
                          controller: _seoDescController,
                          maxLines: 3,
                          decoration: const InputDecoration(
                            labelText: 'Méta description SEO',
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
                const SizedBox(height: 16),
                Row(
                  children: [
                    Expanded(
                      child: Text(
                        'Blocs de contenu (${_page.blocks.length})',
                        style: theme.textTheme.titleMedium?.copyWith(
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                    ),
                    TextButton.icon(
                      onPressed: _openAiChat,
                      icon: const Icon(Icons.auto_awesome_rounded, size: 18),
                      label: const Text('Modifier par IA'),
                    ),
                  ],
                ),
                const SizedBox(height: 8),
                if (_page.blocks.isEmpty)
                  Card(
                    child: Padding(
                      padding: const EdgeInsets.all(16),
                      child: Text(
                        'Aucun bloc sur cette page. Utilisez l’assistant IA pour en générer.',
                        style: TextStyle(color: colors.onSurfaceVariant),
                      ),
                    ),
                  )
                else
                  for (var index = 0; index < _page.blocks.length; index++)
                    _buildBlockCard(context, _page.blocks[index], index),
              ],
            ),
      bottomNavigationBar: SafeArea(
        child: Container(
          padding: const EdgeInsets.fromLTRB(16, 10, 16, 12),
          decoration: BoxDecoration(
            color: theme.scaffoldBackgroundColor,
            border: Border(top: BorderSide(color: colors.outlineVariant)),
          ),
          child: Row(
            children: [
              Expanded(
                child: OutlinedButton(
                  onPressed: _saving ? null : _saveDraft,
                  child: _saving
                      ? const SizedBox(
                          width: 18,
                          height: 18,
                          child: CircularProgressIndicator(strokeWidth: 2),
                        )
                      : const Text('Enregistrer'),
                ),
              ),
              if (canPublish) ...[
                const SizedBox(width: 10),
                Expanded(
                  child: FilledButton(
                    onPressed: _publishing ? null : _publish,
                    child: _publishing
                        ? const SizedBox(
                            width: 18,
                            height: 18,
                            child: CircularProgressIndicator(strokeWidth: 2),
                          )
                        : const Text('Publier'),
                  ),
                ),
              ],
            ],
          ),
        ),
      ),
    );
  }

  Widget _buildBlockCard(BuildContext context, CmsBlock block, int index) {
    final fields = _editablePropKeys
        .where((key) => _blockControllers.containsKey('${block.id}::$key'))
        .toList(growable: false);

    return Padding(
      padding: const EdgeInsets.only(bottom: 12),
      child: Card(
        child: Padding(
          padding: const EdgeInsets.all(16),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                '${index + 1}. ${block.component}',
                style: Theme.of(context).textTheme.titleSmall?.copyWith(
                      fontWeight: FontWeight.w700,
                    ),
              ),
              if (fields.isEmpty) ...[
                const SizedBox(height: 6),
                Text(
                  'Bloc visuel ou structuré : utilisez l’assistant IA pour l’ajuster depuis le mobile.',
                  style: Theme.of(context).textTheme.bodySmall?.copyWith(
                        color: Theme.of(context).colorScheme.onSurfaceVariant,
                      ),
                ),
              ] else ...[
                for (final key in fields) ...[
                  const SizedBox(height: 10),
                  TextField(
                    controller: _blockControllers['${block.id}::$key'],
                    maxLines:
                        (key == 'body' || key == 'text' || key == 'content' || key == 'description')
                            ? 4
                            : 1,
                    decoration: InputDecoration(labelText: key),
                  ),
                ],
              ],
            ],
          ),
        ),
      ),
    );
  }
}
