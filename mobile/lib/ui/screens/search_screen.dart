// Search across the app, laid out like Android's Settings search: one field at the top,
// results grouped by kind, each with an icon, the match in bold and the path to it
// underneath. It finds pages, actions, settings, batches, users and models. Text search
// only, with a mic button that fills the field from the phone's own voice typing.

import 'dart:async';

import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';

import '../../data/api.dart';
import '../../main.dart';
import '../../nav.dart';
import '../theme.dart';
import '../widgets/brand.dart';
import '../widgets/nav_bar.dart';
import '../widgets/page.dart';
import 'analytics_screen.dart';
import 'assign_work_sheet.dart';
import 'batch_actions.dart' show personName;
import 'batch_detail_screen.dart';
import 'create_batch_screen.dart';
import 'models_screen.dart';
import 'profile_screen.dart';
import 'settings_sheet.dart';
import 'shell.dart';
import 'trash_screen.dart';
import 'users_screen.dart';

/// Open search above everything, covering the bottom bar. [voice] starts speech input
/// right away (the mic in the top bar).
Future<void> openSearch({bool voice = false}) => push(SearchScreen(voice: voice), root: true);

/// What you searched for in this session, newest first. Kept in memory only.
final List<String> _recent = [];

class _Hit {
  final String group, title, path;
  final IconData icon;
  final List<String> words;
  final void Function(BuildContext context) open;
  const _Hit(this.group, this.title, this.path, this.icon, this.open, {this.words = const []});
}

/// The order of the groups in the results.
const _groups = ['Actions', 'Pages', 'Settings', 'Batches', 'Users', 'Models'];

class SearchScreen extends StatefulWidget {
  final bool voice;
  const SearchScreen({super.key, this.voice = false});

  @override
  State<SearchScreen> createState() => _SearchScreenState();
}

class _SearchScreenState extends State<SearchScreen> {
  final _q = TextEditingController();
  final _focus = FocusNode();
  List<J> _batches = const [], _users = const [], _models = const [];
  bool _loading = true;

  @override
  void initState() {
    super.initState();
    _q.addListener(() => setState(() {}));
    _loadData();
    if (widget.voice) WidgetsBinding.instance.addPostFrameCallback((_) => _listen());
  }

  @override
  void dispose() {
    _q.dispose();
    _focus.dispose();
    super.dispose();
  }

  /// Batches, users and models, from the server or the copy saved on the phone.
  Future<void> _loadData() async {
    final app = AppScope.read(context);
    Future<List<J>> get(String path) => app.fetch(path).then((v) => listOf(v.$1)).catchError((_) => const <J>[]);
    final r = await Future.wait([
      get('/batches/'),
      if (app.isAdmin) get('/users/') else Future.value(const <J>[]),
      if (app.isAdmin) get('/yolo-models/') else Future.value(const <J>[]),
    ]);
    if (!mounted) return;
    setState(() {
      _batches = r[0];
      _users = r[1];
      _models = r[2];
      _loading = false;
    });
  }

  Future<void> _listen() async {
    final app = AppScope.read(context);
    try {
      final text = await const MethodChannel('drishti/device').invokeMethod<String>('listen', {'prompt': 'Search Drishti'});
      if (text == null || !mounted) return;
      _q.text = text;
      _q.selection = TextSelection.collapsed(offset: text.length);
    } on PlatformException catch (e) {
      app.showToast(e.message ?? 'Voice typing did not work.', error: true);
    } on MissingPluginException {
      app.showToast('Voice typing works on Android only.', error: true);
    }
  }

  /// Leave search, then run the result in the visible tab.
  void _open(_Hit h) {
    final q = _q.text.trim();
    if (q.isNotEmpty) {
      _recent
        ..remove(q)
        ..insert(0, q);
      if (_recent.length > 6) _recent.removeLast();
    }
    Navigator.pop(context);
    h.open(navKey.currentContext!);
  }

