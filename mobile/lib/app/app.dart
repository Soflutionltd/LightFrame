import 'package:material_ui/material_ui.dart';
import '../features/workspace/presentation/workspace_shell.dart';
import 'theme.dart';

class LightFrameApp extends StatelessWidget {
  const LightFrameApp({super.key});

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'LightFrame',
      debugShowCheckedModeBanner: false,
      theme: LightFrameTheme.light(),
      darkTheme: LightFrameTheme.dark(),
      themeMode: ThemeMode.system,
      home: const WorkspaceShell(),
    );
  }
}
