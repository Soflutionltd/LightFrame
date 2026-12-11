import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';
import '../../../core/models/instance_session.dart';
import '../../sessions/providers/session_controller.dart';
import 'qr_scanner_screen.dart';

class ConnectScreen extends ConsumerStatefulWidget {
  final bool allowCancel;

  const ConnectScreen({super.key, this.allowCancel = false});

  @override
  ConsumerState<ConnectScreen> createState() => _ConnectScreenState();
}

class _ConnectScreenState extends ConsumerState<ConnectScreen> {
  final _formKey = GlobalKey<FormState>();
  final _originController = TextEditingController();
  final _codeController = TextEditingController();
  final _deviceNameController = TextEditingController();
  bool _submitting = false;
  String? _error;

  @override
  void dispose() {
    _originController.dispose();
    _codeController.dispose();
    _deviceNameController.dispose();
    super.dispose();
  }

  Future<void> _scanQr() async {
    final result = await Navigator.of(context).push<PairingLink>(
      MaterialPageRoute(builder: (_) => const QrScannerScreen()),
    );
    if (result == null || !mounted) return;
    _originController.text = result.origin;
    _codeController.text = result.code;
    await _submitPairing();
  }

  Future<void> _submitPairing() async {
    if (!_formKey.currentState!.validate()) return;
    setState(() {
      _submitting = true;
      _error = null;
    });
    try {
      await ref.read(sessionControllerProvider.notifier).pairInstance(
            origin: _originController.text.trim(),
            code: _codeController.text.trim(),
            deviceName: _deviceNameController.text.trim(),
          );
      if (mounted && widget.allowCancel) {
        Navigator.of(context).pop(true);
      }
    } catch (err) {
      if (mounted) {
        setState(() => _error = err.toString());
      }
    } finally {
      if (mounted) {
        setState(() => _submitting = false);
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final colors = theme.colorScheme;

    return Scaffold(
      appBar: widget.allowCancel
          ? AppBar(title: const Text('Ajouter un site LightFrame'))
          : null,
      body: SafeArea(
        child: SingleChildScrollView(
          padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 24),
          child: Center(
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 460),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  if (!widget.allowCancel) ...[
                    const SizedBox(height: 12),
                    Row(
                      children: [
                        Container(
                          width: 44,
                          height: 44,
                          decoration: BoxDecoration(
                            color: colors.primary,
                            borderRadius: BorderRadius.circular(12),
                          ),
                          child: Icon(
                            Icons.auto_awesome_mosaic_rounded,
                            color: colors.onPrimary,
                          ),
                        ),
                        const SizedBox(width: 14),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                'LightFrame',
                                style: theme.textTheme.headlineSmall?.copyWith(
                                  fontWeight: FontWeight.w700,
                                ),
                              ),
                              Text(
                                'Pilotez vos sites depuis votre mobile',
                                style: theme.textTheme.bodyMedium?.copyWith(
                                  color: colors.onSurfaceVariant,
                                ),
                              ),
                            ],
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 24),
                  ],
                  Card(
                    child: Padding(
                      padding: const EdgeInsets.all(20),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.stretch,
                        children: [
                          Text(
                            'Connexion rapide par QR code',
                            style: theme.textTheme.titleMedium?.copyWith(
                              fontWeight: FontWeight.w700,
                            ),
                          ),
                          const SizedBox(height: 8),
                          Text(
                            'Ouvrez votre site LightFrame sur ordinateur > Profil > Application mobile > Connecter un téléphone, puis scannez le QR code.',
                            style: theme.textTheme.bodyMedium?.copyWith(
                              color: colors.onSurfaceVariant,
                            ),
                          ),
                          const SizedBox(height: 16),
                          FilledButton.icon(
                            onPressed: _submitting ? null : _scanQr,
                            icon: const Icon(Icons.qr_code_scanner_rounded),
                            label: const Text('Scanner le QR code'),
                          ),
                        ],
                      ),
                    ),
                  ),
                  const SizedBox(height: 20),
                  Card(
                    child: Padding(
                      padding: const EdgeInsets.all(20),
                      child: Form(
                        key: _formKey,
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.stretch,
                          children: [
                            Text(
                              'Ou saisir le code manuellement',
                              style: theme.textTheme.titleMedium?.copyWith(
                                fontWeight: FontWeight.w700,
                              ),
                            ),
                            const SizedBox(height: 14),
                            TextFormField(
                              controller: _originController,
                              keyboardType: TextInputType.url,
                              autocorrect: false,
                              textInputAction: TextInputAction.next,
                              decoration: const InputDecoration(
                                labelText: 'Adresse du site LightFrame',
                                hintText: 'https://monsite.com',
                                prefixIcon: Icon(Icons.language_rounded),
                              ),
                              validator: (value) {
                                if (normalizeOrigin(value ?? '') == null) {
                                  return 'Entrez une adresse valide (ex. https://monsite.com)';
                                }
                                return null;
                              },
                            ),
                            const SizedBox(height: 12),
                            TextFormField(
                              controller: _codeController,
                              autocorrect: false,
                              textCapitalization: TextCapitalization.characters,
                              textInputAction: TextInputAction.next,
                              decoration: const InputDecoration(
                                labelText: 'Code d’appairage',
                                helperText: 'Code unique valable 5 minutes',
                                hintText: 'XXXX-XXXX-XXXX-XXXX-XXXX-XXXX',
                                prefixIcon: Icon(Icons.key_rounded),
                              ),
                              validator: (value) {
                                final clean = (value ?? '')
                                    .replaceAll(RegExp(r'[\s-]+'), '');
                                if (clean.length < 16) {
                                  return 'Saisissez le code d’appairage complet';
                                }
                                return null;
                              },
                            ),
                            const SizedBox(height: 12),
                            TextFormField(
                              controller: _deviceNameController,
                              textInputAction: TextInputAction.done,
                              onFieldSubmitted: (_) {
                                if (!_submitting) _submitPairing();
                              },
                              decoration: const InputDecoration(
                                labelText: 'Nom de cet appareil (facultatif)',
                                hintText: 'Mon iPhone',
                                prefixIcon: Icon(Icons.smartphone_rounded),
                              ),
                            ),
                            if (_error != null) ...[
                              const SizedBox(height: 12),
                              Container(
                                padding: const EdgeInsets.all(12),
                                decoration: BoxDecoration(
                                  color: colors.errorContainer,
                                  borderRadius: BorderRadius.circular(10),
                                ),
                                child: Text(
                                  _error!,
                                  style: TextStyle(
                                    color: colors.onErrorContainer,
                                    fontSize: 13,
                                  ),
                                ),
                              ),
                            ],
                            const SizedBox(height: 16),
                            OutlinedButton(
                              onPressed: _submitting ? null : _submitPairing,
                              child: _submitting
                                  ? const SizedBox(
                                      width: 20,
                                      height: 20,
                                      child: CircularProgressIndicator(
                                        strokeWidth: 2,
                                      ),
                                    )
                                  : const Text('Associer ce site'),
                            ),
                          ],
                        ),
                      ),
                    ),
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}
