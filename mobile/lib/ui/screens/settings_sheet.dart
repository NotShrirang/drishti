import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';

import '../../app_state.dart';
import '../../data/api.dart';
import '../../data/backend.dart';
import '../../main.dart';
import '../theme.dart';
import '../widgets/brand.dart';

Future<void> showSettingsSheet(BuildContext context) {
  final app = AppScope.read(context);
  app.refreshCacheSize();
  return showModalBottomSheet(
    context: context,
    isScrollControlled: true,
    useSafeArea: true,
    useRootNavigator: true, // covers the bottom bar
    builder: (_) => AppScope(state: app, child: const GlassSheet(child: _SettingsSheet())),
  );
}

class _SettingsSheet extends StatefulWidget {
  const _SettingsSheet();

  @override
  State<_SettingsSheet> createState() => _SettingsSheetState();
}

class _SettingsSheetState extends State<_SettingsSheet> {
  late final TextEditingController _server = TextEditingController(text: AppScope.read(context).session?.server ?? '');
  bool _checking = false;
  String? _serverMsg;
  bool _offerForce = false;

  @override
  void dispose() {
    _server.dispose();
    super.dispose();
  }

  Future<void> _applyServer(AppState app, {bool force = false}) async {
    FocusScope.of(context).unfocus();
    setState(() {
      _checking = true;
      _serverMsg = null;
      _offerForce = false;
    });
    final r = await app.changeServer(_server.text, force: force);
    if (!mounted) return;
    setState(() {
      _checking = false;
      if (r == 'unreachable') {
        _serverMsg = 'Could not reach ${normalizeBaseUrl(_server.text)}. Use it anyway? The app will keep trying.';
        _offerForce = true;
      } else {
        _serverMsg = r;
      }
      if (r == null) _server.text = app.session?.server ?? _server.text;
    });
  }

