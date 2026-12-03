// Home: the first screen for every role. Summary of the work, then a tile for each
// part of the app this role may open. Port of the webapp Dashboard plus its sidebar.

import 'dart:math' as math;

import 'package:material_ui/material_ui.dart';

import '../../data/api.dart';
import '../../main.dart';
import '../../nav.dart';
import '../theme.dart';
import '../widgets/brand.dart';
import '../widgets/page.dart';
import 'analytics_screen.dart';
import '../widgets/nav_bar.dart';
import 'batch_detail_screen.dart';
import 'models_screen.dart';
import 'shell.dart';
import 'trash_screen.dart';
import 'users_screen.dart';

class HomeScreen extends StatefulWidget {
  const HomeScreen({super.key});

  @override
  State<HomeScreen> createState() => _HomeScreenState();
}

class _HomeScreenState extends State<HomeScreen> with Loads {
  @override
  String get path => '/batches/';

  Future<void> _refresh() async {
    await Future.wait([load(), AppScope.read(context).refreshWork()]);
  }

  @override
  Widget build(BuildContext context) {
    final app = AppScope.of(context);
    final cs = Theme.of(context).colorScheme;
    final name = app.session?.user.shortName ?? '';
    final batches = listOf(data);
    final total = batches.fold<int>(0, (s, b) => s + b.i('total_images'));
    final verified = batches.fold<int>(0, (s, b) => s + b.i('verified_images'));
    final annotated = batches.fold<int>(0, (s, b) => s + b.i('annotated_images'));

    final dests = <_Dest>[
      // Places that have a bottom bar tab switch to it, so there is one copy of each.
      _Dest('My Work', 'Assigned to you', Icons.assignment_rounded, MaterialShapes.cookie4Sided, () => openSection(Section.work)),
      _Dest('Batches', 'All images', Icons.folder_copy_rounded, MaterialShapes.pill, () => openSection(Section.batches)),
      if (app.isAdmin) _Dest('Models', 'Auto boxes', Icons.psychology_rounded, MaterialShapes.sunny, () => push(const ModelsScreen())),
      if (app.isAdmin) _Dest('Users', 'Team and speed', Icons.group_rounded, MaterialShapes.clover4Leaf, () => push(const UsersScreen())),
      if (app.canSeeAnalytics)
        _Dest('Analytics', 'Trends and quality', Icons.insights_rounded, MaterialShapes.softBurst, () => push(const AnalyticsScreen())),
      if (app.isAdmin) _Dest('Trash', 'Deleted images', Icons.delete_sweep_rounded, MaterialShapes.gem, () => push(const TrashScreen())),
      _Dest('Profile', 'Password, settings', Icons.person_rounded, MaterialShapes.cookie9Sided, () => openSection(Section.you)),
    ];

    return DrishtiPage(
      title: 'Hi, $name',
      subtitle: roleText(app.role),
      showBack: false,
      leading: const Padding(padding: EdgeInsets.only(left: 20, right: 8), child: DrishtiMark(size: 26)),
      onRefresh: _refresh,
      actions: [
        SyncPill(online: app.online, pending: app.pendingCount),
        const SizedBox(width: 4),
        IconButton(
          tooltip: 'Profile',
          onPressed: () => openSection(Section.you),
          icon: CircleAvatar(
            radius: 16,
            backgroundColor: cs.primaryContainer,
            child: Text(name.isEmpty ? '?' : name[0].toUpperCase(),
                style: emphasized(Theme.of(context).textTheme.titleSmall!).copyWith(color: cs.onPrimaryContainer)),
          ),
        ),
      ],
      slivers: [
        if (fromCache) const SliverToBoxAdapter(child: OfflineNote()),
        // ----- hero: what is left to do -----
        SliverToBoxAdapter(
          child: app.isAdmin
              ? _Hero(
                  label: 'Left to verify',
                  value: math.max(0, total - verified),
                  progress: total == 0 ? 0 : verified / total,
                  detail: '${groupDigits(verified)} of ${groupDigits(total)} verified, in ${batches.length} batches',
                  onTap: () => openSection(Section.batches),
                )
              : _Hero(
                  label: 'Left to annotate',
                  value: app.work?.pending ?? 0,
                  progress: (app.work?.totalAssigned ?? 0) == 0 ? 0 : app.work!.completed / app.work!.totalAssigned,
                  detail: '${groupDigits(app.work?.completed ?? 0)} of ${groupDigits(app.work?.totalAssigned ?? 0)} done',
                  onTap: () => openSection(Section.work),
                ),
        ),
        if (data != null) ...[
          const SliverToBoxAdapter(child: SizedBox(height: 12)),
          SliverToBoxAdapter(
            child: StatGrid(tiles: [
              StatTile(label: 'Batches', value: batches.length, icon: Icons.folder_rounded, tone: cs.secondary),
              StatTile(label: 'Images', value: total, icon: Icons.photo_library_rounded, tone: cs.primary),
              StatTile(label: 'Annotated', value: annotated, icon: Icons.edit_rounded, tone: cs.inProgress),
              StatTile(label: 'Verified', value: verified, icon: Icons.verified_rounded, tone: cs.verified,
                  sub: total == 0 ? null : '${(verified * 100 / total).toStringAsFixed(0)}% complete'),
            ]),
          ),
        ],
        // ----- where to go -----
        const SliverToBoxAdapter(child: SectionTitle('Go to')),
        SliverPadding(
          padding: const EdgeInsets.symmetric(horizontal: 16),
          sliver: SliverGrid.builder(
            gridDelegate: const SliverGridDelegateWithMaxCrossAxisExtent(
              maxCrossAxisExtent: 220,
              mainAxisSpacing: 8,
              crossAxisSpacing: 8,
              mainAxisExtent: 132,
            ),
            itemCount: dests.length,
            itemBuilder: (_, i) => _DestTile(d: dests[i], index: i),
          ),
        ),
        // ----- recent batches -----
        if (batches.isNotEmpty) ...[
          SliverToBoxAdapter(
            child: SectionTitle('Recent batches',
                trailing: TextButton(onPressed: () => openSection(Section.batches), child: const Text('See all'))),
          ),
          SliverPadding(
            padding: const EdgeInsets.symmetric(horizontal: 16),
            sliver: SliverList.builder(
              itemCount: math.min(5, batches.length),
              itemBuilder: (_, i) => _RecentRow(b: batches[i], radius: groupRadius(i, math.min(5, batches.length))),
            ),
          ),
        ] else if (error != null)
          SliverToBoxAdapter(child: Message.error(error!, onRetry: load)),
      ],
    );
  }
}

