import 'dart:async';

import 'package:material_ui/material_ui.dart';

import '../../data/models.dart';
import '../../main.dart';
import '../theme.dart';
import 'brand.dart';

/// A note at the top of every screen while a server downtime is planned or running.
/// It opens as a card with the full text, then shrinks to a small chip after a few
/// seconds so it does not cover the screen. Tap the chip to read the text again.
class DowntimeNote extends StatefulWidget {
  final Downtime downtime;
  const DowntimeNote({super.key, required this.downtime});

  @override
  State<DowntimeNote> createState() => _DowntimeNoteState();
}

class _DowntimeNoteState extends State<DowntimeNote> {
  bool _open = true;
  Timer? _tick, _shrink;

  @override
  void initState() {
    super.initState();
    // Keeps the countdown moving.
    _tick = Timer.periodic(const Duration(seconds: 1), (_) => setState(() {}));
    _shrinkLater();
  }

  void _shrinkLater() {
    _shrink?.cancel();
    _shrink = Timer(const Duration(seconds: 12), () {
      if (mounted) setState(() => _open = false);
    });
  }

  @override
  void dispose() {
    _tick?.cancel();
    _shrink?.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final app = AppScope.of(context);
    final d = widget.downtime;
    final start = d.untilStart, end = d.untilEnd;
    // The planned end has passed and the server answers: nothing to say.
    if (end <= 0 && app.online) return const SizedBox.shrink();
    final cs = Theme.of(context).colorScheme;
    final tt = Theme.of(context).textTheme;
    final late = start <= 0 && end <= 0;
    final bg = late ? cs.errorContainer : cs.tertiaryContainer;
    final fg = late ? cs.onErrorContainer : cs.onTertiaryContainer;
    final title = start > 0
        ? 'Server maintenance in ${waitText(start)}'
        : end > 0
            ? 'Server maintenance is running'
            : 'Maintenance is taking longer than planned';
    final short = start > 0
        ? 'Maintenance in ${waitText(start)}'
        : end > 0
            ? 'Maintenance, back in ${waitText(end)}'
            : 'Maintenance running late';
    final body = start > 0
        ? 'It takes about ${d.expectedMinutes < 1 ? 1 : d.expectedMinutes} min. You can keep working. '
            'The app continues offline and sends your changes when the server is back.'
        : end > 0
            ? 'Back in about ${waitText(end)}. Keep working. Your changes are saved on this phone and sent when the server is back.'
            : 'Keep working. Your changes are saved on this phone and sent when the server is back.';
    return Positioned(
      left: 0,
      right: 0,
      top: 0,
      child: SafeArea(
        bottom: false,
        child: Align(
          alignment: Alignment.topCenter,
          child: Padding(
            padding: const EdgeInsets.fromLTRB(12, 6, 12, 0),
            child: Material(
              color: bg,
              elevation: 3,
              borderRadius: BorderRadius.circular(_open ? 20 : 18),
              clipBehavior: Clip.antiAlias,
              child: InkWell(
                onTap: () {
                  setState(() => _open = !_open);
                  if (_open) _shrinkLater();
                },
                child: AnimatedSize(
                  duration: motion(context, Motion.effectsMs),
                  alignment: Alignment.topCenter,
                  child: _open
                      ? ConstrainedBox(
                          constraints: const BoxConstraints(maxWidth: 520),
                          child: Padding(
                            padding: const EdgeInsets.fromLTRB(16, 12, 16, 14),
                            child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
                              Row(children: [
                                Icon(Icons.schedule_rounded, size: 20, color: fg),
                                const SizedBox(width: 8),
                                Expanded(child: Text(title, style: tabular(tt.titleSmall!.copyWith(color: fg)))),
                              ]),
                              const SizedBox(height: 6),
                              Text(body, style: tt.bodyMedium!.copyWith(color: fg)),
                              if (d.notes.isNotEmpty) ...[
                                const SizedBox(height: 8),
                                Text('What is new', style: tt.labelLarge!.copyWith(color: fg)),
                                const SizedBox(height: 2),
                                Text(d.notes, style: tt.bodyMedium!.copyWith(color: fg), maxLines: 8, overflow: TextOverflow.ellipsis),
                              ],
                            ]),
                          ),
                        )
                      : Padding(
                          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 7),
                          child: Row(mainAxisSize: MainAxisSize.min, children: [
                            Icon(Icons.schedule_rounded, size: 16, color: fg),
                            const SizedBox(width: 6),
                            Text(short, style: tabular(tt.labelMedium!.copyWith(color: fg))),
                          ]),
                        ),
                ),
              ),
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