  Future<bool> _confirm(String title, String body, String action, {bool danger = false}) async {
    final cs = Theme.of(context).colorScheme;
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text(title),
        content: Text(body),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Cancel')),
          FilledButton(
            style: danger
                ? FilledButton.styleFrom(backgroundColor: cs.error, foregroundColor: cs.onError, minimumSize: const Size(64, 44))
                : FilledButton.styleFrom(minimumSize: const Size(64, 44)),
            onPressed: () => Navigator.pop(ctx, true),
            child: Text(action),
          ),
        ],
      ),
    );
    return ok ?? false;
  }

  @override
  Widget build(BuildContext context) {
    final app = AppScope.of(context);
    final cs = Theme.of(context).colorScheme;
    final tt = Theme.of(context).textTheme;
    final s = app.session;
    final current = s?.server ?? '';
    final changed = normalizeBaseUrl(_server.text) != current && _server.text.trim().isNotEmpty;
    final pending = app.pendingCount;
    final initial = (s?.user.shortName.isNotEmpty ?? false) ? s!.user.shortName[0].toUpperCase() : '?';

    return Padding(
      padding: EdgeInsets.only(bottom: MediaQuery.viewInsetsOf(context).bottom),
      child: SingleChildScrollView(
        padding: const EdgeInsets.fromLTRB(16, 0, 16, 24),
        child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(8, 0, 8, 20),
            child: Text('Settings', style: emphasized(tt.headlineMedium!, weight: 650)),
          ),

          // ----- account -----
          _Group(children: [
            ListTile(
              leading: CircleAvatar(
                backgroundColor: cs.primaryContainer,
                foregroundColor: cs.onPrimaryContainer,
                child: Text(initial, style: emphasized(tt.titleMedium!)),
              ),
              title: Text(s?.user.username ?? ''),
              subtitle: Text(_roleText(s?.user.role ?? '')),
              trailing: SyncPill(online: app.online, pending: pending),
            ),
          ]),
          const _Label('Server'),
          _Group(children: [
            Padding(
              padding: const EdgeInsets.all(16),
              child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                TextField(
                  controller: _server,
                  keyboardType: TextInputType.url,
                  autocorrect: false,
                  onChanged: (_) => setState(() {
                    _serverMsg = null;
                    _offerForce = false;
                  }),
                  decoration: const InputDecoration(labelText: 'Server address', prefixIcon: Icon(Icons.dns_rounded)),
                ),
                const SizedBox(height: 10),
                Text(
                  'Use this when the same server has a new address, for example office Wi-Fi versus the internet. '
                  'Your downloads and unsent work stay on the phone.',
                  style: tt.bodySmall!.copyWith(color: cs.onSurfaceVariant),
                ),
                AnimatedSize(
                  duration: motion(context, Motion.spatialMs),
                  curve: Motion.spatial,
                  child: _serverMsg == null
                      ? const SizedBox(width: double.infinity)
                      : Padding(
                          padding: const EdgeInsets.only(top: 12),
                          child: Text(_serverMsg!, style: tt.bodyMedium!.copyWith(color: cs.error)),
                        ),
                ),
                const SizedBox(height: 16),
                Row(mainAxisAlignment: MainAxisAlignment.end, children: [
                  if (_offerForce) ...[
                    TextButton(
                      onPressed: _checking ? null : () => _applyServer(app, force: true),
                      child: const Text('Use anyway'),
                    ),
                    const SizedBox(width: 8),
                  ],
                  FilledButton(
                    style: const ButtonStyle(minimumSize: WidgetStatePropertyAll(Size(64, 48))),
                    onPressed: !changed || _checking ? null : () => _applyServer(app),
                    child: _checking ? const ExpressiveLoader(size: 28) : const Text('Check and switch'),
                  ),
                ]),
              ]),
            ),
          ]),
          const _Label('Appearance'),
          _Group(children: [
            Padding(
              padding: const EdgeInsets.all(16),
              child: SegmentedButton<String>(
                showSelectedIcon: false,
                segments: const [
                  ButtonSegment(value: 'system', label: Text('System'), icon: Icon(Icons.brightness_auto_rounded)),
                  ButtonSegment(value: 'light', label: Text('Light'), icon: Icon(Icons.light_mode_rounded)),
                  ButtonSegment(value: 'dark', label: Text('Dark'), icon: Icon(Icons.dark_mode_rounded)),
                ],
                selected: {app.cfg.theme},
                onSelectionChanged: (s) => app.setTheme(s.first),
              ),
            ),
            const _AccentPicker(),
          ]),
          const _Label('Annotating'),
          _Group(children: [
            SwitchListTile(
              value: app.cfg.autoSave,
              onChanged: app.setAutoSave,
              secondary: const Icon(Icons.save_rounded),
              title: const Text('Auto save'),
              subtitle: const Text('Saves 1.5 seconds after each change. Moving to another image always saves.'),
            ),
          ]),
          const _Label('Notifications'),
          _Group(children: [
            SwitchListTile(
              value: app.cfg.phoneNotes,
              onChanged: app.setPhoneNotes,
              secondary: const Icon(Icons.notifications_rounded),
              title: const Text('Phone notifications'),
              subtitle: const Text('Shows new bell messages, like a finished model, in the notification shade. '
                  'Works while the app is open or was used in the last few minutes.'),
            ),
          ]),
          const _Label('On this phone'),
          _Group(children: [
            ListTile(
              leading: const Icon(Icons.sd_storage_rounded),
              title: Text('${formatBytes(app.cacheSize)} of downloaded images'),
              subtitle: Text(pending > 0
                  ? '$pending ${pending == 1 ? 'change' : 'changes'} waiting to send. Unsent work is never removed.'
                  : 'Unsent work is never removed.'),
            ),
            ListTile(
              leading: const Icon(Icons.delete_sweep_rounded),
              title: const Text('Remove downloads'),
              enabled: app.cacheSize > 0,
              onTap: () async {
                if (await _confirm(
                  'Remove downloads?',
                  'Images and lists saved for offline use are deleted from this phone. Unsent work stays.',
                  'Remove',
                )) {
                  app.clearCache();
                }
              },
            ),
          ]),
          const SizedBox(height: 24),
          OutlinedButton.icon(
            style: OutlinedButton.styleFrom(
              foregroundColor: cs.error,
              side: BorderSide(color: cs.error.withValues(alpha: 0.5)),
              minimumSize: const Size.fromHeight(56),
              textStyle: tt.titleMedium,
            ),
            icon: const Icon(Icons.exit_to_app_rounded),
            label: const Text('Log out'),
            onPressed: () async {
              final ok = await _confirm(
                'Log out?',
                pending > 0
                    ? '$pending ${pending == 1 ? 'change has' : 'changes have'} not been sent yet. '
                        'They stay on this phone and send after you sign in again as the same user.'
                    : 'You can sign in again any time. Downloads stay on this phone.',
                'Log out',
                danger: true,
              );
              if (ok && context.mounted) {
                Navigator.of(context).pop();
                app.logout();
              }
            },
          ),
        ]),
      ),
    );
  }
}

