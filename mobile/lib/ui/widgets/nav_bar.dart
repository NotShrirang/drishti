// Bottom navigation bar of the signed-in shell: Home, Projects, the role's main job, and
// Users for admins. The main job is My Work for annotators, Review for data and super
// admins, and Training for ML engineers. The rest of the app is in the drawer, and the
// profile is the avatar in the top right corner.

import 'package:material_ui/material_ui.dart';

import '../../main.dart';
import '../theme.dart';

/// Which bar item a screen belongs to.
abstract final class Section {
  /// [work] is the role's main job: My Work for annotators, Review for data and super
  /// admins, Training for ML engineers.
  static const home = 0, batches = 1, work = 2, users = 3;

  /// How many tabs this role has. Users is for admins only.
  static int count(bool admin) => admin ? 4 : 3;

  /// The third tab of [role]: 'work', 'review' or 'training'.
  static String main(String role) => switch (role) {
        'data_annotator' || '' => 'work',
        'ml_engineer' => 'training',
        _ => 'review',
      };

  /// Label and icons of the third tab.
  static (String, IconData, IconData) mainItem(String role) => switch (main(role)) {
        'review' => ('Review', Icons.fact_check_outlined, Icons.fact_check_rounded),
        'training' => ('Training', Icons.model_training_outlined, Icons.model_training_rounded),
        _ => ('My Work', Icons.assignment_outlined, Icons.assignment_rounded),
      };
}

class AppNavBar extends StatelessWidget {
  final int section;
  final ValueChanged<int> onSelected;
  const AppNavBar({super.key, required this.section, required this.onSelected});

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    final app = AppScope.of(context);
    final admin = app.isAdmin;
    final (mainLabel, mainIcon, mainSelected) = Section.mainItem(app.role);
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
        NavigationDestination(icon: Icon(mainIcon), selectedIcon: Icon(mainSelected), label: mainLabel),
        if (admin) const NavigationDestination(icon: Icon(Icons.group_outlined), selectedIcon: Icon(Icons.group_rounded), label: 'Users'),
      ],
    );
    // Frosted on Android 17, so pages scroll visibly under it. Solid elsewhere.
    return Device.glass ? Glass(color: cs.surfaceContainer, tint: 0.72, child: bar) : bar;
  }
}