  List<_Hit> _all() {
    final app = AppScope.read(context);
    final admin = app.isAdmin;
    void tab(int i) => openSection(i);
    void sheet(BuildContext c) => showSettingsSheet(c);
    String onOff(bool v) => v ? 'On' : 'Off';
    final theme = switch (app.cfg.theme) { 'light' => 'Light', 'dark' => 'Dark', _ => 'Follows the phone' };

    return [
      // ----- actions -----
      if (admin) ...[
        _Hit('Actions', 'New batch', 'Batches › New batch', Icons.add_rounded, (_) => push(const CreateBatchScreen()),
            words: ['create', 'add', 'upload', 'zip', 'video', 'drive']),
        _Hit('Actions', 'Import data from Cloudflare R2 bucket', 'Batches › New batch › Cloudflare R2', Icons.cloud_download_rounded,
            (_) => push(const CreateBatchScreen(kind: 'r2')),
            words: ['r2', 'bucket', 'cloud', 'import', 's3', 'videos']),
        _Hit('Actions', 'Assign images', 'My Work › Assign work', Icons.person_add_rounded, (c) => showAssignWorkSheet(c),
            words: ['assign', 'share', 'split', 'smart', 'give']),
        _Hit('Actions', 'Reassign images', 'My Work › Assign work', Icons.swap_horiz_rounded, (c) => showAssignWorkSheet(c, reassign: true),
            words: ['move', 'transfer', 'reassign']),
        _Hit('Actions', 'Add user', 'Users › Add user', Icons.person_add_alt_1_rounded, (c) => showUserForm(c),
            words: ['new', 'create', 'account', 'annotator', 'member']),
        _Hit('Actions', 'Upload model', 'Models › Upload model', Icons.upload_rounded, (_) => push(const ModelsScreen()),
            words: ['yolo', 'onnx', 'pt', 'weights', 'model']),
      ],
      _Hit('Actions', 'Change password', 'Profile › Change password', Icons.key_rounded, (_) => push(const ProfileScreen()),
          words: ['password', 'security', 'login']),

      // ----- pages -----
      _Hit('Pages', 'Home', 'Dashboard', Icons.home_rounded, (_) => tab(Section.home), words: ['dashboard', 'today', 'summary']),
      _Hit('Pages', 'Projects', 'All projects and their batches', Icons.folder_copy_rounded, (_) => tab(Section.batches),
          words: ['batches', 'images', 'datasets']),
      _Hit('Pages', 'My Work', 'Images assigned to you', Icons.assignment_rounded, (_) => openMyWork(app.role),
          words: ['assigned', 'tasks', 'annotate', 'download', 'offline']),
      if (Section.main(app.role) == 'review')
        _Hit('Pages', 'Review', 'Images waiting to be checked', Icons.fact_check_rounded, (_) => tab(Section.work),
            words: ['verify', 'check', 'flagged', 'tickets', 'queue']),
      if (Section.main(app.role) == 'training')
        _Hit('Pages', 'Training', 'Train models', Icons.model_training_rounded, (_) => tab(Section.work),
            words: ['train', 'model', 'runs', 'jobs', 'map']),
      if (admin) _Hit('Pages', 'Users', 'Team and speed', Icons.group_rounded, (_) => tab(Section.users), words: ['people', 'team', 'annotators']),
      if (admin) _Hit('Pages', 'Models', 'Models for auto boxes', Icons.psychology_rounded, (_) => push(const ModelsScreen()), words: ['yolo', 'onnx']),
      if (app.canSeeAnalytics)
        _Hit('Pages', 'Analytics', 'Trends and quality', Icons.insights_rounded, (_) => push(const AnalyticsScreen()),
            words: ['charts', 'stats', 'quality', 'trends']),
      if (admin) _Hit('Pages', 'Trash', 'Deleted images', Icons.delete_rounded, (_) => push(const TrashScreen()), words: ['deleted', 'restore', 'bin']),
      _Hit('Pages', 'Profile', 'Your account', Icons.person_rounded, (_) => push(const ProfileScreen()), words: ['account', 'me', 'you']),

      // ----- settings -----
      _Hit('Settings', 'Theme', 'Settings › Theme › $theme', Icons.palette_rounded, sheet, words: ['dark', 'light', 'mode', 'colour', 'color', 'night']),
      _Hit('Settings', 'Dark theme', 'Settings › Theme', Icons.dark_mode_rounded, (_) {
        app.setTheme('dark');
        app.showToast('Dark theme on');
      }, words: ['night', 'black']),
      _Hit('Settings', 'Light theme', 'Settings › Theme', Icons.light_mode_rounded, (_) {
        app.setTheme('light');
        app.showToast('Light theme on');
      }, words: ['day', 'white']),
      _Hit('Settings', 'Auto save', 'Settings › Auto save › ${onOff(app.cfg.autoSave)}', Icons.save_rounded, (_) {
        app.setAutoSave(!app.cfg.autoSave);
        app.showToast(app.cfg.autoSave ? 'Auto save on' : 'Auto save off');
      }, words: ['autosave', 'save']),
      _Hit('Settings', 'Server address', 'Settings › Server › ${app.session?.server ?? ''}', Icons.dns_rounded, sheet,
          words: ['url', 'ip', 'host', 'backend', 'connect']),
      _Hit('Settings', 'Downloaded images', 'Settings › Storage', Icons.sd_storage_rounded, sheet,
          words: ['storage', 'cache', 'space', 'offline', 'remove', 'clear']),
      _Hit('Settings', 'Log out', 'Settings › Log out', Icons.logout_rounded, sheet, words: ['sign out', 'logout', 'exit']),

      // ----- data -----
      for (final b in _batches)
        _Hit('Batches', b.s('name'), 'Batches › ${batchStatus(Theme.of(context).colorScheme, b.s('status')).$1}, ${groupDigits(b.i('total_images'))} images',
            Icons.folder_rounded, (_) => push(BatchDetailScreen(batchId: b.i('id'), name: b.s('name'))),
            words: [b.s('status')]),
      for (final u in _users)
        _Hit('Users', personName(u), 'Users › ${roleText(u.s('role'))}, @${u.s('username')}', Icons.person_rounded, (c) => showUserForm(c, u),
            words: [u.s('username'), u.s('email'), roleText(u.s('role'))]),
      for (final m in _models)
        _Hit('Models', m.s('name'), 'Models › v${m.s('version')}, .${m.s('model_type')}, ${m.b('is_active') ? 'on' : 'off'}',
            Icons.psychology_rounded, (_) => push(const ModelsScreen()),
            words: [m.s('model_type'), m.s('file_name')]),
    ];
  }

