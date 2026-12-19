// The signed-in app: a fixed bottom bar (Home, Batches, My Work, and Users for admins),
// a fixed top bar (menu, search, sync state, account) and a navigation drawer for
// everything else. Each tab has its own stack of screens and remembers where you were.
// A tab is built the first time you open it. Switching tabs slides the current page fully
// out to one side while the new one slides in from the other, in the direction of the
// tab you tapped. Both bars stay still. The top bar hides while a tab shows a screen
// opened from its first one, because that screen has its own bar with Back.
// Annotate opens above all of this (on the root navigator), so it covers the bars.

import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';

import '../../data/models.dart';
import '../../main.dart';
import '../../nav.dart';
import '../theme.dart';
import '../widgets/app_drawer.dart';
import '../widgets/brand.dart';
import '../widgets/nav_bar.dart';
import '../widgets/page.dart';
import 'home_screen.dart';
import 'notifications_screen.dart';
import 'projects_screen.dart';
import 'profile_screen.dart';
import 'review_screen.dart';
import 'search_screen.dart';
import 'training_screen.dart';
import 'users_screen.dart';
import 'work_screen.dart';

final GlobalKey<ShellState> shellKey = GlobalKey<ShellState>();

/// Height of the shell's top bar, below the status bar.
const double topBarHeight = 64;

/// Given to the first screen of each tab. The screen sets it to true while its content
/// is scrolled under the top bar, and the bar fills in.
class TabScope extends InheritedWidget {
  final ValueNotifier<bool> under;
  const TabScope({super.key, required this.under, required super.child});

  static ValueNotifier<bool>? of(BuildContext context) => context.getInheritedWidgetOfExactType<TabScope>()?.under;

  @override
  bool updateShouldNotify(TabScope old) => old.under != under;
}

/// Empty space at the top of a tab's first screen, the size of the shell's top bar.
class TabTopSpace extends StatelessWidget {
  const TabTopSpace({super.key});

  @override
  Widget build(BuildContext context) =>
      SliverToBoxAdapter(child: SizedBox(height: MediaQuery.paddingOf(context).top + topBarHeight));
}

/// Counts the full screens on a tab's navigator. Sheets and dialogs do not count, so the
/// top bar stays while one is open.
class _Depth extends NavigatorObserver {
  final VoidCallback changed;
  int n = 0;
  _Depth(this.changed);

  @override
  void didPush(Route route, Route? previousRoute) {
    if (route is PageRoute) n++;
    changed();
  }

  @override
  void didPop(Route route, Route? previousRoute) {
    if (route is PageRoute) n--;
    changed();
  }

  @override
  void didRemove(Route route, Route? previousRoute) {
    if (route is PageRoute) n--;
    changed();
  }
}

class Shell extends StatefulWidget {
  const Shell({super.key});

  @override
  State<Shell> createState() => ShellState();
}

class ShellState extends State<Shell> with SingleTickerProviderStateMixin {
  /// The first screen of tab [i]. The third tab is the role's main job.
  Widget _root(int i, String role) => switch (i) {
        Section.home => const HomeScreen(),
        Section.batches => const ProjectsScreen(),
        Section.work => switch (Section.main(role)) {
            'review' => const ReviewScreen(),
            'training' => const TrainingScreen(),
            _ => const WorkScreen(),
          },
        _ => const UsersScreen(),
      };

  // Per tab: its navigator, how many screens it shows, and whether its content is under
  // the top bar. All made again when the account changes, so every tab starts fresh.
  late List<GlobalKey<NavigatorState>> _navs;
  late List<_Depth> _depth;
  late List<ValueNotifier<bool>> _under;
  final _scaffold = GlobalKey<ScaffoldState>();

  /// Tabs that were opened at least once. Only these are built.
  final _seen = <int>{Section.home};
  int _tab = Section.home, _from = Section.home;
  late final AnimationController _c =
      AnimationController(vsync: this, duration: const Duration(milliseconds: 420), value: 1);

  /// The account the tabs were built for. See [AppState.accountEpoch].
  int? _epoch;

  int get tab => _tab;

  /// The navigator of the visible tab. New screens are pushed here.
  NavigatorState? get current => _navs[_tab].currentState;

  @override
  void initState() {
    super.initState();
    _fresh();
    tabNavigator = () => current;
  }

