// Users. Port of the webapp Users page: role counts, annotator progress and speed,
// every user with QA stats, add and edit.

import 'package:material_ui/material_ui.dart';

import '../../data/api.dart';
import '../../main.dart';
import '../theme.dart';
import '../widgets/brand.dart';
import '../widgets/page.dart';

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
      tabRoot: true,
      fab: app.isAdmin ? FloatingActionButton.extended(heroTag: null, onPressed: () => _edit(), icon: const Icon(Icons.person_add_rounded), label: const Text('Add user')) : null,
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
                      onTap: !app.isAdmin
                          ? null
                          // Admins manage annotators and themselves. Only a super admin
                          // manages other admins (the server checks this too).
                          : (app.role == 'super_admin' || u.s('role') == 'data_annotator' || u.i('id') == app.session?.user.id)
                              ? () => _edit(u)
                              : () => app.showToast('Only a super admin can change another admin.'),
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
    // Speeds per task: classifying is far faster than drawing boxes, so never mixed.
    final p = a.o('performance_by_task').o('detection');
    final c = a.o('performance_by_task').o('classification');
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
                        _Metric('Per image, boxes', p.i('total_images_annotated') == 0 ? 'N/A' : duration(p.d('avg_seconds_per_frame'))),
                        _Metric('Per image, classify', c.i('total_images_annotated') == 0 ? 'N/A' : duration(c.d('avg_seconds_per_frame'))),
                        _Metric('Per box', p.d('avg_seconds_per_box') <= 0 ? 'N/A' : duration(p.d('avg_seconds_per_box'))),
                        _Metric('Boxes a minute', p.d('avg_boxes_per_second') <= 0 ? 'N/A' : (p.d('avg_boxes_per_second') * 60).toStringAsFixed(1)),
                        _Metric('Boxes drawn', groupDigits(p.i('total_boxes_created'))),
                        _Metric('Time spent', duration(p.d('total_time_spent_seconds') + c.d('total_time_spent_seconds'))),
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
  bool _busy = false;

  bool get _edit => widget.user != null;

  /// Only a super admin can give or take a role of an existing user.
  bool get _roleLocked => _edit && AppScope.read(context).role != 'super_admin';

  bool get _isMe => _edit && widget.user!.i('id') == AppScope.read(context).session?.user.id;

  /// Deactivate: the user can't sign in any more and leaves every list. Their done work
  /// stays. Open images can go back to the pool. Only the Django admin can undo it.
  Future<void> _deactivate() async {
    final app = AppScope.read(context);
    final u = widget.user!;
    final name = u.s('username');
    int open;
    try {
      open = J.of(await app.req((a) => a.get('/users/${u.i('id')}/deactivate/'))).i('open_images');
    } catch (e) {
      app.showToast(errText(e), error: true);
      return;
    }
    if (!mounted) return;
    var release = true;
    final go = await showDialog<bool>(
      context: context,
      useRootNavigator: true,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, set) => AlertDialog(
          icon: const Icon(Icons.person_off_rounded),
          title: Text('Deactivate @$name?'),
          content: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
            const Text('They can\'t sign in any more and leave every list. Their finished work stays. '
                'Only the server\'s admin panel can make the account active again.'),
            if (open > 0)
              CheckboxListTile(
                contentPadding: EdgeInsets.zero,
                value: release,
                onChanged: (v) => set(() => release = v ?? true),
                title: Text('Unassign their $open open ${open == 1 ? 'image' : 'images'}'),
                subtitle: const Text('So someone else can annotate them.'),
              ),
          ]),
          actions: [
            TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Cancel')),
            FilledButton(
              style: FilledButton.styleFrom(
                  backgroundColor: Theme.of(ctx).colorScheme.error, foregroundColor: Theme.of(ctx).colorScheme.onError),
              onPressed: () => Navigator.pop(ctx, true),
              child: const Text('Deactivate'),
            ),
          ],
        ),
      ),
    );
    if (go != true || !mounted) return;
    setState(() => _busy = true);
    final ok = await act(
      context,
      () => app.req((a) => a.post('/users/${u.i('id')}/deactivate/', {'release_images': release})),
      done: '@$name deactivated',
    );
    if (!mounted) return;
    if (ok) {
      Navigator.pop(context, true);
    } else {
      setState(() => _busy = false);
    }
  }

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
      // Only a super admin can change a role, so the others don't send it.
      if (!_roleLocked) 'role': _role,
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
            for (final r in _roles)
              ChoiceChip(
                label: Text(roleText(r)),
                selected: _role == r,
                onSelected: _roleLocked ? null : (_) => setState(() => _role = r),
              ),
          ]),
          if (_roleLocked) ...[
            const SizedBox(height: 6),
            Text('Only a super admin can change roles.', style: tt.bodySmall),
          ],
          const SizedBox(height: 20),
          FilledButton(onPressed: _busy ? null : _save, child: _busy ? const ExpressiveLoader(size: 28) : Text(_edit ? 'Save' : 'Add user')),
          if (_edit && !_isMe) ...[
            const SizedBox(height: 8),
            TextButton.icon(
              style: TextButton.styleFrom(foregroundColor: Theme.of(context).colorScheme.error),
              onPressed: _busy ? null : _deactivate,
              icon: const Icon(Icons.person_off_rounded),
              label: const Text('Deactivate user'),
            ),
          ],
        ]),
      ),
    );
  }
}