  /// Higher is better, 0 is no match. Title matches beat keyword matches.
  static int _score(_Hit h, String q) {
    final t = h.title.toLowerCase();
    if (t == q) return 120;
    if (t.startsWith(q)) return 100;
    if (t.split(RegExp(r'[\s_\-.]+')).any((w) => w.startsWith(q))) return 85;
    if (t.contains(q)) return 70;
    final words = h.words.map((w) => w.toLowerCase());
    if (words.any((w) => w.startsWith(q))) return 55;
    if (words.any((w) => w.contains(q))) return 40;
    // Several words: each one has to show up somewhere.
    final parts = q.split(RegExp(r'\s+')).where((p) => p.isNotEmpty).toList();
    if (parts.length > 1) {
      final hay = '$t ${h.path.toLowerCase()} ${words.join(' ')}';
      if (parts.every(hay.contains)) return 30;
    }
    return 0;
  }

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    final tt = Theme.of(context).textTheme;
    final top = MediaQuery.paddingOf(context).top;
    final q = _q.text.trim().toLowerCase();

    final groups = <String, List<_Hit>>{};
    if (q.isNotEmpty) {
      final scored = [
        for (final h in _all())
          if (_score(h, q) case final s when s > 0) (h, s),
      ]..sort((a, b) => b.$2 != a.$2 ? b.$2 - a.$2 : a.$1.title.length - b.$1.title.length);
      for (final (h, _) in scored) {
        final g = groups.putIfAbsent(h.group, () => []);
        if (g.length < 8) g.add(h);
      }
    }
    final order = _groups.where(groups.containsKey).toList()
      // The group with the best match first, the rest in the usual order.
      ..sort((a, b) {
        final s = _score(groups[b]!.first, q).compareTo(_score(groups[a]!.first, q));
        return s != 0 ? s : _groups.indexOf(a).compareTo(_groups.indexOf(b));
      });