  void _fresh() {
    _navs = List.generate(4, (_) => GlobalKey<NavigatorState>());
    _depth = List.generate(4, (_) => _Depth(_depthChanged));
    _under = List.generate(4, (_) => ValueNotifier(false));
  }

  // Navigators report pushes while they build, so redraw the top bar after the frame.
  void _depthChanged() => WidgetsBinding.instance.addPostFrameCallback((_) {
        if (mounted) setState(() {});
      });

  /// Another account is in use: drop every tab's screens and start again on Home.
  void _restart() {
    final old = _under;
    _fresh();
    _seen
      ..clear()
      ..add(Section.home);
    _tab = _from = Section.home;
    _c.value = 1;
    WidgetsBinding.instance.addPostFrameCallback((_) {
      for (final n in old) {
        n.dispose();
      }
      _scaffold.currentState?.closeDrawer();
    });
  }

  @override
  void dispose() {
    if (tabNavigator != null) tabNavigator = null;
    _c.dispose();
    for (final n in _under) {
      n.dispose();
    }
    super.dispose();
  }

  void openDrawer() => _scaffold.currentState?.openDrawer();

  /// Switch tab. Tapping the tab you are on goes back to its first screen.
  void go(int i) {
    if (i == _tab) {
      _navs[i].currentState?.popUntil((r) => r.isFirst);
      return;
    }
    setState(() {
      _from = _tab;
      _tab = i;
      _seen.add(i);
    });
    if (calm(context)) {
      _c.value = 1;
    } else {
      _c.forward(from: 0);
    }
  }

  @override
  Widget build(BuildContext context) {
    final w = MediaQuery.sizeOf(context).width;
    final app = AppScope.of(context);
    if (_epoch != app.accountEpoch) {
      if (_epoch != null) _restart();
      _epoch = app.accountEpoch;
    }
    final tabs = Section.count(app.isAdmin);
    // The top bar shows while the visible tab is on its first screen.
    final barShown = _depth[_tab].n <= 1;
    // +1: the new tab is to the right of the old one, so pages move left.
    final dir = _tab > _from ? 1.0 : -1.0;
    return PopScope(
      // Android back: close the drawer, then go back inside the tab, then to Home,
      // then leave the app.
      canPop: false,
      onPopInvokedWithResult: (didPop, _) {
        if (didPop) return;
        final s = _scaffold.currentState;
        if (s != null && s.isDrawerOpen) {
          s.closeDrawer();
          return;
        }
        final nav = current;
        if (nav != null && nav.canPop()) {
          nav.maybePop();
        } else if (_tab != Section.home) {
          go(Section.home);
        } else {
          SystemNavigator.pop();
        }
      },
      child: Scaffold(
        key: _scaffold,
        // On Android 17 pages scroll under the frosted bar.
        extendBody: Device.glass,
        drawer: AppDrawer(tab: _tab, onTab: go),
        bottomNavigationBar: AppNavBar(section: _tab, onSelected: go),
        body: Stack(children: [
          AnimatedBuilder(
            animation: _c,
            builder: (context, _) {
              final t = const Cubic(0.2, 0.0, 0.0, 1.0).transform(_c.value); // Material emphasized
              final moving = _c.isAnimating;
              return Stack(children: [
                for (var i = 0; i < tabs; i++)
                  if (_seen.contains(i))
                    Offstage(
                      offstage: !(i == _tab || (moving && i == _from)),
                      child: TickerMode(
                        enabled: i == _tab,
                        child: Transform.translate(
                          offset: Offset(
                            !moving ? 0 : (i == _tab ? (1 - t) * w * dir : -t * w * dir),
                            0,
                          ),
                          child: TabScope(
                            under: _under[i],
                            child: Navigator(
                              key: _navs[i],
                              observers: [_depth[i]],
                              onGenerateRoute: (_) => SpringRoute(builder: (_) => _root(i, app.role)),
                            ),
                          ),
                        ),
                      ),
                    ),
              ]);
            },
          ),
          Positioned(
            left: 0,
            right: 0,
            top: 0,
            child: _TopBar(under: _under[_tab], shown: barShown),
          ),
        ]),
      ),
    );
  }
}

/// Back button for the top bar. Shown on every screen that was opened from another one.
class BackBtn extends StatelessWidget {
  const BackBtn({super.key});