class _Dest {
  final String title, sub;
  final IconData icon;
  final RoundedPolygon shape;
  final VoidCallback onTap;
  _Dest(this.title, this.sub, this.icon, this.shape, this.onTap);
}

/// Destination tile. The icon sits on its own Material shape, which turns a little on press.
class _DestTile extends StatefulWidget {
  final _Dest d;
  final int index;
  const _DestTile({required this.d, required this.index});

  @override
  State<_DestTile> createState() => _DestTileState();
}

class _DestTileState extends State<_DestTile> {
  bool _down = false;

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    final tt = Theme.of(context).textTheme;
    // Alternate the container tones so the grid does not read as one flat block.
    final tones = [
      (cs.primaryContainer, cs.onPrimaryContainer),
      (cs.secondaryContainer, cs.onSecondaryContainer),
      (cs.tertiaryContainer, cs.onTertiaryContainer),
    ];
    final (bg, fg) = tones[widget.index % 3];
    return AnimatedScale(
      scale: _down ? 0.96 : 1,
      duration: motion(context, Motion.fastMs),
      curve: Motion.spatialFast,
      child: Material(
        color: cs.surfaceContainerLow,
        borderRadius: BorderRadius.circular(Corners.xl),
        clipBehavior: Clip.antiAlias,
        child: InkWell(
          onTap: widget.d.onTap,
          onHighlightChanged: (v) => setState(() => _down = v),
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              AnimatedRotation(
                turns: _down ? 0.08 : 0,
                duration: motion(context, Motion.spatialMs),
                curve: Motion.spatial,
                child: SizedBox.square(
                  dimension: 48,
                  child: CustomPaint(
                    painter: ShapeFill(widget.d.shape, bg),
                    child: Icon(widget.d.icon, color: fg, size: 24),
                  ),
                ),
              ),
              const Spacer(),
              Text(widget.d.title, style: tt.titleMedium),
              Text(widget.d.sub, style: tt.bodySmall!.copyWith(color: cs.onSurfaceVariant), maxLines: 1, overflow: TextOverflow.ellipsis),
            ]),
          ),
        ),
      ),
    );
  }
}

class _Hero extends StatelessWidget {
  final String label, detail;
  final int value;
  final double progress;
  final VoidCallback onTap;
  const _Hero({required this.label, required this.value, required this.progress, required this.detail, required this.onTap});

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    final tt = Theme.of(context).textTheme;
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 16),
      child: Material(
        color: cs.primaryContainer,
        borderRadius: BorderRadius.circular(Corners.xlPlus),
        clipBehavior: Clip.antiAlias,
        child: InkWell(
          onTap: onTap,
          child: Stack(children: [
            Positioned(
              right: -46,
              top: -40,
              child: SizedBox.square(
                dimension: 180,
                child: CustomPaint(painter: ShapeFill(MaterialShapes.sunny, cs.onPrimaryContainer.withValues(alpha: 0.08))),
              ),
            ),
            Padding(
              padding: const EdgeInsets.all(24),
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text(label, style: tt.titleMedium!.copyWith(color: cs.onPrimaryContainer)),
                const SizedBox(height: 4),
                CountUp(value, style: emphasized(tt.displayLarge!, weight: 700).copyWith(color: cs.onPrimaryContainer, height: 1.1)),
                const SizedBox(height: 20),
                ProgressBar(value: progress, wavy: true, color: cs.primary, track: cs.onPrimaryContainer.withValues(alpha: 0.16)),
                const SizedBox(height: 12),
                Text(detail, style: tabular(tt.bodyMedium!.copyWith(color: cs.onPrimaryContainer.withValues(alpha: 0.8)))),
              ]),
            ),
          ]),
        ),
      ),
    );
  }
}

class _RecentRow extends StatelessWidget {
  final J b;
  final BorderRadius radius;
  const _RecentRow({required this.b, required this.radius});

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    final (label, color, icon) = batchStatus(cs, b.s('status'));
    return Padding(
      padding: const EdgeInsets.only(bottom: 2),
      child: Material(
        color: cs.surfaceContainerLow,
        borderRadius: radius,
        clipBehavior: Clip.antiAlias,
        child: ListTile(
          contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 4),
          onTap: () => push(BatchDetailScreen(batchId: b.i('id'), name: b.s('name'))),
          title: Text(b.s('name'), maxLines: 1, overflow: TextOverflow.ellipsis),
          subtitle: Text('${groupDigits(b.i('total_images'))} images, ${b.d('progress_percentage').toStringAsFixed(0)}% done'),
          trailing: StatusChip(label, color: color, icon: icon),
        ),
      ),
    );
  }
}
