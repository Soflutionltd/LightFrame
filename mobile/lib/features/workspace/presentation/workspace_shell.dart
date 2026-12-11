import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';
import '../../account/presentation/account_tab.dart';
import '../../media/presentation/media_tab.dart';
import '../../pages/presentation/pages_tab.dart';
import '../../pairing/presentation/connect_screen.dart';
import '../../sessions/providers/session_controller.dart';
import 'dashboard_tab.dart';

class WorkspaceShell extends ConsumerStatefulWidget {
  const WorkspaceShell({super.key});

  @override
  ConsumerState<WorkspaceShell> createState() => _WorkspaceShellState();
}

class _WorkspaceShellState extends ConsumerState<WorkspaceShell> {
  int _selectedIndex = 0;

  void _openSiteSwitcher(BuildContext context) {
    final state = ref.read(sessionControllerProvider);
    final controller = ref.read(sessionControllerProvider.notifier);
    showModalBottomSheet<void>(
      context: context,
      showDragHandle: true,
      builder: (sheetContext) {
        final sites = state.bootstrap?.sites ?? const [];
        return SafeArea(
          child: ListView(
            shrinkWrap: true,
            padding: const EdgeInsets.fromLTRB(16, 0, 16, 20),
            children: [
              Text(
                'Instances & sites',
                style: Theme.of(sheetContext).textTheme.titleMedium?.copyWith(
                      fontWeight: FontWeight.w700,
                    ),
              ),
              const SizedBox(height: 12),
              for (final instance in state.sessions) ...[
                ListTile(
                  leading: Icon(
                    instance.id == state.activeSession?.id
                        ? Icons.radio_button_checked_rounded
                        : Icons.radio_button_off_rounded,
                  ),
                  title: Text(instance.displayHost),
                  subtitle: Text(instance.userEmail ?? instance.deviceName),
                  onTap: () {
                    Navigator.of(sheetContext).pop();
                    controller.switchInstance(instance.id);
                  },
                ),
              ],
              if (sites.length > 1) ...[
                const Divider(),
                Padding(
                  padding: const EdgeInsets.symmetric(vertical: 6),
                  child: Text(
                    'Sites sur cette instance',
                    style: Theme.of(sheetContext).textTheme.labelLarge,
                  ),
                ),
                for (final site in sites)
                  ListTile(
                    leading: const Icon(Icons.web_rounded),
                    title: Text(site.name),
                    subtitle: Text(site.displayAddress),
                    trailing: site.id == state.activeSite?.id
                        ? const Icon(Icons.check_rounded)
                        : null,
                    onTap: () {
                      Navigator.of(sheetContext).pop();
                      controller.selectSite(site.id);
                    },
                  ),
              ],
              const Divider(),
              ListTile(
                leading: const Icon(Icons.add_circle_outline_rounded),
                title: const Text('Ajouter un site par QR code'),
                onTap: () {
                  Navigator.of(sheetContext).pop();
                  Navigator.of(context).push(
                    MaterialPageRoute(
                      builder: (_) => const ConnectScreen(allowCancel: true),
                    ),
                  );
                },
              ),
            ],
          ),
        );
      },
    );
  }

  @override
  Widget build(BuildContext context) {
    final state = ref.watch(sessionControllerProvider);

    if (!state.initialized) {
      return const Scaffold(
        body: Center(child: CircularProgressIndicator()),
      );
    }

    if (state.sessions.isEmpty) {
      return const ConnectScreen();
    }

    if (state.lockedByBiometrics) {
      return Scaffold(
        body: SafeArea(
          child: Center(
            child: Padding(
              padding: const EdgeInsets.all(24),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  const Icon(Icons.lock_outline_rounded, size: 48),
                  const SizedBox(height: 16),
                  Text(
                    'LightFrame verrouillé',
                    style: Theme.of(context).textTheme.titleLarge?.copyWith(
                          fontWeight: FontWeight.w700,
                        ),
                  ),
                  const SizedBox(height: 8),
                  const Text(
                    'Déverrouillez l’application pour accéder à vos sites.',
                    textAlign: TextAlign.center,
                  ),
                  const SizedBox(height: 20),
                  FilledButton.icon(
                    onPressed: () => ref
                        .read(sessionControllerProvider.notifier)
                        .unlockWithBiometrics(),
                    icon: const Icon(Icons.fingerprint_rounded),
                    label: const Text('Déverrouiller'),
                  ),
                ],
              ),
            ),
          ),
        ),
      );
    }

    final siteName = state.activeSite?.name ??
        state.activeSession?.displayHost ??
        'LightFrame';

    return Scaffold(
      appBar: AppBar(
        title: InkWell(
          borderRadius: BorderRadius.circular(8),
          onTap: () => _openSiteSwitcher(context),
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: 4, vertical: 6),
            child: Row(
              mainAxisSize: MainAxisSize.min,
              children: [
                Flexible(
                  child: Text(
                    siteName,
                    overflow: TextOverflow.ellipsis,
                    style: const TextStyle(fontWeight: FontWeight.w700),
                  ),
                ),
                const SizedBox(width: 4),
                const Icon(Icons.keyboard_arrow_down_rounded, size: 20),
              ],
            ),
          ),
        ),
        actions: [
          IconButton(
            tooltip: 'Actualiser',
            onPressed: state.busy
                ? null
                : () => ref
                    .read(sessionControllerProvider.notifier)
                    .refreshBootstrap(),
            icon: const Icon(Icons.refresh_rounded),
          ),
        ],
      ),
      body: IndexedStack(
        index: _selectedIndex,
        children: [
          DashboardTab(
            onNavigateTab: (index) => setState(() => _selectedIndex = index),
          ),
          const PagesTab(),
          const MediaTab(),
          const AccountTab(),
        ],
      ),
      bottomNavigationBar: NavigationBar(
        selectedIndex: _selectedIndex,
        onDestinationSelected: (index) =>
            setState(() => _selectedIndex = index),
        destinations: const [
          NavigationDestination(
            icon: Icon(Icons.dashboard_outlined),
            selectedIcon: Icon(Icons.dashboard_rounded),
            label: 'Accueil',
          ),
          NavigationDestination(
            icon: Icon(Icons.description_outlined),
            selectedIcon: Icon(Icons.description_rounded),
            label: 'Pages',
          ),
          NavigationDestination(
            icon: Icon(Icons.photo_library_outlined),
            selectedIcon: Icon(Icons.photo_library_rounded),
            label: 'Médias',
          ),
          NavigationDestination(
            icon: Icon(Icons.person_outline_rounded),
            selectedIcon: Icon(Icons.person_rounded),
            label: 'Compte',
          ),
        ],
      ),
    );
  }
}