  static bool shown(BuildContext context) => Navigator.of(context).canPop();

  @override
  Widget build(BuildContext context) => IconButton(
        tooltip: 'Back',
        icon: const Icon(Icons.arrow_back_rounded),
        onPressed: () => Navigator.of(context).maybePop(),
      );
}

/// Opens the navigation drawer. The first screen of each tab has this instead of Back.
class MenuBtn extends StatelessWidget {
  const MenuBtn({super.key});

  @override
  Widget build(BuildContext context) => IconButton(
        tooltip: 'Menu',
        icon: const Icon(Icons.menu_rounded),
        onPressed: () => shellKey.currentState?.openDrawer(),
      );
}

/// Back on a pushed screen, the drawer button on the first screen of a tab.
Widget topLeading(BuildContext context) =>
    Padding(padding: const EdgeInsets.only(left: 4), child: BackBtn.shown(context) ? const BackBtn() : const MenuBtn());

/// The one top bar of the four tabs: menu, a search field that takes all the free room,
/// the sync state and the account. Clear at rest; it fills in once the page scrolls
/// under it (frosted glass on Android 17, the tonal "scrolled under" colour elsewhere).
class _TopBar extends StatelessWidget {
  final ValueNotifier<bool> under;
  final bool shown;
  const _TopBar({required this.under, required this.shown});

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    final app = AppScope.of(context);
    final top = MediaQuery.paddingOf(context).top;
    final row = SizedBox(
      height: topBarHeight,
      child: Row(children: [
        const Padding(padding: EdgeInsets.only(left: 4), child: MenuBtn()),
        const Expanded(child: _SearchField()),
        const SizedBox(width: 4),
        const NotesBell(),
        SyncPill(online: app.online, pending: app.pendingCount, compact: true),
        const SizedBox(width: 4),
        const AccountAvatar(),
        const SizedBox(width: 4),
      ]),
    );
    return IgnorePointer(
      ignoring: !shown,
      child: AnimatedOpacity(
        // Hides fast when a screen opens over the tab's first one, so it never sits on
        // top of that screen's own bar.
        duration: motion(context, shown ? Motion.effectsMs : Motion.fastMs),
        opacity: shown ? 1 : 0,
        child: ValueListenableBuilder<bool>(
          valueListenable: under,
          builder: (context, u, child) => SizedBox(
            height: top + topBarHeight,
            child: Stack(fit: StackFit.expand, children: [
              if (Device.glass)
                AnimatedOpacity(
                  duration: motion(context, Motion.effectsMs),
                  opacity: u ? 1 : 0,
                  child: Glass(color: cs.surfaceContainer, tint: 0.7, child: const SizedBox.expand()),
                )
              else
                AnimatedContainer(duration: motion(context, Motion.effectsMs), color: u ? cs.surfaceContainer : cs.surface),
              child!,
            ]),
          ),
          child: Padding(padding: EdgeInsets.only(top: top), child: row),
        ),
      ),
    );
  }
}

/// Looks like a search field and opens search. The mic goes straight to voice.
class _SearchField extends StatelessWidget {
  const _SearchField();

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    final tt = Theme.of(context).textTheme;
    return Semantics(
      button: true,
      label: 'Search',
      child: Material(
        color: cs.surfaceContainerHighest,
        borderRadius: BorderRadius.circular(24),
        clipBehavior: Clip.antiAlias,
        child: InkWell(
          onTap: openSearch,
          child: SizedBox(
            height: 48,
            child: Row(children: [
              const SizedBox(width: 14),
              Icon(Icons.search_rounded, color: cs.onSurfaceVariant, size: 22),
              const SizedBox(width: 10),
              Expanded(
                child: Text('Search',
                    style: tt.bodyLarge!.copyWith(color: cs.onSurfaceVariant), maxLines: 1, overflow: TextOverflow.ellipsis),
              ),
              IconButton(
                tooltip: 'Search by voice',
                visualDensity: VisualDensity.compact,
                icon: Icon(Icons.mic_rounded, color: cs.onSurfaceVariant),
                onPressed: () => openSearch(voice: true),
              ),
              const SizedBox(width: 2),
            ]),
          ),
        ),
      ),
    );
  }
}

/// The account in use, top right. Tap: the account sheet. Swipe down: the next signed-in
/// account; swipe up: the previous one. Like the Google apps. The picture slides the same
/// way as the swipe.
class AccountAvatar extends StatelessWidget {
  const AccountAvatar({super.key});

