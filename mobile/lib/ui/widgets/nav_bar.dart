// Bottom navigation bar of the signed-in shell. Four places for every role:
// Home, Batches, My Work, You. Admin sections are tiles on Home.

import 'package:material_ui/material_ui.dart';

import '../theme.dart';

/// Which bar item a screen belongs to.
abstract final class Section {
  static const home = 0, batches = 1, work = 2, you = 3;
}

class AppNavBar extends StatelessWidget {
  final int section;
  final ValueChanged<int> onSelected;
  const AppNavBar({super.key, required this.section, required this.onSelected});

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    final bar = NavigationBar(
      selectedIndex: section,
      onDestinationSelected: onSelected,
      backgroundColor: Device.glass ? Colors.transparent : cs.surfaceContainer,
      surfaceTintColor: Colors.transparent,
      elevation: 0,
      height: 72,
      labelBehavior: NavigationDestinationLabelBehavior.alwaysShow,
      animationDuration: motion(context, Motion.spatialMs),
      destinations: const [
        NavigationDestination(icon: Icon(Icons.home_outlined), selectedIcon: Icon(Icons.home_rounded), label: 'Home'),
        NavigationDestination(icon: Icon(Icons.folder_copy_outlined), selectedIcon: Icon(Icons.folder_copy_rounded), label: 'Batches'),
        NavigationDestination(icon: Icon(Icons.assignment_outlined), selectedIcon: Icon(Icons.assignment_rounded), label: 'My Work'),
        NavigationDestination(icon: Icon(Icons.person_outline_rounded), selectedIcon: Icon(Icons.person_rounded), label: 'You'),
      ],
    );
    // Frosted on Android 17, so pages scroll visibly under it. Solid elsewhere.
    return Device.glass ? Glass(color: cs.surfaceContainer, tint: 0.72, child: bar) : bar;
  }
}
