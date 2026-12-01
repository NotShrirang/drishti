import 'dart:async';

import 'package:material_ui/material_ui.dart';

import '../../app_state.dart';
import '../../main.dart';
import '../theme.dart';
import 'brand.dart';

/// Snackbar-style messages. They rise on a spring and leave on their own.
/// Errors stay longer and use the error colours.
class ToastLayer extends StatefulWidget {
  const ToastLayer({super.key});

  @override
  State<ToastLayer> createState() => _ToastLayerState();
}

class _ToastLayerState extends State<ToastLayer> {
  Toast? _shown;
  int _lastSeq = 0;
  Timer? _timer;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    final t = AppScope.of(context).toast;
    if (t != null && t.seq != _lastSeq) {
      _lastSeq = t.seq;
      _shown = t;
      _timer?.cancel();
      _timer = Timer(Duration(seconds: t.error ? 7 : 3), () {
        if (mounted) setState(() => _shown = null);
      });
    }
  }

  @override
  void dispose() {
    _timer?.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final app = AppScope.of(context);
    final t = _shown;
    final cs = Theme.of(context).colorScheme;
    final tt = Theme.of(context).textTheme;
    // Sit above the bottom controls: the floating toolbar on annotate, the FAB on the list.
    final size = MediaQuery.sizeOf(context);
    final land = size.width > size.height;
    final lift = switch (app.screen) {
      Screen.annotate => land ? 16.0 : 172.0,
      Screen.images => 96.0,
      _ => 16.0,
    };
    // Keep toasts readable on wide screens instead of stretching edge to edge.
    final side = ((size.width - 560) / 2).clamp(16.0, double.infinity);
    final (Color bg, Color fg) = t?.error == true ? (cs.errorContainer, cs.onErrorContainer) : (cs.inverseSurface, cs.onInverseSurface);
    return Positioned(
      left: side,
      right: side,
      bottom: MediaQuery.paddingOf(context).bottom + lift,
      child: IgnorePointer(
        ignoring: t == null,
        child: AnimatedSwitcher(
          duration: motion(context, Motion.spatialMs),
          reverseDuration: motion(context, 200),
          switchInCurve: Motion.spatial,
          transitionBuilder: (c, a) => FadeTransition(
            opacity: a.drive(Tween(begin: 0.0, end: 1.0).chain(CurveTween(curve: const Interval(0, 0.6)))),
            child: ScaleTransition(
              scale: Tween(begin: 0.9, end: 1.0).animate(a),
              alignment: Alignment.bottomCenter,
              child: SlideTransition(position: Tween(begin: const Offset(0, 0.6), end: Offset.zero).animate(a), child: c),
            ),
          ),
          child: t == null
              ? const SizedBox.shrink()
              : GestureDetector(
                  key: ValueKey(t.seq),
                  onTap: () => setState(() => _shown = null),
                  child: Glass(
                    color: bg,
                    tint: 0.88,
                    radius: BorderRadius.circular(Corners.l),
                    shadow: [BoxShadow(color: Colors.black.withValues(alpha: 0.18), blurRadius: 16, offset: const Offset(0, 6))],
                    padding: const EdgeInsets.fromLTRB(16, 14, 16, 14),
                    child: Row(children: [
                      Icon(t.error ? Icons.error_rounded : Icons.check_circle_rounded, color: fg, size: 22),
                      const SizedBox(width: 12),
                      Expanded(child: Text(t.text, style: tt.bodyMedium!.copyWith(color: fg))),
                    ]),
                  ),
                ),
        ),
      ),
    );
  }
}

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
