import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';
import '../../pairing/presentation/connect_screen.dart';
import '../../sessions/providers/session_controller.dart';

class AccountTab extends ConsumerWidget {
  const AccountTab({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final state = ref.watch(sessionControllerProvider);
    final controller = ref.read(sessionControllerProvider.notifier);
    final theme = Theme.of(context);
    final colors = theme.colorScheme;

    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        Card(
          child: SwitchListTile(
            secondary: const Icon(Icons.fingerprint_rounded),
            title: const Text('Verrou biométrique'),
            subtitle: const Text(
              'Demander Face ID ou empreinte digitale à l’ouverture de l’application.',
            ),
            value: state.biometricLockEnabled,
            onChanged: (next) async {
              final changed = await controller.toggleBiometricLock(next);
              if (!changed && next && context.mounted) {
                ScaffoldMessenger.of(context).showSnackBar(
                  const SnackBar(
                    content: Text(
                      'Biométrie indisponible ou annulée sur cet appareil.',
                    ),
                  ),
                );
              }
            },
          ),
        ),
        const SizedBox(height: 20),
        Row(
          children: [
            Expanded(
              child: Text(
                'Instances connectées (${state.sessions.length})',
                style: theme.textTheme.titleMedium?.copyWith(
                  fontWeight: FontWeight.w700,
                ),
              ),
            ),
            FilledButton.tonalIcon(
              onPressed: () {
                Navigator.of(context).push(
                  MaterialPageRoute(
                    builder: (_) => const ConnectScreen(allowCancel: true),
                  ),
                );
              },
              icon: const Icon(Icons.add_rounded, size: 18),
              label: const Text('Ajouter'),
            ),
          ],
        ),
        const SizedBox(height: 10),
        for (final instance in state.sessions)
          Padding(
            padding: const EdgeInsets.only(bottom: 10),
            child: Card(
              child: ListTile(
                leading: Icon(
                  instance.id == state.activeSession?.id
                      ? Icons.check_circle_rounded
                      : Icons.public_rounded,
                  color: instance.id == state.activeSession?.id
                      ? colors.secondary
                      : colors.onSurfaceVariant,
                ),
                title: Text(
                  instance.displayHost,
                  style: const TextStyle(fontWeight: FontWeight.w600),
                ),
                subtitle: Text(
                  instance.userEmail ?? instance.deviceName,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                ),
                onTap: () => controller.switchInstance(instance.id),
                trailing: IconButton(
                  tooltip: 'Déconnecter',
                  icon: Icon(Icons.logout_rounded, color: colors.error),
                  onPressed: () async {
                    final confirm = await showDialog<bool>(
                      context: context,
                      builder: (dialogContext) => AlertDialog(
                        title: const Text('Déconnecter ce site ?'),
                        content: Text(
                          'L’accès mobile à ${instance.displayHost} sera révoqué sur cet appareil.',
                        ),
                        actions: [
                          TextButton(
                            onPressed: () =>
                                Navigator.of(dialogContext).pop(false),
                            child: const Text('Annuler'),
                          ),
                          FilledButton(
                            onPressed: () =>
                                Navigator.of(dialogContext).pop(true),
                            child: const Text('Déconnecter'),
                          ),
                        ],
                      ),
                    );
                    if (confirm == true) {
                      await controller.removeInstance(instance.id);
                    }
                  },
                ),
              ),
            ),
          ),
      ],
    );
  }
}
