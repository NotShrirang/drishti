// Bottom navigation bar of the signed-in shell: Home, Projects, My Work, and Users for
// admins. Annotators get the first three. The rest of the app is in the drawer, and the
// profile is the avatar in the top right corner.

import 'package:material_ui/material_ui.dart';

import '../../main.dart';
import '../theme.dart';

/// Which bar item a screen belongs to.
abstract final class Section {
  static const home = 0, batches = 1, work = 2, users = 3;

  /// How many tabs this role has. Users is for admins only.
  static int count(bool admin) => admin ? 4 : 3;
}

class AppNavBar extends StatelessWidget {
  final int section;
  final ValueChanged<int> onSelected;
  const AppNavBar({super.key, required this.section, required this.onSelected});

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    final admin = AppScope.of(context).isAdmin;
    final bar = NavigationBar(
      selectedIndex: section,
      onDestinationSelected: onSelected,
      backgroundColor: Device.glass ? Colors.transparent : cs.surfaceContainer,
      surfaceTintColor: Colors.transparent,
      elevation: 0,
      height: 72,
      labelBehavior: NavigationDestinationLabelBehavior.alwaysShow,
      animationDuration: motion(context, Motion.spatialMs),
      destinations: [
        const NavigationDestination(icon: Icon(Icons.home_outlined), selectedIcon: Icon(Icons.home_rounded), label: 'Home'),
        const NavigationDestination(icon: Icon(Icons.folder_copy_outlined), selectedIcon: Icon(Icons.folder_copy_rounded), label: 'Projects'),
        const NavigationDestination(icon: Icon(Icons.assignment_outlined), selectedIcon: Icon(Icons.assignment_rounded), label: 'My Work'),
        if (admin) const NavigationDestination(icon: Icon(Icons.group_outlined), selectedIcon: Icon(Icons.group_rounded), label: 'Users'),
      ],
    );
    // Frosted on Android 17, so pages scroll visibly under it. Solid elsewhere.
    return Device.glass ? Glass(color: cs.surfaceContainer, tint: 0.72, child: bar) : bar;
  }
}
