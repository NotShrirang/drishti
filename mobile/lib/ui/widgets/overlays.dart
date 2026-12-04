import 'package:material_ui/material_ui.dart';

import '../../main.dart';
import '../theme.dart';
import 'brand.dart';

/// Shown when the login expired. Work on the phone is safe. Only sending is paused.
class ReloginLayer extends StatefulWidget {
  const ReloginLayer({super.key});

  @override
  State<ReloginLayer> createState() => _ReloginLayerState();
}

class _ReloginLayerState extends State<ReloginLayer> {
  final _pw = TextEditingController();

  @override
  void dispose() {
    _pw.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final app = AppScope.of(context);
    final cs = Theme.of(context).colorScheme;
    final tt = Theme.of(context).textTheme;
    return Positioned.fill(
      child: TweenAnimationBuilder<double>(
        tween: Tween(begin: 0, end: 1),
        duration: motion(context, Motion.spatialMs),
        curve: Motion.spatial,
        builder: (_, t, child) => ColoredBox(
          color: cs.scrim.withValues(alpha: 0.32 * t.clamp(0, 1)),
          child: Transform.scale(scale: 0.92 + 0.08 * t, child: Opacity(opacity: t.clamp(0, 1), child: child)),
        ),
        child: Center(
          child: Padding(
            padding: const EdgeInsets.all(24),
            child: Material(
              type: MaterialType.transparency,
              child: Glass(
                color: cs.surfaceContainerHigh,
                tint: 0.8,
                radius: BorderRadius.circular(Corners.xl),
                padding: const EdgeInsets.all(24),
                child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Icon(Icons.lock_clock_rounded, color: cs.secondary, size: 28),
                  const SizedBox(height: 16),
                  Text('Sign in again', style: tt.headlineSmall),
                  const SizedBox(height: 12),
                  Text(
                    'Your login for ${app.session?.user.username ?? ''} has expired. '
                    'Your work is saved on this phone. It will send once you sign in.',
                    style: tt.bodyMedium!.copyWith(color: cs.onSurfaceVariant),
                  ),
                  const SizedBox(height: 20),
                  TextField(
                    controller: _pw,
                    obscureText: true,
                    autofocus: true,
                    decoration: const InputDecoration(labelText: 'Password', prefixIcon: Icon(Icons.lock_rounded)),
                    onSubmitted: (_) => app.relogin(_pw.text),
                  ),
                  if (app.reloginError != null) ...[
                    const SizedBox(height: 10),
                    Text(app.reloginError!, style: tt.bodyMedium!.copyWith(color: cs.error)),
                  ],
                  const SizedBox(height: 24),
                  Row(mainAxisAlignment: MainAxisAlignment.end, children: [
                    if (app.accounts.length > 1)
                      TextButton(onPressed: () => app.switchBy(1), child: const Text('Switch account'))
                    else
                      TextButton(onPressed: app.logout, child: const Text('Log out')),
                    const SizedBox(width: 8),
                    FilledButton(
                      style: const ButtonStyle(minimumSize: WidgetStatePropertyAll(Size(64, 48))),
                      onPressed: app.reloginBusy ? null : () => app.relogin(_pw.text),
                      child: app.reloginBusy ? const ExpressiveLoader(size: 28) : const Text('Sign in'),
                    ),
                  ]),
                ]),
              ),
            ),
          ),
        ),
      ),
    );
  }
}