    return Scaffold(
      backgroundColor: cs.surface,
      body: Column(children: [
        // ----- the search field -----
        Padding(
          padding: EdgeInsets.fromLTRB(12, top + 8, 12, 8),
          child: Container(
            height: 56,
            decoration: BoxDecoration(color: cs.surfaceContainerHigh, borderRadius: BorderRadius.circular(28)),
            child: Row(children: [
              const SizedBox(width: 4),
              IconButton(tooltip: 'Back', icon: const Icon(Icons.arrow_back_rounded), onPressed: () => Navigator.pop(context)),
              Expanded(
                child: TextField(
                  controller: _q,
                  focusNode: _focus,
                  autofocus: true,
                  textInputAction: TextInputAction.search,
                  style: tt.bodyLarge,
                  decoration: const InputDecoration(
                    hintText: 'Search Drishti',
                    border: InputBorder.none,
                    enabledBorder: InputBorder.none,
                    focusedBorder: InputBorder.none,
                    filled: false,
                    isCollapsed: true,
                  ),
                  onSubmitted: (_) {
                    final first = order.isEmpty ? null : groups[order.first]!.first;
                    if (first != null) _open(first);
                  },
                ),
              ),
              AnimatedSwitcher(
                duration: motion(context, Motion.fastMs),
                transitionBuilder: (c, a) => ScaleTransition(scale: a, child: c),
                child: _q.text.isEmpty
                    ? IconButton(key: const ValueKey('mic'), tooltip: 'Search by voice', icon: const Icon(Icons.mic_rounded), onPressed: _listen)
                    : IconButton(
                        key: const ValueKey('clear'),
                        tooltip: 'Clear',
                        icon: const Icon(Icons.close_rounded),
                        onPressed: () {
                          _q.clear();
                          _focus.requestFocus();
                        },
                      ),
              ),
              const SizedBox(width: 4),
            ]),
          ),
        ),
        AnimatedOpacity(
          opacity: _loading && q.isNotEmpty ? 1 : 0,
          duration: motion(context, Motion.effectsMs),
          child: const LinearProgressIndicator(minHeight: 2),
        ),
        // ----- results -----
        Expanded(
          child: q.isEmpty
              ? _Start(recent: _recent, onPick: (s) {
                  _q.text = s;
                  _q.selection = TextSelection.collapsed(offset: s.length);
                })
              : order.isEmpty
                  ? ListView(children: [
                      Message(
                        icon: Icons.search_off_rounded,
                        title: 'Nothing matches "${_q.text.trim()}"',
                        body: _loading
                            ? 'Still loading batches and people. Results may show up in a moment.'
                            : 'Try a batch name, a person, or a word like theme, password or assign.',
                      ),
                    ])
                  : ListView(
                      keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag,
                      padding: EdgeInsets.only(bottom: 24 + MediaQuery.paddingOf(context).bottom),
                      children: [
                        for (final g in order) ...[
                          Padding(
                            padding: const EdgeInsets.fromLTRB(28, 18, 24, 8),
                            child: Text(g, style: tt.titleSmall!.copyWith(color: cs.primary)),
                          ),
                          for (var i = 0; i < groups[g]!.length; i++)
                            _Row(hit: groups[g]![i], q: q, radius: groupRadius(i, groups[g]!.length), onTap: () => _open(groups[g]![i])),
                        ],
                      ],
                    ),
        ),
      ]),
    );
  }
}

/// One result: icon, title with the match in bold, and the path under it.
class _Row extends StatelessWidget {
  final _Hit hit;
  final String q;
  final BorderRadius radius;
  final VoidCallback onTap;
  const _Row({required this.hit, required this.q, required this.radius, required this.onTap});

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    final tt = Theme.of(context).textTheme;
    final t = hit.title;
    final at = t.toLowerCase().indexOf(q);
    final base = tt.bodyLarge!.copyWith(color: cs.onSurface);
    final title = at < 0
        ? TextSpan(text: t, style: base)
        : TextSpan(style: base, children: [
            TextSpan(text: t.substring(0, at)),
            TextSpan(text: t.substring(at, at + q.length), style: emphasized(base, weight: 750).copyWith(color: cs.primary)),
            TextSpan(text: t.substring(at + q.length)),
          ]);
    return Padding(
      padding: const EdgeInsets.fromLTRB(16, 0, 16, 2),
      child: Material(
        color: cs.surfaceContainerLow,
        borderRadius: radius,
        clipBehavior: Clip.antiAlias,
        child: InkWell(
          onTap: onTap,
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 14),
            child: Row(children: [
              CircleAvatar(
                radius: 20,
                backgroundColor: cs.secondaryContainer,
                child: Icon(hit.icon, size: 22, color: cs.onSecondaryContainer),
              ),
              const SizedBox(width: 16),
              Expanded(
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text.rich(title, maxLines: 2, overflow: TextOverflow.ellipsis),
                  const SizedBox(height: 2),
                  Text(hit.path, style: tt.bodyMedium!.copyWith(color: cs.onSurfaceVariant), maxLines: 1, overflow: TextOverflow.ellipsis),
                ]),
              ),
            ]),
          ),
        ),
      ),
    );
  }
}

/// Before you type: your recent searches, or a short hint.
class _Start extends StatelessWidget {
  final List<String> recent;
  final ValueChanged<String> onPick;
  const _Start({required this.recent, required this.onPick});

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    final tt = Theme.of(context).textTheme;
    if (recent.isEmpty) {
      return ListView(children: const [
        Message(
          icon: Icons.manage_search_rounded,
          title: 'Search the whole app',
          body: 'Batches, people, models, settings and actions. Tap the mic to say it instead.',
        ),
      ]);
    }
    return ListView(children: [
      Padding(
        padding: const EdgeInsets.fromLTRB(28, 18, 24, 8),
        child: Text('Recent', style: tt.titleSmall!.copyWith(color: cs.primary)),
      ),
      for (final r in recent)
        ListTile(
          contentPadding: const EdgeInsets.symmetric(horizontal: 28),
          leading: Icon(Icons.history_rounded, color: cs.onSurfaceVariant),
          title: Text(r),
          trailing: Icon(Icons.north_west_rounded, size: 20, color: cs.onSurfaceVariant),
          onTap: () => onPick(r),
        ),
    ]);
  }
}
