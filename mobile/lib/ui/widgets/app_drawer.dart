// Navigation drawer, opened from the menu button at the top left of each tab. It lists
// every place in the app for this role: the bottom bar tabs first, then the rest.

import 'package:material_ui/material_ui.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../app_state.dart';
import '../../main.dart';
import '../../nav.dart';
import '../screens/ai_verification_screen.dart';
import '../screens/analytics_screen.dart';
import '../screens/models_screen.dart';
import '../screens/profile_screen.dart';
import '../screens/settings_sheet.dart';
import '../screens/training_screen.dart';
import '../screens/trash_screen.dart';
import '../screens/work_screen.dart';
import '../theme.dart';
import 'brand.dart';
import 'nav_bar.dart';
import 'page.dart';

/// Opens a page of the web app (Help or Downloads) in the phone's browser. The web app
/// lives at the server address without its "/api" ending.
Future<void> _openWeb(AppState app, String page) async {
  var root = app.cfg.serverUrl.trim();
  while (root.endsWith('/')) {
    root = root.substring(0, root.length - 1);
  }
  if (root.endsWith('/api')) root = root.substring(0, root.length - 4);
  final url = Uri.tryParse('$root/$page');
  if (url == null || !await launchUrl(url, mode: LaunchMode.externalApplication)) {
    app.showToast('No app on this phone can open the link.', error: true);
  }
}

class _Item {
  final String label;
  final IconData icon, selectedIcon;
  final VoidCallback onTap;
  const _Item(this.label, this.icon, this.selectedIcon, this.onTap);
}

class AppDrawer extends StatelessWidget {
  final int tab;
  final ValueChanged<int> onTab;
  const AppDrawer({super.key, required this.tab, required this.onTab});

  @override
  Widget build(BuildContext context) {
    final app = AppScope.of(context);
    final cs = Theme.of(context).colorScheme;
    final tt = Theme.of(context).textTheme;
    final u = app.session?.user;
    final full = '${u?.firstName ?? ''} ${u?.lastName ?? ''}'.trim();

    final (mainLabel, mainIcon, mainSelected) = Section.mainItem(app.role);
    final tabs = <_Item>[
      _Item('Home', Icons.home_outlined, Icons.home_rounded, () => onTab(Section.home)),
      _Item('Projects', Icons.folder_copy_outlined, Icons.folder_copy_rounded, () => onTab(Section.batches)),
      _Item(mainLabel, mainIcon, mainSelected, () => onTab(Section.work)),
      if (app.isAdmin) _Item('Users', Icons.group_outlined, Icons.group_rounded, () => onTab(Section.users)),
    ];
    final more = <_Item>[
      // My Work is not a tab for admins. It is here for the rare images assigned to them.
      if (Section.main(app.role) != 'work')
        _Item('My Work', Icons.assignment_outlined, Icons.assignment_rounded, () => push(const WorkScreen(pushed: true))),
      // Training is the ML engineer's tab. A super admin finds it here.
      if (app.role == 'super_admin')
        _Item('Training', Icons.model_training_outlined, Icons.model_training_rounded, () => push(const TrainingScreen(pushed: true))),
      if (app.isAdmin)
        _Item('AI Verification', Icons.auto_awesome_outlined, Icons.auto_awesome_rounded, () => push(const AIVerificationScreen())),
      if (app.isAdmin) _Item('Models', Icons.psychology_outlined, Icons.psychology_rounded, () => push(const ModelsScreen())),
      if (app.canSeeAnalytics) _Item('Analytics', Icons.insights_outlined, Icons.insights_rounded, () => push(const AnalyticsScreen())),
      if (app.isAdmin) _Item('Trash', Icons.delete_outline_rounded, Icons.delete_rounded, () => push(const TrashScreen())),
    ];
    final you = <_Item>[
      _Item('Profile', Icons.person_outline_rounded, Icons.person_rounded, () => push(const ProfileScreen())),
      _Item('Settings', Icons.settings_outlined, Icons.settings_rounded, () => showSettingsSheet(navKey.currentContext!)),
      _Item('Help', Icons.help_outline_rounded, Icons.help_rounded, () => _openWeb(app, 'docs')),
      _Item('Downloads', Icons.download_outlined, Icons.download_rounded, () => _openWeb(app, 'downloads')),
    ];
    final all = [...tabs, ...more, ...you];

    NavigationDrawerDestination dest(_Item i) =>
        NavigationDrawerDestination(icon: Icon(i.icon), selectedIcon: Icon(i.selectedIcon), label: Text(i.label));
    Widget heading(String t) => Padding(
          padding: const EdgeInsets.fromLTRB(28, 16, 16, 10),
          child: Text(t, style: tt.titleSmall!.copyWith(color: cs.onSurfaceVariant)),
        );

    return NavigationDrawer(
      selectedIndex: tab,
      backgroundColor: cs.surfaceContainerLow,
      onDestinationSelected: (i) {
        // Close first, so the next screen slides in on its own.
        Navigator.of(context).pop();
        all[i].onTap();
      },
      children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(28, 20, 16, 20),
          child: Row(children: [
            const DrishtiMark(size: 30),
            const SizedBox(width: 12),
            Text('Drishti', style: emphasized(tt.headlineSmall!, weight: 650)),
          ]),
        ),
        Padding(
          padding: const EdgeInsets.fromLTRB(16, 0, 16, 12),
          child: Container(
            padding: const EdgeInsets.all(14),
            decoration: BoxDecoration(color: cs.secondaryContainer, borderRadius: BorderRadius.circular(Corners.l)),
            child: Row(children: [
              CircleAvatar(
                radius: 20,
                backgroundColor: cs.secondary,
                child: Text((u?.shortName ?? '?').isEmpty ? '?' : u!.shortName[0].toUpperCase(),
                    style: emphasized(tt.titleMedium!).copyWith(color: cs.onSecondary)),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text(full.isEmpty ? (u?.username ?? '') : full,
                      style: tt.titleSmall!.copyWith(color: cs.onSecondaryContainer), maxLines: 1, overflow: TextOverflow.ellipsis),
                  Text(roleText(app.role), style: tt.bodySmall!.copyWith(color: cs.onSecondaryContainer.withValues(alpha: 0.8))),
                ]),
              ),
            ]),
          ),
        ),
        ...tabs.map(dest),
        if (more.isNotEmpty) ...[
          const Padding(padding: EdgeInsets.fromLTRB(28, 8, 28, 0), child: Divider()),
          heading('Manage'),
          ...more.map(dest),
        ],
        const Padding(padding: EdgeInsets.fromLTRB(28, 8, 28, 0), child: Divider()),
        heading('You'),
        ...you.map(dest),
        Padding(
          padding: const EdgeInsets.fromLTRB(28, 16, 16, 24),
          child: Align(alignment: Alignment.centerLeft, child: SyncPill(online: app.online, pending: app.pendingCount)),
        ),
      ],
    );
  }
}
