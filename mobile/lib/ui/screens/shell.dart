// The signed-in app: a fixed bottom bar with four tabs (Home, Batches, My Work, You).
// Each tab has its own stack of screens and remembers where you were. Switching tabs
// slides the current page fully out to one side while the new one slides in from the
// other, in the direction of the tab you tapped. The bar itself never moves.
// Annotate opens above all of this (on the root navigator), so it covers the bar.

import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';

import '../../nav.dart';
import '../theme.dart';
import '../widgets/nav_bar.dart';
import 'batches_screen.dart';
import 'home_screen.dart';
import 'profile_screen.dart';
import 'work_screen.dart';

final GlobalKey<ShellState> shellKey = GlobalKey<ShellState>();

class Shell extends StatefulWidget {
  const Shell({super.key});

  @override
  State<Shell> createState() => ShellState();
}

class ShellState extends State<Shell> with SingleTickerProviderStateMixin {
  static const _roots = <Widget>[HomeScreen(), BatchesScreen(), WorkScreen(), ProfileScreen()];

  final _navs = List.generate(4, (_) => GlobalKey<NavigatorState>());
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

  /// Switch tab. Tapping the tab you are on goes back to its first screen.
  void go(int i) {
    if (i == _tab) {
      _navs[i].currentState?.popUntil((r) => r.isFirst);
      return;
    }
    setState(() {
      _from = _tab;
      _tab = i;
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
    // +1: the new tab is to the right of the old one, so pages move left.
    final dir = _tab > _from ? 1.0 : -1.0;
    return PopScope(
      // Android back: first go back inside the tab, then to Home, then leave the app.
      canPop: false,
      onPopInvokedWithResult: (didPop, _) {
        if (didPop) return;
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
        // On Android 17 pages scroll under the frosted bar.
        extendBody: Device.glass,
        bottomNavigationBar: AppNavBar(section: _tab, onSelected: go),
        body: AnimatedBuilder(
          animation: _c,
          builder: (context, _) {
            final t = const Cubic(0.2, 0.0, 0.0, 1.0).transform(_c.value); // Material emphasized
            final moving = _c.isAnimating;
            return Stack(children: [
              for (var i = 0; i < 4; i++)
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

/// Back button for the top bar. Inside a tab it goes back one screen; on the first
/// screen of a tab other than Home it goes to Home. Home has none.
class BackBtn extends StatelessWidget {
  const BackBtn({super.key});

  static bool shown(BuildContext context) =>
      Navigator.of(context).canPop() || (shellKey.currentState?.tab ?? Section.home) != Section.home;

  @override
  Widget build(BuildContext context) => IconButton(
        tooltip: 'Back',
        icon: const Icon(Icons.arrow_back_rounded),
        onPressed: () {
          final nav = Navigator.of(context);
          if (nav.canPop()) {
            nav.maybePop();
          } else {
            shellKey.currentState?.go(Section.home);
          }
        },
      );
}

/// Used by Home's tiles: the four bar places switch tab, the rest open inside Home.
void openSection(int i) => shellKey.currentState?.go(i);
