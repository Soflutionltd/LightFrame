import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';
import '../../pages/presentation/preview_webview_screen.dart';
import '../../sessions/providers/session_controller.dart';

class DashboardTab extends ConsumerWidget {
  final ValueChanged<int> onNavigateTab;

  const DashboardTab({super.key, required this.onNavigateTab});

  Future<void> _openSitePreview(BuildContext context, WidgetRef ref) async {
    final state = ref.read(sessionControllerProvider);
    final session = state.activeSession;
    final site = state.activeSite;
    if (session == null || site == null) return;

    try {
      final url = await ref.read(lightFrameApiProvider).createPreviewUrl(
            session: session,
            onSessionUpdated:
                ref.read(sessionControllerProvider.notifier).persistSessionUpdate,
            siteId: site.id,
            pagePath: '/',
          );
      if (!context.mounted) return;
      await Navigator.of(context).push(
        MaterialPageRoute(
          builder: (_) => PreviewWebViewScreen(
            title: site.name,
            previewUrl: url,
          ),
        ),
      );
    } catch (err) {
      if (!context.mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(err.toString())),
      );
    }
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final state = ref.watch(sessionControllerProvider);
    final site = state.activeSite;
    final bootstrap = state.bootstrap;
    final theme = Theme.of(context);
    final colors = theme.colorScheme;

    if (state.busy && bootstrap == null) {
      return const Center(child: CircularProgressIndicator());
    }

    if (site == null) {
      return Center(
        child: Padding(
          padding: const EdgeInsets.all(24),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              const Icon(Icons.cloud_off_rounded, size: 42),
              const SizedBox(height: 12),
              Text(
                state.errorMessage ?? 'Aucun site accessible sur cette instance.',
                textAlign: TextAlign.center,
              ),
              const SizedBox(height: 16),
              FilledButton.icon(
                onPressed: () =>
                    ref.read(sessionControllerProvider.notifier).refreshBootstrap(),
                icon: const Icon(Icons.refresh_rounded),
                label: const Text('Actualiser'),
              ),
            ],
          ),
        ),
      );
    }

    return RefreshIndicator(
      onRefresh: () =>
          ref.read(sessionControllerProvider.notifier).refreshBootstrap(),
      child: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          Card(
            child: Padding(
              padding: const EdgeInsets.all(18),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      Expanded(
                        child: Text(
                          site.name,
                          style: theme.textTheme.titleLarge?.copyWith(
                            fontWeight: FontWeight.w700,
                          ),
                        ),
                      ),
                      Chip(
                        label: Text(
                          site.staging
                              ? 'En préparation'
                              : (site.isPublished ? 'En ligne' : 'Brouillon'),
                        ),
                        visualDensity: VisualDensity.compact,
                      ),
                    ],
                  ),
                  const SizedBox(height: 4),
                  Text(
                    site.displayAddress,
                    style: theme.textTheme.bodyMedium?.copyWith(
                      color: colors.onSurfaceVariant,
                    ),
                  ),
                  const SizedBox(height: 14),
                  Wrap(
                    spacing: 8,
                    runSpacing: 8,
                    children: [
                      _MetaBadge(
                        icon: Icons.verified_user_outlined,
                        label: 'Rôle : ${site.role}',
                      ),
                      _MetaBadge(
                        icon: Icons.auto_awesome_outlined,
                        label: site.capabilities.aiConfigured
                            ? 'IA prête'
                            : 'IA non configurée',
                      ),
                      if (bootstrap != null && bootstrap.instanceVersion.isNotEmpty)
                        _MetaBadge(
                          icon: Icons.layers_outlined,
                          label: 'LightFrame v${bootstrap.instanceVersion}',
                        ),
                    ],
                  ),
                ],
              ),
            ),
          ),
          const SizedBox(height: 16),
          Text(
            'Actions rapides',
            style: theme.textTheme.titleMedium?.copyWith(
              fontWeight: FontWeight.w700,
            ),
          ),
          const SizedBox(height: 10),
          GridView.count(
            crossAxisCount: 2,
            shrinkWrap: true,
            physics: const NeverScrollableScrollPhysics(),
            mainAxisSpacing: 12,
            crossAxisSpacing: 12,
            childAspectRatio: 1.45,
            children: [
              _QuickActionCard(
                icon: Icons.description_outlined,
                title: 'Pages & IA',
                subtitle: 'Modifier, prévisualiser, publier',
                onTap: () => onNavigateTab(1),
              ),
              _QuickActionCard(
                icon: Icons.add_a_photo_outlined,
                title: 'Médiathèque',
                subtitle: 'Envoyer une photo du téléphone',
                onTap: () => onNavigateTab(2),
              ),
              _QuickActionCard(
                icon: Icons.visibility_outlined,
                title: 'Aperçu brouillon',
                subtitle: 'Voir le site avant publication',
                onTap: () => _openSitePreview(context, ref),
              ),
              _QuickActionCard(
                icon: Icons.devices_outlined,
                title: 'Mes sites',
                subtitle: '${state.sessions.length} instance(s) reliée(s)',
                onTap: () => onNavigateTab(3),
              ),
            ],
          ),
          if (site.extensions.isNotEmpty) ...[
            const SizedBox(height: 20),
            Text(
              'Extensions actives sur ce site',
              style: theme.textTheme.titleMedium?.copyWith(
                fontWeight: FontWeight.w700,
              ),
            ),
            const SizedBox(height: 10),
            Card(
              child: Padding(
                padding: const EdgeInsets.all(16),
                child: Wrap(
                  spacing: 8,
                  runSpacing: 8,
                  children: [
                    for (final ext in site.extensions)
                      Chip(
                        avatar: const Icon(Icons.extension_outlined, size: 16),
                        label: Text(ext.name),
                      ),
                  ],
                ),
              ),
            ),
          ],
        ],
      ),
    );
  }
}

class _MetaBadge extends StatelessWidget {
  final IconData icon;
  final String label;

  const _MetaBadge({required this.icon, required this.label});

  @override
  Widget build(BuildContext context) {
    final colors = Theme.of(context).colorScheme;
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
      decoration: BoxDecoration(
        color: colors.surfaceContainerHighest.withValues(alpha: 0.6),
        borderRadius: BorderRadius.circular(999),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Icon(icon, size: 14, color: colors.onSurfaceVariant),
          const SizedBox(width: 6),
          Text(label, style: const TextStyle(fontSize: 12)),
        ],
      ),
    );
  }
}

class _QuickActionCard extends StatelessWidget {
  final IconData icon;
  final String title;
  final String subtitle;
  final VoidCallback onTap;

  const _QuickActionCard({
    required this.icon,
    required this.title,
    required this.subtitle,
    required this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final colors = theme.colorScheme;
    return Card(
      clipBehavior: Clip.antiAlias,
      child: InkWell(
        onTap: onTap,
        child: Padding(
          padding: const EdgeInsets.all(14),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Icon(icon, size: 24, color: colors.secondary),
              Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    title,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: theme.textTheme.titleSmall?.copyWith(
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                  const SizedBox(height: 2),
                  Text(
                    subtitle,
                    maxLines: 2,
                    overflow: TextOverflow.ellipsis,
                    style: theme.textTheme.bodySmall?.copyWith(
                      color: colors.onSurfaceVariant,
                    ),
                  ),
                ],
              ),
            ],
          ),
        ),
      ),
    );
  }
}
