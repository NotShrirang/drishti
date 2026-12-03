// The signed-in app: a fixed bottom bar (Home, Batches, My Work, and Users for admins)
// and a navigation drawer for everything else. Each tab has its own stack of screens and
// remembers where you were. A tab is built the first time you open it. Switching tabs
// slides the current page fully out to one side while the new one slides in from the
// other, in the direction of the tab you tapped. The bar itself never moves.
// Annotate opens above all of this (on the root navigator), so it covers the bar.

import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';

import '../../main.dart';
import '../../nav.dart';
import '../theme.dart';
import '../widgets/app_drawer.dart';
import '../widgets/nav_bar.dart';
import 'batches_screen.dart';
import 'home_screen.dart';
import 'profile_screen.dart';
import 'search_screen.dart';
import 'users_screen.dart';
import 'work_screen.dart';

final GlobalKey<ShellState> shellKey = GlobalKey<ShellState>();

class Shell extends StatefulWidget {
  const Shell({super.key});

  @override
  State<Shell> createState() => ShellState();
}

class ShellState extends State<Shell> with SingleTickerProviderStateMixin {
  static const _roots = <Widget>[HomeScreen(), BatchesScreen(), WorkScreen(), UsersScreen()];

  final _navs = List.generate(4, (_) => GlobalKey<NavigatorState>());
  final _scaffold = GlobalKey<ScaffoldState>();

  /// Tabs that were opened at least once. Only these are built.
  final _seen = <int>{Section.home};
  int _tab = Section.home, _from = Section.home;
  late final AnimationController _c =
      AnimationController(vsync: this, duration: const Duration(milliseconds: 420), value: 1);

  int get tab => _tab;

  /// The navigator of the visible tab. New screens are pushed here.
  NavigatorState? get current => _navs[_tab].currentState;

  @override
  void initState() {
    super.initState();
    tabNavigator = () => current;
  }

  @override
  void dispose() {
    if (tabNavigator != null) tabNavigator = null;
    _c.dispose();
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
    final tabs = Section.count(AppScope.of(context).isAdmin);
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
        body: AnimatedBuilder(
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
                        child: Navigator(
                          key: _navs[i],
                          onGenerateRoute: (_) => SpringRoute(builder: (_) => _roots[i]),
                        ),
                      ),
                    ),
                  ),
            ]);
          },
        ),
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

/// Search button for the top bar of the tab screens. Home has the full search bar.
class SearchBtn extends StatelessWidget {
  const SearchBtn({super.key});

  @override
  Widget build(BuildContext context) => IconButton(
        tooltip: 'Search',
        icon: const Icon(Icons.search_rounded),
        onPressed: () => openSearch(),
      );
}

/// The user's initial in a circle, top right. Opens the profile.
class ProfileAvatar extends StatelessWidget {
  const ProfileAvatar({super.key});

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    final name = AppScope.of(context).session?.user.shortName ?? '';
    return IconButton(
      tooltip: 'Profile',
      onPressed: () => push(const ProfileScreen()),
      icon: CircleAvatar(
        radius: 16,
        backgroundColor: cs.primaryContainer,
        child: Text(name.isEmpty ? '?' : name[0].toUpperCase(),
            style: emphasized(Theme.of(context).textTheme.titleSmall!).copyWith(color: cs.onPrimaryContainer)),
      ),
    );
  }
}

/// Switch to a bottom bar tab.
void openSection(int i) => shellKey.currentState?.go(i);
