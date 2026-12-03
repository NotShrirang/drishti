// Users. Port of the webapp Users page: role counts, annotator progress and speed,
// every user with QA stats, add and edit.

import 'package:material_ui/material_ui.dart';

import '../../data/api.dart';
import '../../main.dart';
import '../theme.dart';
import '../widgets/brand.dart';
import '../widgets/page.dart';
import 'shell.dart';

const _roles = ['super_admin', 'ml_engineer', 'data_admin', 'data_annotator'];

/// Add user form, or edit [user]. True when saved. Also opened from search.
Future<bool?> showUserForm(BuildContext context, [J? user]) => showModalBottomSheet<bool>(
      context: context,
      isScrollControlled: true,
      useSafeArea: true,
      useRootNavigator: true, // covers the bottom bar
      builder: (_) => AppScope(state: AppScope.read(context), child: GlassSheet(child: _UserForm(user: user))),
    );

class UsersScreen extends StatefulWidget {
  const UsersScreen({super.key});

  @override
  State<UsersScreen> createState() => _UsersScreenState();
}

class _UsersScreenState extends State<UsersScreen> with Loads {
  @override
  String get path => '/users/';

  List<J>? _annotators;
  String? _role;
  bool _speeds = false;

  @override
  Future<void> load() async {
    await super.load();
    if (!mounted) return;
    try {
      final (d, _) = await AppScope.read(context).fetch('/users/annotators/');
      if (mounted) setState(() => _annotators = listOf(d));
    } catch (_) {
      if (mounted) setState(() => _annotators ??= const []);
    }
  }

  Future<void> _edit([J? u]) async {
    if (await showUserForm(context, u) == true) load();
  }

  @override
  Widget build(BuildContext context) {
    final app = AppScope.of(context);
    final cs = Theme.of(context).colorScheme;
    final tt = Theme.of(context).textTheme;
    final users = listOf(data);
    final shown = _role == null ? users : users.where((u) => u.s('role') == _role).toList();
    final ann = _annotators ?? const <J>[];
    int count(String r) => users.where((u) => u.s('role') == r).length;

    return DrishtiPage(
      title: 'Users',
      subtitle: data == null ? null : '${users.length} people',
      onRefresh: load,
      actions: const [SearchBtn(), ProfileAvatar()],
      fab: app.isAdmin ? FloatingActionButton.extended(onPressed: () => _edit(), icon: const Icon(Icons.person_add_rounded), label: const Text('Add user')) : null,
      slivers: [
        if (fromCache) const SliverToBoxAdapter(child: OfflineNote()),
        if (loading)
          loadingSliver()
        else if (error != null)
          messageSliver(Message.error(error!, onRetry: load))
        else ...[
          SliverToBoxAdapter(
            child: StatGrid(tiles: [
              StatTile(label: 'Super admins', value: count('super_admin'), icon: Icons.shield_rounded, tone: cs.error),
              StatTile(label: 'ML engineers', value: count('ml_engineer'), icon: Icons.psychology_rounded, tone: cs.tertiary),
              StatTile(label: 'Data admins', value: count('data_admin'), icon: Icons.admin_panel_settings_rounded, tone: cs.secondary),
              StatTile(label: 'Annotators', value: count('data_annotator'), icon: Icons.draw_rounded, tone: cs.primary),
            ]),
          ),
          if (ann.isNotEmpty) ...[
            SliverToBoxAdapter(
              child: SectionTitle('Annotator progress',
                  trailing: app.isAdmin
                      ? FilterChip(
                          label: const Text('Speed'),
                          avatar: const Icon(Icons.speed_rounded, size: 18),
                          selected: _speeds,
                          showCheckmark: false,
                          onSelected: (v) => setState(() => _speeds = v),
                        )
                      : null),
            ),
            SliverPadding(
              padding: const EdgeInsets.symmetric(horizontal: 16),
              sliver: SliverList.builder(
                itemCount: ann.length,
                itemBuilder: (_, i) => _AnnotatorRow(a: ann[i], speeds: _speeds, radius: groupRadius(i, ann.length)),
              ),
            ),
          ],
          SliverToBoxAdapter(child: SectionTitle('Everyone', trailing: Text('${shown.length}', style: tabular(tt.labelLarge!)))),
          SliverToBoxAdapter(
            child: SingleChildScrollView(
              scrollDirection: Axis.horizontal,
              padding: const EdgeInsets.fromLTRB(16, 0, 16, 10),
              child: Row(children: [
                for (final r in [null, ..._roles])
                  Padding(
                    padding: const EdgeInsets.only(right: 6),
                    child: ChoiceChip(label: Text(r == null ? 'All' : roleText(r)), selected: _role == r, onSelected: (_) => setState(() => _role = r)),
                  ),
              ]),
            ),
          ),
          SliverPadding(
            padding: const EdgeInsets.symmetric(horizontal: 16),
            sliver: SliverList.builder(
              itemCount: shown.length,
              itemBuilder: (_, i) {
                final u = shown[i];
                final name = '${u.s('first_name')} ${u.s('last_name')}'.trim();
                final rate = u.d('qa_error_rate');
                final checked = u.i('qa_annotations_validated');
                return Padding(
                  padding: const EdgeInsets.only(bottom: 2),
                  child: Material(
                    color: cs.surfaceContainerLow,
                    borderRadius: groupRadius(i, shown.length),
                    clipBehavior: Clip.antiAlias,
                    child: ListTile(
                      contentPadding: const EdgeInsets.fromLTRB(16, 6, 12, 6),
                      onTap: app.isAdmin ? () => _edit(u) : null,
                      leading: CircleAvatar(
                        backgroundColor: u.b('is_active') ? cs.primaryContainer : cs.surfaceContainerHighest,
                        child: Text((name.isEmpty ? u.s('username') : name)[0].toUpperCase()),
                      ),
                      title: Text(name.isEmpty ? u.s('username') : name, maxLines: 1, overflow: TextOverflow.ellipsis),
                      subtitle: Text(
                        [
                          '@${u.s('username')}',
                          '${groupDigits(u.i('total_annotations'))} boxes',
                          if (checked > 0) '${u.i('qa_issues_found')} issues in $checked checked',
                          if (!u.b('is_active')) 'inactive',
                        ].join(', '),
                        maxLines: 2,
                        overflow: TextOverflow.ellipsis,
                      ),
                      trailing: Column(mainAxisAlignment: MainAxisAlignment.center, crossAxisAlignment: CrossAxisAlignment.end, children: [
                        StatusChip(roleText(u.s('role')), color: _roleColor(cs, u.s('role'))),
                        if (checked > 0) ...[
                          const SizedBox(height: 4),
                          Text('${rate.toStringAsFixed(1)}% errors',
                              style: tabular(tt.labelSmall!.copyWith(color: rate < 5 ? cs.verified : (rate < 15 ? cs.inProgress : cs.error)))),
                        ],
                      ]),
                    ),
                  ),
                );
              },
            ),
          ),
        ],
      ],
    );
  }
}

