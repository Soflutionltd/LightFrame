import 'package:material_ui/material_ui.dart';
import 'package:webview_flutter/webview_flutter.dart';

class PreviewWebViewScreen extends StatefulWidget {
  final String title;
  final String previewUrl;
  final Future<void> Function()? onPublish;

  const PreviewWebViewScreen({
    super.key,
    required this.title,
    required this.previewUrl,
    this.onPublish,
  });

  @override
  State<PreviewWebViewScreen> createState() => _PreviewWebViewScreenState();
}

class _PreviewWebViewScreenState extends State<PreviewWebViewScreen> {
  late final WebViewController _controller;
  double _progress = 0;
  bool _publishing = false;

  @override
  void initState() {
    super.initState();
    _controller = WebViewController()
      ..setJavaScriptMode(JavaScriptMode.unrestricted)
      ..setNavigationDelegate(
        NavigationDelegate(
          onProgress: (value) {
            if (mounted) setState(() => _progress = value / 100);
          },
        ),
      )
      ..loadRequest(Uri.parse(widget.previewUrl));
  }

  Future<void> _handlePublish() async {
    final action = widget.onPublish;
    if (action == null) return;
    setState(() => _publishing = true);
    try {
      await action();
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('Page publiée en ligne.')),
        );
      }
    } catch (err) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(err.toString())),
        );
      }
    } finally {
      if (mounted) setState(() => _publishing = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        title: Text(
          'Aperçu · ${widget.title}',
          overflow: TextOverflow.ellipsis,
        ),
        actions: [
          IconButton(
            tooltip: 'Recharger',
            onPressed: () => _controller.reload(),
            icon: const Icon(Icons.refresh_rounded),
          ),
          if (widget.onPublish != null)
            Padding(
              padding: const EdgeInsets.only(right: 8),
              child: FilledButton(
                onPressed: _publishing ? null : _handlePublish,
                style: FilledButton.styleFrom(
                  minimumSize: const Size(0, 36),
                  padding: const EdgeInsets.symmetric(horizontal: 14),
                ),
                child: _publishing
                    ? const SizedBox(
                        width: 16,
                        height: 16,
                        child: CircularProgressIndicator(strokeWidth: 2),
                      )
                    : const Text('Publier'),
              ),
            ),
        ],
        bottom: _progress < 1
            ? PreferredSize(
                preferredSize: const Size.fromHeight(3),
                child: LinearProgressIndicator(value: _progress),
              )
            : null,
      ),
      body: WebViewWidget(controller: _controller),
    );
  }
}
