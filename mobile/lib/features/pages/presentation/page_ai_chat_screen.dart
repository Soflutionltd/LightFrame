import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';
import '../../../core/models/page_models.dart';
import '../../sessions/providers/session_controller.dart';
import 'preview_webview_screen.dart';

class PageAiChatScreen extends ConsumerStatefulWidget {
  final String siteId;
  final CmsPage initialPage;

  const PageAiChatScreen({
    super.key,
    required this.siteId,
    required this.initialPage,
  });

  @override
  ConsumerState<PageAiChatScreen> createState() => _PageAiChatScreenState();
}

class _PageAiChatScreenState extends ConsumerState<PageAiChatScreen> {
  final _inputController = TextEditingController();
  final _scrollController = ScrollController();
  late CmsPage _page;
  List<AiChatMessage> _messages = const [];
  bool _loading = true;
  bool _sending = false;
  bool _configured = true;
  String _modelLabel = '';
  String? _error;

  @override
  void initState() {
    super.initState();
    _page = widget.initialPage;
    _loadHistory();
  }

  @override
  void dispose() {
    _inputController.dispose();
    _scrollController.dispose();
    super.dispose();
  }

  Future<void> _loadHistory() async {
    final session = ref.read(sessionControllerProvider).activeSession;
    if (session == null) return;
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final state = await ref.read(lightFrameApiProvider).getPageAiChat(
            session: session,
            onSessionUpdated:
                ref.read(sessionControllerProvider.notifier).persistSessionUpdate,
            siteId: widget.siteId,
            pageId: _page.id,
          );
      if (!mounted) return;
      setState(() {
        _messages = state.messages;
        _configured = state.configured;
        _modelLabel = state.modelLabel;
        _loading = false;
      });
      _scrollToBottom();
    } catch (err) {
      if (!mounted) return;
      setState(() {
        _error = err.toString();
        _loading = false;
      });
    }
  }

  void _scrollToBottom() {
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (_scrollController.hasClients) {
        _scrollController.animateTo(
          _scrollController.position.maxScrollExtent,
          duration: const Duration(milliseconds: 220),
          curve: Curves.easeOut,
        );
      }
    });
  }

  Future<void> _sendPrompt() async {
    final prompt = _inputController.text.trim();
    if (prompt.isEmpty || _sending) return;
    final session = ref.read(sessionControllerProvider).activeSession;
    if (session == null) return;

    setState(() {
      _sending = true;
      _error = null;
    });
    _inputController.clear();

    try {
      final api = ref.read(lightFrameApiProvider);
      final onUpdate =
          ref.read(sessionControllerProvider.notifier).persistSessionUpdate;

      final turn = await api.sendPageAiChat(
        session: session,
        onSessionUpdated: onUpdate,
        siteId: widget.siteId,
        page: _page,
        message: prompt,
      );

      var nextPage = _page;
      if (turn.editsCount > 0) {
        nextPage = await api.updatePageDraft(
          session: ref.read(sessionControllerProvider).activeSession!,
          onSessionUpdated: onUpdate,
          pageId: _page.id,
          blocks: turn.blocks,
          expectedRevision: _page.revision,
        );
      }

      if (!mounted) return;
      final appended = <AiChatMessage>[
        ..._messages,
        if (turn.userMessage != null) turn.userMessage!,
        if (turn.assistantMessage != null) turn.assistantMessage!,
      ];
      setState(() {
        _page = nextPage;
        _messages = appended;
        if (turn.modelLabel.isNotEmpty) _modelLabel = turn.modelLabel;
        _sending = false;
      });
      _scrollToBottom();
    } catch (err) {
      if (!mounted) return;
      setState(() {
        _error = err.toString();
        _sending = false;
      });
    }
  }

  Future<void> _openPreview() async {
    final session = ref.read(sessionControllerProvider).activeSession;
    final site = ref.read(sessionControllerProvider).activeSite;
    if (session == null || site == null) return;
    try {
      final api = ref.read(lightFrameApiProvider);
      final onUpdate =
          ref.read(sessionControllerProvider.notifier).persistSessionUpdate;
      final previewUrl = await api.createPreviewUrl(
        session: session,
        onSessionUpdated: onUpdate,
        siteId: widget.siteId,
        pagePath: _page.publicPath,
      );
      if (!mounted) return;
      await Navigator.of(context).push(
        MaterialPageRoute(
          builder: (_) => PreviewWebViewScreen(
            title: _page.title,
            previewUrl: previewUrl,
            onPublish: site.capabilities.canPublish
                ? () async {
                    final published = await api.publishPage(
                      session:
                          ref.read(sessionControllerProvider).activeSession!,
                      onSessionUpdated: onUpdate,
                      pageId: _page.id,
                    );
                    if (mounted) setState(() => _page = published);
                  }
                : null,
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

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final colors = theme.colorScheme;

    return PopScope(
      canPop: false,
      onPopInvokedWithResult: (didPop, _) {
        if (!didPop) Navigator.of(context).pop(_page);
      },
      child: Scaffold(
        appBar: AppBar(
          title: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                'Assistant IA · ${_page.title}',
                overflow: TextOverflow.ellipsis,
                style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w700),
              ),
              if (_modelLabel.isNotEmpty)
                Text(
                  _modelLabel,
                  style: TextStyle(
                    fontSize: 12,
                    color: colors.onSurfaceVariant,
                  ),
                ),
            ],
          ),
          actions: [
            IconButton(
              tooltip: 'Aperçu du brouillon',
              onPressed: _openPreview,
              icon: const Icon(Icons.visibility_outlined),
            ),
          ],
        ),
        body: Column(
          children: [
            if (_error != null)
              Container(
                width: double.infinity,
                color: colors.errorContainer,
                padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
                child: Text(
                  _error!,
                  style: TextStyle(color: colors.onErrorContainer, fontSize: 13),
                ),
              ),
            Expanded(
              child: _loading
                  ? const Center(child: CircularProgressIndicator())
                  : !_configured
                      ? const Center(
                          child: Padding(
                            padding: EdgeInsets.all(24),
                            child: Text(
                              'L’assistant IA n’est pas encore configuré sur ce site (Réglages > Connecter une IA).',
                              textAlign: TextAlign.center,
                            ),
                          ),
                        )
                      : _messages.isEmpty
                          ? Center(
                              child: Padding(
                                padding: const EdgeInsets.all(24),
                                child: Text(
                                  'Décrivez une modification à appliquer sur « ${_page.title} ».\nExemple : « Rends le titre plus percutant et ajoute une section horaires ».',
                                  textAlign: TextAlign.center,
                                  style: TextStyle(
                                    color: colors.onSurfaceVariant,
                                  ),
                                ),
                              ),
                            )
                          : ListView.builder(
                              controller: _scrollController,
                              padding: const EdgeInsets.all(16),
                              itemCount: _messages.length,
                              itemBuilder: (context, index) {
                                final msg = _messages[index];
                                final isUser = msg.role == 'user';
                                return Align(
                                  alignment: isUser
                                      ? Alignment.centerRight
                                      : Alignment.centerLeft,
                                  child: Container(
                                    margin: const EdgeInsets.only(bottom: 10),
                                    padding: const EdgeInsets.symmetric(
                                      horizontal: 14,
                                      vertical: 11,
                                    ),
                                    constraints:
                                        const BoxConstraints(maxWidth: 320),
                                    decoration: BoxDecoration(
                                      color: isUser
                                          ? colors.primary
                                          : colors.surfaceContainerHighest,
                                      borderRadius: BorderRadius.circular(14),
                                    ),
                                    child: Column(
                                      crossAxisAlignment:
                                          CrossAxisAlignment.start,
                                      children: [
                                        Text(
                                          msg.content,
                                          style: TextStyle(
                                            color: isUser
                                                ? colors.onPrimary
                                                : colors.onSurface,
                                          ),
                                        ),
                                        if (!isUser && msg.editsCount > 0) ...[
                                          const SizedBox(height: 6),
                                          Text(
                                            '${msg.editsCount} bloc(s) modifié(s) en brouillon',
                                            style: TextStyle(
                                              fontSize: 11,
                                              fontWeight: FontWeight.w600,
                                              color: colors.secondary,
                                            ),
                                          ),
                                        ],
                                      ],
                                    ),
                                  ),
                                );
                              },
                            ),
            ),
            SafeArea(
              top: false,
              child: Padding(
                padding: const EdgeInsets.fromLTRB(12, 8, 12, 12),
                child: Row(
                  children: [
                    Expanded(
                      child: TextField(
                        controller: _inputController,
                        enabled: _configured && !_sending,
                        minLines: 1,
                        maxLines: 4,
                        textInputAction: TextInputAction.send,
                        onSubmitted: (_) => _sendPrompt(),
                        decoration: const InputDecoration(
                          hintText: 'Demander une modification à l’IA…',
                          contentPadding: EdgeInsets.symmetric(
                            horizontal: 14,
                            vertical: 12,
                          ),
                        ),
                      ),
                    ),
                    const SizedBox(width: 8),
                    IconButton.filled(
                      onPressed:
                          (!_configured || _sending) ? null : _sendPrompt,
                      icon: _sending
                          ? const SizedBox(
                              width: 18,
                              height: 18,
                              child: CircularProgressIndicator(strokeWidth: 2),
                            )
                          : const Icon(Icons.send_rounded),
                    ),
                  ],
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}