Color _roleColor(ColorScheme cs, String r) => switch (r) {
      'super_admin' => cs.error,
      'ml_engineer' => cs.tertiary,
      'data_admin' => cs.secondary,
      _ => cs.primary,
    };

class _AnnotatorRow extends StatelessWidget {
  final J a;
  final bool speeds;
  final BorderRadius radius;
  const _AnnotatorRow({required this.a, required this.speeds, required this.radius});

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    final tt = Theme.of(context).textTheme;
    final u = a.o('user');
    final p = a.o('performance');
    final name = u.s('first_name').isEmpty ? u.s('username') : u.s('first_name');
    final total = a.i('total_assigned'), done = a.i('total_completed');
    final pct = total == 0 ? 0.0 : done / total;
    return Padding(
      padding: const EdgeInsets.only(bottom: 2),
      child: Material(
        color: cs.surfaceContainerLow,
        borderRadius: radius,
        child: Padding(
          padding: const EdgeInsets.all(16),
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Row(children: [
              CircleAvatar(radius: 16, backgroundColor: cs.secondaryContainer, child: Text(name[0].toUpperCase())),
              const SizedBox(width: 12),
              Expanded(child: Text(name, style: tt.titleSmall)),
              Text('$done / $total', style: tabular(tt.labelLarge!)),
            ]),
            const SizedBox(height: 10),
            ProgressBar(value: pct, color: pct >= 0.9 ? cs.verified : (pct >= 0.5 ? cs.primary : cs.inProgress)),
            const SizedBox(height: 8),
            Text('${a.i('annotated')} annotated, ${a.i('verified')} verified, ${a.i('pending')} pending',
                style: tt.bodySmall!.copyWith(color: cs.onSurfaceVariant)),
            if (a.l('batches').isNotEmpty) ...[
              const SizedBox(height: 8),
              Wrap(spacing: 6, runSpacing: 6, children: [for (final b in a.l('batches').take(4)) StatusChip(b.s('name'), color: cs.outline)]),
            ],
            AnimatedSize(
              duration: motion(context, Motion.spatialMs),
              curve: Motion.spatial,
              child: !speeds
                  ? const SizedBox(width: double.infinity)
                  : Padding(
                      padding: const EdgeInsets.only(top: 12),
                      child: Wrap(spacing: 18, runSpacing: 8, children: [
                        _Metric('Per image', duration(p.d('avg_seconds_per_frame'))),
                        _Metric('Per box', duration(p.d('avg_seconds_per_box'))),
                        _Metric('Boxes a minute', p.d('avg_boxes_per_second') <= 0 ? 'N/A' : (p.d('avg_boxes_per_second') * 60).toStringAsFixed(1)),
                        _Metric('Boxes drawn', groupDigits(p.i('total_boxes_created'))),
                        _Metric('Time spent', duration(p.d('total_time_spent_seconds'))),
                      ]),
                    ),
            ),
          ]),
        ),
      ),
    );
  }
}

