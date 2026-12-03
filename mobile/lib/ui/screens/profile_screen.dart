// Profile. Port of the webapp Profile page: account details and password change.
// Also the way into the app settings (server, theme, auto save, storage, log out).

import 'package:material_ui/material_ui.dart';

import '../../main.dart';
import '../theme.dart';
import '../widgets/brand.dart';
import '../widgets/nav_bar.dart';
import '../widgets/page.dart';
import 'settings_sheet.dart';

class ProfileScreen extends StatefulWidget {
  const ProfileScreen({super.key});

  @override
  State<ProfileScreen> createState() => _ProfileScreenState();
}

class _ProfileScreenState extends State<ProfileScreen> {
  final _old = TextEditingController(), _new = TextEditingController(), _again = TextEditingController();
  bool _busy = false, _show = false;
  String? _problem;

  @override
  void dispose() {
    _old.dispose();
    _new.dispose();
    _again.dispose();
    super.dispose();
  }

  Future<void> _change() async {
    setState(() => _problem = null);
    if (_new.text.length < 8) return setState(() => _problem = 'The new password needs at least 8 characters.');
    if (_new.text != _again.text) return setState(() => _problem = 'The two new passwords are not the same.');
    setState(() => _busy = true);
    final app = AppScope.read(context);
    final ok = await act(context, () => app.req((a) => a.post('/auth/update-password/', {'old_password': _old.text, 'new_password': _new.text})),
        done: 'Password changed');
    if (!mounted) return;
    setState(() => _busy = false);
    if (ok) {
      _old.clear();
      _new.clear();
      _again.clear();
    }
  }

  @override
  Widget build(BuildContext context) {
    final app = AppScope.of(context);
    final cs = Theme.of(context).colorScheme;
    final tt = Theme.of(context).textTheme;
    final u = app.session?.user;
    final full = '${u?.firstName ?? ''} ${u?.lastName ?? ''}'.trim();
    final name = full.isEmpty ? (u?.username ?? '') : full;
    return DrishtiPage(
      title: 'Profile',
      section: Section.you,
      slivers: [
        SliverToBoxAdapter(
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: 16),
            child: Container(
              padding: const EdgeInsets.all(20),
              decoration: BoxDecoration(color: cs.primaryContainer, borderRadius: BorderRadius.circular(Corners.xlPlus)),
              child: Row(children: [
                SizedBox.square(
                  dimension: 72,
                  child: CustomPaint(
                    painter: ShapeFill(MaterialShapes.cookie12Sided, cs.primary),
                    child: Center(
                      child: Text(name.isEmpty ? '?' : name[0].toUpperCase(),
                          style: emphasized(tt.headlineMedium!).copyWith(color: cs.onPrimary)),
                    ),
                  ),
                ),
                const SizedBox(width: 16),
                Expanded(
                  child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    Text(name, style: emphasized(tt.titleLarge!).copyWith(color: cs.onPrimaryContainer)),
                    Text('@${u?.username ?? ''}', style: tt.bodyMedium!.copyWith(color: cs.onPrimaryContainer.withValues(alpha: 0.8))),
                    const SizedBox(height: 8),
                    StatusChip(roleText(app.role), color: cs.onPrimaryContainer),
                  ]),
                ),
              ]),
            ),
          ),
        ),
        const SliverToBoxAdapter(child: SectionTitle('Change password')),
        SliverToBoxAdapter(
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: 16),
            child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
              TextField(
                controller: _old,
                obscureText: !_show,
                decoration: InputDecoration(
                  labelText: 'Current password',
                  prefixIcon: const Icon(Icons.lock_rounded),
                  suffixIcon: IconButton(
                    tooltip: _show ? 'Hide passwords' : 'Show passwords',
                    onPressed: () => setState(() => _show = !_show),
                    icon: Icon(_show ? Icons.visibility_off_rounded : Icons.visibility_rounded),
                  ),
                ),
              ),
              const SizedBox(height: 10),
              TextField(controller: _new, obscureText: !_show, decoration: const InputDecoration(labelText: 'New password', prefixIcon: Icon(Icons.key_rounded))),
              const SizedBox(height: 10),
              TextField(
                controller: _again,
                obscureText: !_show,
                onSubmitted: (_) => _change(),
                decoration: const InputDecoration(labelText: 'New password again', prefixIcon: Icon(Icons.key_rounded)),
              ),
              AnimatedSize(
                duration: motion(context, Motion.spatialMs),
                curve: Motion.spatial,
                child: _problem == null
                    ? const SizedBox(width: double.infinity)
                    : Padding(padding: const EdgeInsets.only(top: 10), child: Text(_problem!, style: tt.bodyMedium!.copyWith(color: cs.error))),
              ),
              const SizedBox(height: 14),
              FilledButton(
                onPressed: _busy ? null : _change,
                child: _busy ? const ExpressiveLoader(size: 28) : const Text('Change password'),
              ),
            ]),
          ),
        ),
        const SliverToBoxAdapter(child: SectionTitle('App')),
        SliverToBoxAdapter(
          child: Grouped(children: [
            ListTile(
              leading: const Icon(Icons.settings_rounded),
              title: const Text('Settings'),
              subtitle: const Text('Server, theme, auto save, storage, log out'),
              trailing: const Icon(Icons.chevron_right_rounded),
              onTap: () => showSettingsSheet(context),
            ),
            ListTile(
              leading: const Icon(Icons.dns_rounded),
              title: const Text('Server'),
              subtitle: Text(app.session?.server ?? ''),
              trailing: SyncPill(online: app.online, pending: app.pendingCount),
            ),
          ]),
        ),
      ],
    );
  }
}