String _roleText(String r) => switch (r) {
      'data_annotator' => 'Annotator',
      'data_admin' => 'Data admin',
      'ml_engineer' => 'ML engineer',
      'super_admin' => 'Super admin',
      _ => r,
    };

/// The app's colour: the wallpaper's, or one of [themeAccents]. Each round swatch shows
/// the main colour that pick gives in the current light or dark mode.
class _AccentPicker extends StatelessWidget {
  const _AccentPicker();

  @override
  Widget build(BuildContext context) {
    final app = AppScope.of(context);
    final cs = Theme.of(context).colorScheme;
    final tt = Theme.of(context).textTheme;
    final b = Theme.of(context).brightness;
    final themes = Themes.of(context);
    final picked = app.cfg.accent;
    final name = picked == 'wallpaper'
        ? (themes.hasWallpaper ? 'Phone wallpaper' : 'Phone wallpaper (not on this phone, so Drishti blue)')
        : themeAccents[picked]?.$1 ?? picked;

    Widget swatch(String key, Color fill, {Widget? child}) {
      final on = key == picked;
      return Semantics(
        button: true,
        selected: on,
        label: key == 'wallpaper' ? 'Phone wallpaper' : themeAccents[key]!.$1,
        child: GestureDetector(
          onTap: () {
            HapticFeedback.selectionClick();
            app.setAccent(key);
          },
          child: AnimatedContainer(
            duration: motion(context, Motion.effectsMs),
            width: 42,
            height: 42,
            padding: const EdgeInsets.all(3),
            decoration: BoxDecoration(
              shape: BoxShape.circle,
              border: Border.all(color: on ? cs.onSurface : Colors.transparent, width: 2),
            ),
            child: DecoratedBox(
              decoration: BoxDecoration(shape: BoxShape.circle, color: fill),
              child: Center(child: on ? Icon(Icons.check_rounded, size: 20, color: onColor(fill)) : child),
            ),
          ),
        ),
      );
    }

    return Padding(
      padding: const EdgeInsets.fromLTRB(16, 14, 16, 16),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Text('Colour', style: tt.titleSmall),
        const SizedBox(height: 2),
        Text(name, style: tt.bodySmall!.copyWith(color: cs.onSurfaceVariant)),
        const SizedBox(height: 12),
        Wrap(spacing: 4, runSpacing: 8, children: [
          swatch(
            'wallpaper',
            cs.surfaceContainerHighest,
            child: Icon(Icons.wallpaper_rounded, size: 20, color: cs.onSurfaceVariant),
          ),
          for (final MapEntry(:key, :value) in themeAccents.entries)
            swatch(key, ColorScheme.fromSeed(seedColor: value.$2, brightness: b).primary),
        ]),
      ]),
    );
  }
}

class _Label extends StatelessWidget {
  final String text;
  const _Label(this.text);

  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.fromLTRB(16, 24, 16, 8),
        child: Text(text, style: Theme.of(context).textTheme.labelLarge!.copyWith(color: Theme.of(context).colorScheme.primary)),
      );
}

/// Grouped block like Android's settings: rounded outside, thin gaps between items.
class _Group extends StatelessWidget {
  final List<Widget> children;
  const _Group({required this.children});

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    const big = Radius.circular(Corners.xl), small = Radius.circular(Corners.xs);
    return Column(children: [
      for (var i = 0; i < children.length; i++)
        Padding(
          padding: EdgeInsets.only(bottom: i == children.length - 1 ? 0 : 2),
          child: Material(
            color: Device.glass ? cs.surfaceContainerHighest.withValues(alpha: 0.6) : cs.surfaceContainerHigh,
            borderRadius: BorderRadius.vertical(
              top: i == 0 ? big : small,
              bottom: i == children.length - 1 ? big : small,
            ),
            clipBehavior: Clip.antiAlias,
            child: children[i],
          ),
        ),
    ]);
  }
}