class _Metric extends StatelessWidget {
  final String label, value;
  const _Metric(this.label, this.value);

  @override
  Widget build(BuildContext context) {
    final tt = Theme.of(context).textTheme;
    return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      Text(value, style: tabular(emphasized(tt.titleMedium!))),
      Text(label, style: tt.labelSmall!.copyWith(color: Theme.of(context).colorScheme.onSurfaceVariant)),
    ]);
  }
}

/// Add a user (POST /users/) or edit one (PATCH /users/{id}/).
class _UserForm extends StatefulWidget {
  final J? user;
  const _UserForm({this.user});

  @override
  State<_UserForm> createState() => _UserFormState();
}

class _UserFormState extends State<_UserForm> {
  late final _first = TextEditingController(text: widget.user?.s('first_name') ?? '');
  late final _last = TextEditingController(text: widget.user?.s('last_name') ?? '');
  late final _username = TextEditingController(text: widget.user?.s('username') ?? '');
  late final _email = TextEditingController(text: widget.user?.s('email') ?? '');
  final _pw = TextEditingController();
  late String _role = widget.user?.s('role') ?? 'data_annotator';
  late bool _active = widget.user?.b('is_active') ?? true;
  bool _busy = false;

  bool get _edit => widget.user != null;

  Future<void> _save() async {
    final app = AppScope.read(context);
    if (_username.text.trim().isEmpty) return app.showToast('Enter a username.', error: true);
    if (!_edit && _pw.text.length < 6) return app.showToast('The password needs at least 6 characters.', error: true);
    setState(() => _busy = true);
    final body = {
      'username': _username.text.trim(),
      'email': _email.text.trim(),
      'first_name': _first.text.trim(),
      'last_name': _last.text.trim(),
      'role': _role,
      if (_edit) 'is_active': _active,
      if (!_edit) 'password': _pw.text,
    };
    final ok = await act(
      context,
      () => app.req((a) => _edit ? a.patch('/users/${widget.user!.i('id')}/', body) : a.post('/users/', body)),
      done: _edit ? 'User saved' : 'User added',
    );
    if (!mounted) return;
    if (ok) {
      Navigator.pop(context, true);
    } else {
      setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final tt = Theme.of(context).textTheme;
    return Padding(
      padding: EdgeInsets.only(bottom: MediaQuery.viewInsetsOf(context).bottom),
      child: SingleChildScrollView(
        padding: const EdgeInsets.fromLTRB(24, 0, 24, 24),
        child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Text(_edit ? 'Edit user' : 'Add user', style: tt.headlineSmall),
          const SizedBox(height: 16),
          Row(children: [
            Expanded(child: TextField(controller: _first, decoration: const InputDecoration(labelText: 'First name'))),
            const SizedBox(width: 10),
            Expanded(child: TextField(controller: _last, decoration: const InputDecoration(labelText: 'Last name'))),
          ]),
          const SizedBox(height: 12),
          TextField(controller: _username, autocorrect: false, decoration: const InputDecoration(labelText: 'Username', prefixIcon: Icon(Icons.alternate_email_rounded))),
          const SizedBox(height: 12),
          TextField(controller: _email, keyboardType: TextInputType.emailAddress, decoration: const InputDecoration(labelText: 'Email (optional)', prefixIcon: Icon(Icons.mail_rounded))),
          if (!_edit) ...[
            const SizedBox(height: 12),
            TextField(controller: _pw, obscureText: true, decoration: const InputDecoration(labelText: 'Password (6 or more characters)', prefixIcon: Icon(Icons.lock_rounded))),
          ],
          const SizedBox(height: 16),
          Text('Role', style: tt.titleSmall),
          const SizedBox(height: 8),
          Wrap(spacing: 8, runSpacing: 8, children: [
            for (final r in _roles) ChoiceChip(label: Text(roleText(r)), selected: _role == r, onSelected: (_) => setState(() => _role = r)),
          ]),
          if (_edit)
            SwitchListTile(
              contentPadding: EdgeInsets.zero,
              value: _active,
              onChanged: (v) => setState(() => _active = v),
              title: const Text('Can sign in'),
              subtitle: const Text('Turn off to block this account without deleting it.'),
            ),
          const SizedBox(height: 20),
          FilledButton(onPressed: _busy ? null : _save, child: _busy ? const ExpressiveLoader(size: 28) : Text(_edit ? 'Save' : 'Add user')),
        ]),
      ),
    );
  }
}