  @override
  Widget build(BuildContext context) {
    final app = AppScope.of(context);
    final s = app.session;
    if (s == null) return const SizedBox(width: 48);
    final many = app.accounts.length > 1;
    final dir = app.switchDir.toDouble();
    return Semantics(
      button: true,
      label: many ? 'Account ${s.user.shortName}. Swipe up or down to switch account.' : 'Account ${s.user.shortName}',
      child: GestureDetector(
        behavior: HitTestBehavior.opaque,
        onVerticalDragEnd: !many
            ? null
            : (d) {
                final v = d.primaryVelocity ?? 0;
                if (v.abs() < 120) return;
                app.switchBy(v > 0 ? 1 : -1);
              },
        child: InkWell(
          customBorder: const CircleBorder(),
          onTap: () => showAccountSheet(context),
          child: SizedBox.square(
            dimension: 48,
            child: ClipOval(
              child: AnimatedSwitcher(
                duration: motion(context, Motion.spatialMs),
                switchInCurve: Motion.spatial,
                switchOutCurve: Curves.easeIn,
                // The new picture comes in from the side the finger came from and the old
                // one leaves on the other side.
                // Swipe down: the new one drops in from the top, the old one leaves at the
                // bottom. (The outgoing animation runs backwards, from 1 to 0.)
                transitionBuilder: (c, a) => SlideTransition(
                  position: Tween(begin: Offset(0, c.key == ValueKey(s.key) ? -dir : dir), end: Offset.zero).animate(a),
                  child: c,
                ),
                layoutBuilder: (cur, prev) => Stack(alignment: Alignment.center, children: [...prev, ?cur]),
                child: Center(key: ValueKey(s.key), child: AccountCircle(s, radius: 16)),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

/// An account's initial in a circle. Each account gets its own colour, so they are easy
/// to tell apart when switching.
class AccountCircle extends StatelessWidget {
  final Session s;
  final double radius;
  const AccountCircle(this.s, {super.key, this.radius = 20});

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    final tones = [
      (cs.primaryContainer, cs.onPrimaryContainer),
      (cs.tertiaryContainer, cs.onTertiaryContainer),
      (cs.secondaryContainer, cs.onSecondaryContainer),
      (cs.inversePrimary, cs.onSurface),
    ];
    final (bg, fg) = tones[s.key.codeUnits.fold<int>(0, (a, b) => a + b) % tones.length];
    final name = s.user.shortName;
    final tt = Theme.of(context).textTheme;
    return CircleAvatar(
      radius: radius,
      backgroundColor: bg,
      child: Text(
        name.isEmpty ? '?' : name[0].toUpperCase(),
        style: emphasized(radius > 20 ? tt.titleLarge! : tt.titleSmall!).copyWith(color: fg),
      ),
    );
  }
}

String _host(Session s) => Uri.tryParse(s.server)?.authority ?? s.server;

/// The account sheet, like the Google apps: the account in use, the other accounts on
/// this phone, add one more, and sign out. Everything here happens on the phone.
Future<void> showAccountSheet(BuildContext context) {
  return showModalBottomSheet<void>(
    context: context,
    useRootNavigator: true,
    isScrollControlled: true,
    // GlassSheet draws the frosted background and handle on Android 17. Without it the
    // sheet is see-through there, because the theme makes sheets transparent.
    builder: (ctx) => GlassSheet(child: Builder(builder: (ctx) {
      final app = AppScope.of(ctx);
      final cs = Theme.of(ctx).colorScheme;
      final tt = Theme.of(ctx).textTheme;
      final cur = app.session;
      if (cur == null) return const SizedBox(height: 120);
      final others = [for (final a in app.accounts) if (a.key != cur.key) a];
      final pending = app.pendingCount;
      return SafeArea(
        child: SingleChildScrollView(
          padding: const EdgeInsets.fromLTRB(16, 0, 16, 16),
          child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            // ----- the account in use -----
            Container(
              padding: const EdgeInsets.all(20),
              decoration: BoxDecoration(color: cs.surfaceContainerHigh, borderRadius: BorderRadius.circular(Corners.xl)),
              child: Column(children: [
                Row(children: [
                  AccountCircle(cur, radius: 28),
                  const SizedBox(width: 16),
                  Expanded(
                    child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                      Text(cur.user.shortName, style: tt.titleLarge, maxLines: 1, overflow: TextOverflow.ellipsis),
                      Text('@${cur.user.username} · ${roleText(cur.user.role)}',
                          style: tt.bodyMedium!.copyWith(color: cs.onSurfaceVariant), maxLines: 1, overflow: TextOverflow.ellipsis),
                      Text(_host(cur),
                          style: tt.bodySmall!.copyWith(color: cs.onSurfaceVariant), maxLines: 1, overflow: TextOverflow.ellipsis),
                    ]),
                  ),
                ]),
                const SizedBox(height: 16),
                SizedBox(
                  width: double.infinity,
                  child: FilledButton.tonal(
                    onPressed: () {
                      Navigator.pop(ctx);
                      push(const ProfileScreen());
                    },
                    child: const Text('Manage your profile'),
                  ),
                ),
              ]),
            ),
            const SizedBox(height: 8),
            // ----- the other accounts, then add and sign out -----
            Grouped(padding: EdgeInsets.zero, color: cs.surfaceContainerHigh, children: [
              for (final a in others)
                ListTile(
                  leading: AccountCircle(a),
                  title: Text(a.user.shortName, maxLines: 1, overflow: TextOverflow.ellipsis),
                  subtitle: Text('@${a.user.username} · ${_host(a)}', maxLines: 1, overflow: TextOverflow.ellipsis),
                  onTap: () {
                    Navigator.pop(ctx);
                    final i = app.accounts.indexWhere((x) => x.key == a.key);
                    final me = app.accounts.indexWhere((x) => x.key == cur.key);
                    app.switchAccount(a, dir: i > me ? 1 : -1);
                  },
                  trailing: IconButton(
                    tooltip: 'Remove from this phone',
                    icon: const Icon(Icons.close_rounded),
                    onPressed: () async {
                      if (await confirm(
                        ctx,
                        'Remove ${a.user.shortName}?',
                        'This account is signed out on this phone. Its downloads and any unsent work stay on '
                            'the phone and come back if you add it again.',
                        'Remove',
                      )) {
                        app.removeAccount(a);
                      }
                    },
                  ),
                ),
              ListTile(
                leading: const CircleAvatar(radius: 20, child: Icon(Icons.person_add_alt_1_rounded, size: 20)),
                title: const Text('Add another account'),
                onTap: () {
                  Navigator.pop(ctx);
                  app.startAddAccount();
                },
              ),
              ListTile(
                leading: CircleAvatar(
                  radius: 20,
                  backgroundColor: cs.errorContainer,
                  child: Icon(Icons.logout_rounded, size: 20, color: cs.onErrorContainer),
                ),
                title: Text('Sign out of ${cur.user.shortName}'),
                subtitle: others.isEmpty ? null : const Text('The next account opens'),
                onTap: () async {
                  if (await confirm(
                    ctx,
                    'Sign out of ${cur.user.shortName}?',
                    pending > 0
                        ? '$pending ${pending == 1 ? 'change has' : 'changes have'} not been sent yet. '
                            'They stay on this phone and send after you sign in again as the same user.'
                        : 'You can sign in again any time. Downloads stay on this phone.',
                    'Sign out',
                    danger: true,
                  )) {
                    if (ctx.mounted) Navigator.pop(ctx);
                    app.logout();
                  }
                },
              ),
            ]),
            if (others.isNotEmpty) ...[
              const SizedBox(height: 16),
              Row(mainAxisAlignment: MainAxisAlignment.center, children: [
                Icon(Icons.swipe_vertical_rounded, size: 18, color: cs.onSurfaceVariant),
                const SizedBox(width: 8),
                Flexible(
                  child: Text('Swipe your picture up or down to switch accounts.',
                      style: tt.bodySmall!.copyWith(color: cs.onSurfaceVariant)),
                ),
              ]),
            ],
          ]),
        ),
      );
    })),
  );
}

/// Switch to a bottom bar tab.
void openSection(int i) => shellKey.currentState?.go(i);

/// Open My Work: the tab for annotators, a pushed screen for the other roles.
void openMyWork(String role) =>
    Section.main(role) == 'work' ? openSection(Section.work) : push(const WorkScreen(pushed: true));
