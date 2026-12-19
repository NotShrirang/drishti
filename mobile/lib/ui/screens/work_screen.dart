import 'dart:math' as math;

import 'package:material_ui/material_ui.dart';

import '../../app_state.dart';
import '../../data/backend.dart';
import '../../data/models.dart';
import '../../main.dart';
import '../../nav.dart';
import '../theme.dart';
import '../widgets/brand.dart';
import '../widgets/nav_bar.dart' show Section;
import '../widgets/page.dart' show DrishtiPage, LiftedFab, SpringIn;
import 'assign_work_sheet.dart';
import 'images_screen.dart';
import 'shell.dart';
import 'settings_sheet.dart';

class WorkScreen extends StatefulWidget {
  /// Opened from the drawer by an admin, not a bottom bar tab: it has its own back bar.
  final bool pushed;
  const WorkScreen({super.key, this.pushed = false});

  @override
  State<WorkScreen> createState() => _WorkScreenState();
}

class _WorkScreenState extends State<WorkScreen> {
  final _scroll = ScrollController();

  @override
  void initState() {
    super.initState();
    // Tell the shell's top bar when the list is under it, so it fills in.
    _scroll.addListener(() => TabScope.of(context)?.value = _scroll.offset > 1);
  }

  @override
  void dispose() {
    _scroll.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final app = AppScope.of(context);
    final cs = Theme.of(context).colorScheme;
    final tt = Theme.of(context).textTheme;
    final w = app.work;
    final projects = w == null ? null : _groupByProject(w.batches);
    final name = app.session?.user.shortName ?? '';
    // Inside the shell: this includes the bottom bar when pages run under it (Android 17).
    final bottom = MediaQuery.paddingOf(context).bottom;

    final list = RefreshIndicator(
        onRefresh: app.refreshWork,
        edgeOffset: MediaQuery.paddingOf(context).top + 64,
        child: CustomScrollView(
          controller: _scroll,
          physics: const AlwaysScrollableScrollPhysics(parent: BouncingScrollPhysics()),
          slivers: [
            // The shell draws the top bar over this space. A pushed screen has its own.
            if (!widget.pushed) const TabTopSpace(),
            readingColumn(context, [
              SliverToBoxAdapter(
                child: Padding(
                  padding: const EdgeInsets.fromLTRB(24, 4, 24, 16),
                  child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    Text('My Work', style: emphasized(tt.headlineLarge!, weight: 650)),
                    const SizedBox(height: 4),
                    Text('Images assigned to you, $name. Download a batch to work without network.',
                        style: tt.bodyLarge!.copyWith(color: cs.onSurfaceVariant)),
                  ]),
                ),
              ),
              if (app.workFromCache) const SliverToBoxAdapter(child: _OfflineNote()),
            ]),
            if (w == null)
              SliverFillRemaining(
                hasScrollBody: false,
                child: app.workLoading
                    ? const Center(child: ExpressiveLoader(size: 64, contained: true))
                    : _Empty(error: app.workError, onRetry: app.refreshWork),
              )
            else
              readingColumn(context, [
              SliverToBoxAdapter(child: _Hero(work: w)),
              if (app.failed.isNotEmpty) SliverToBoxAdapter(child: _NotSent(app: app)),
              SliverToBoxAdapter(
                child: Padding(
                  padding: const EdgeInsets.fromLTRB(24, 28, 24, 12),
                  child: Text(projects == null ? 'Your batches' : 'Your projects', style: tt.titleLarge),
                ),
              ),
              if (projects != null)
                // One card per project. The batches are one tap further in.
                SliverPadding(
                  padding: const EdgeInsets.symmetric(horizontal: 16),
                  sliver: SliverList.separated(
                    itemCount: projects.length,
                    separatorBuilder: (_, _) => const SizedBox(height: 8),
                    itemBuilder: (_, i) => _ProjectCard(p: projects[i]),
                  ),
                )
              else if (w.batches.isEmpty)
                SliverToBoxAdapter(
                  child: Padding(
                    padding: const EdgeInsets.symmetric(horizontal: 24),
                    child: Text('No batches are assigned to you yet. Pull down to check again.',
                        style: tt.bodyLarge!.copyWith(color: cs.onSurfaceVariant)),
                  ),
                )
              else
                SliverPadding(
                  padding: const EdgeInsets.symmetric(horizontal: 16),
                  sliver: SliverList.separated(
                    itemCount: w.batches.length,
                    separatorBuilder: (_, _) => const SizedBox(height: 8),
                    itemBuilder: (_, i) => _BatchCard(app: app, mb: w.batches[i]),
                  ),
                ),
              SliverToBoxAdapter(child: SizedBox(height: (app.isAdmin ? 104 : 32) + bottom)),
            ]),
          ],
        ),
    );
    return Scaffold(
      appBar: widget.pushed ? AppBar(leading: const BackBtn()) : null,
      body: !app.isAdmin
          ? list
          : Stack(children: [
              Positioned.fill(child: list),
              // Admins hand out work from here: assign a batch's images or move them.
              LiftedFab(
                child: SpringIn(
                  child: FloatingActionButton.extended(
                    heroTag: null,
                    onPressed: () async {
                      await showAssignWorkSheet(context);
                      app.refreshWork();
                    },
                    icon: const Icon(Icons.edit_rounded),
                    label: const Text('Assign work'),
                  ),
                ),
              ),
            ]),
    );
  }
}

class _OfflineNote extends StatelessWidget {
  const _OfflineNote();

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    return Padding(
      padding: const EdgeInsets.fromLTRB(16, 0, 16, 12),
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
        decoration: BoxDecoration(color: cs.secondaryContainer, borderRadius: BorderRadius.circular(Corners.l)),
        child: Row(children: [
          Icon(Icons.cloud_off_rounded, size: 20, color: cs.onSecondaryContainer),
          const SizedBox(width: 12),
          Expanded(
            child: Text('You are offline. This is the list saved on this phone.',
                style: Theme.of(context).textTheme.bodyMedium!.copyWith(color: cs.onSecondaryContainer)),
          ),
        ]),
      ),
    );
  }
}

/// How much is left, across all batches. The one large, expressive element on the screen.
class _Hero extends StatelessWidget {
  final MyWork work;
  const _Hero({required this.work});

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    final tt = Theme.of(context).textTheme;
    final total = math.max(work.totalAssigned, 1);
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 16),
      child: Container(
        decoration: BoxDecoration(color: cs.primaryContainer, borderRadius: BorderRadius.circular(Corners.xlPlus)),
        clipBehavior: Clip.antiAlias,
        child: Stack(children: [
          // A large Material shape bleeding off the corner. Decoration with a purpose:
          // it marks this card as the summary, not another list item.
          Positioned(
            right: -46,
            top: -40,
            child: _SlowSpin(
              child: CustomPaint(
                size: const Size.square(180),
                painter: _ShapePainter(MaterialShapes.sunny, cs.onPrimaryContainer.withValues(alpha: 0.08)),
              ),
            ),
          ),
          Padding(
            padding: const EdgeInsets.fromLTRB(24, 24, 24, 24),
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text('Left to annotate', style: tt.titleMedium!.copyWith(color: cs.onPrimaryContainer)),
              const SizedBox(height: 4),
              CountUp(
                work.pending,
                style: emphasized(tt.displayLarge!, weight: 700).copyWith(color: cs.onPrimaryContainer, height: 1.1),
              ),
              const SizedBox(height: 20),
              ProgressBar(
                value: work.completed / total,
                wavy: true,
                color: cs.primary,
                track: cs.onPrimaryContainer.withValues(alpha: 0.16),
              ),
              const SizedBox(height: 12),
              Text(
                '${groupDigits(work.completed)} of ${groupDigits(work.totalAssigned)} done, '
                'in ${work.batches.length} ${work.batches.length == 1 ? 'batch' : 'batches'}',
                style: tabular(tt.bodyMedium!.copyWith(color: cs.onPrimaryContainer.withValues(alpha: 0.8))),
              ),
            ]),
          ),
        ]),
      ),
    );
  }
}

class _ShapePainter extends CustomPainter {
  final RoundedPolygon shape;
  final Color color;
  _ShapePainter(this.shape, this.color);

  @override
  void paint(Canvas canvas, Size size) => canvas.drawPath(shapePath(shape, Offset.zero & size), Paint()..color = color);

  @override
  bool shouldRepaint(_ShapePainter o) => o.color != color || o.shape != shape;
}

/// Very slow turn for the decorative shape. Off when the phone asks for less motion.
class _SlowSpin extends StatefulWidget {
  final Widget child;
  const _SlowSpin({required this.child});

  @override
  State<_SlowSpin> createState() => _SlowSpinState();
}

class _SlowSpinState extends State<_SlowSpin> with SingleTickerProviderStateMixin {
  late final AnimationController _c = AnimationController(vsync: this, duration: const Duration(seconds: 40));

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (!calm(context) && !_c.isAnimating) _c.repeat();
  }

  @override
  void dispose() {
    _c.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => RotationTransition(turns: _c, child: widget.child);
}

/// The assigned batches of one project, with their totals.
class _WorkProject {
  final int id;
  final String name;
  final List<MyWorkBatch> batches = [];
  _WorkProject(this.id, this.name);

  int get total => batches.fold(0, (n, b) => n + b.total);
  int get completed => batches.fold(0, (n, b) => n + b.completed);
}

/// Groups the batches by project, on the phone, so it also works offline.
/// Null when there is nothing to group: no batches, or a server from before projects.
List<_WorkProject>? _groupByProject(List<MyWorkBatch> batches) {
  if (batches.isEmpty || batches.every((b) => b.batch.project == null)) return null;
  final byId = <int, _WorkProject>{};
  for (final b in batches) {
    final id = b.batch.project ?? 0;
    byId.putIfAbsent(id, () => _WorkProject(id, b.batch.projectName ?? 'Other batches')).batches.add(b);
  }
  return byId.values.toList()..sort((a, b) => a.name.toLowerCase().compareTo(b.name.toLowerCase()));
}

class _ProjectCard extends StatelessWidget {
  final _WorkProject p;
  const _ProjectCard({required this.p});

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    final tt = Theme.of(context).textTheme;
    final n = p.batches.length;
    final complete = p.total > 0 && p.completed >= p.total;
    return Card(
      child: InkWell(
        onTap: () => push(_ProjectWorkScreen(projectId: p.id, name: p.name)),
        child: Padding(
          padding: const EdgeInsets.fromLTRB(20, 18, 12, 18),
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Row(children: [
              Icon(Icons.folder_copy_rounded, color: cs.primary),
              const SizedBox(width: 14),
              Expanded(
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text(p.name, style: tt.titleMedium, maxLines: 2, overflow: TextOverflow.ellipsis),
                  const SizedBox(height: 2),
                  Text('$n ${n == 1 ? 'batch' : 'batches'}, ${groupDigits(p.total)} images',
                      style: tt.bodyMedium!.copyWith(color: cs.onSurfaceVariant)),
                ]),
              ),
              Icon(Icons.chevron_right_rounded, color: cs.onSurfaceVariant),
            ]),
            const SizedBox(height: 16),
            Padding(
              padding: const EdgeInsets.only(right: 8),
              child: ProgressBar(value: p.completed / math.max(p.total, 1), color: complete ? cs.verified : cs.primary),
            ),
            const SizedBox(height: 12),
            Row(children: [
              if (complete) ...[
                Icon(Icons.check_circle_rounded, size: 18, color: cs.verified),
                const SizedBox(width: 6),
              ],
              Text('${groupDigits(p.completed)} of ${groupDigits(p.total)} done',
                  style: tabular(tt.labelLarge!.copyWith(color: complete ? cs.verified : cs.onSurfaceVariant))),
            ]),
          ]),
        ),
      ),
    );
  }
}

/// The assigned batches of one project. Opened from a project card on My Work.
class _ProjectWorkScreen extends StatelessWidget {
  final int projectId;
  final String name;
  const _ProjectWorkScreen({required this.projectId, required this.name});

  @override
  Widget build(BuildContext context) {
    final app = AppScope.of(context);
    final cs = Theme.of(context).colorScheme;
    final tt = Theme.of(context).textTheme;
    // Read from the live work list, so progress and downloads stay up to date here.
    final batches = (app.work?.batches ?? const <MyWorkBatch>[]).where((b) => (b.batch.project ?? 0) == projectId).toList();
    return DrishtiPage(
      title: name,
      subtitle: '${batches.length} ${batches.length == 1 ? 'batch' : 'batches'}',
      section: Section.work,
      onRefresh: app.refreshWork,
      slivers: [
        if (app.workFromCache) const SliverToBoxAdapter(child: _OfflineNote()),
        if (batches.isEmpty)
          SliverToBoxAdapter(
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: 24, vertical: 16),
              child: Text('No batches in this project are assigned to you now. Pull down to check again.',
                  style: tt.bodyLarge!.copyWith(color: cs.onSurfaceVariant)),
            ),
          )
        else
          SliverPadding(
            padding: const EdgeInsets.symmetric(horizontal: 16),
            sliver: SliverList.separated(
              itemCount: batches.length,
              separatorBuilder: (_, _) => const SizedBox(height: 8),
              itemBuilder: (_, i) => _BatchCard(app: app, mb: batches[i]),
            ),
          ),
        const SliverToBoxAdapter(child: SizedBox(height: 32)),
      ],
    );
  }
}

class _BatchCard extends StatelessWidget {
  final AppState app;
  final MyWorkBatch mb;
  const _BatchCard({required this.app, required this.mb});

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    final tt = Theme.of(context).textTheme;
    final total = math.max(mb.total, 1);
    final complete = mb.total > 0 && mb.completed >= mb.total;
    final onPhone = app.offlineCounts[mb.batch.id] ?? 0;
    final dl = app.downloads[mb.batch.id];
    final type = mb.batch.batchType.isEmpty
        ? ''
        : '${mb.batch.batchType[0].toUpperCase()}${mb.batch.batchType.substring(1).replaceAll('_', ' ')}';
    return Card(
      child: InkWell(
        onTap: () {
          app.openBatch(mb);
          push(const ImagesScreen());
        },
        child: Padding(
          padding: const EdgeInsets.fromLTRB(20, 18, 12, 18),
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Expanded(
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text(mb.batch.name, style: tt.titleMedium, maxLines: 2, overflow: TextOverflow.ellipsis),
                  const SizedBox(height: 2),
                  Text(
                      [
                        if (mb.batch.isClassification) 'Classification' else if (type.isNotEmpty) type,
                        '${groupDigits(mb.total)} images',
                      ].join(', '),
                      style: tt.bodyMedium!.copyWith(color: cs.onSurfaceVariant)),
                ]),
              ),
              _DownloadButton(app: app, batchId: mb.batch.id, progress: dl, onPhone: onPhone, total: mb.total),
            ]),
            const SizedBox(height: 16),
            Padding(
              padding: const EdgeInsets.only(right: 8),
              child: ProgressBar(value: mb.completed / total, color: complete ? cs.verified : cs.primary),
            ),
            const SizedBox(height: 12),
            Padding(
              padding: const EdgeInsets.only(right: 8),
              child: Row(children: [
                if (complete) ...[
                  Icon(Icons.check_circle_rounded, size: 18, color: cs.verified),
                  const SizedBox(width: 6),
                ],
                Text('${groupDigits(mb.completed)} of ${groupDigits(mb.total)} done',
                    style: tabular(tt.labelLarge!.copyWith(color: complete ? cs.verified : cs.onSurfaceVariant))),
                const Spacer(),
                AnimatedSwitcher(
                  duration: motion(context, Motion.effectsMs),
                  child: dl != null && !dl.finished
                      ? Text(dl.total == 0 ? 'Preparing' : 'Downloading ${dl.done} of ${dl.total}',
                          key: const ValueKey('dl'), style: tabular(tt.labelLarge!.copyWith(color: cs.primary)))
                      : onPhone > 0
                          ? Row(key: const ValueKey('phone'), mainAxisSize: MainAxisSize.min, children: [
                              Icon(Icons.offline_pin_rounded, size: 18, color: cs.onSurfaceVariant),
                              const SizedBox(width: 4),
                              Text(onPhone >= mb.total ? 'On this phone' : '$onPhone on this phone',
                                  style: tabular(tt.labelLarge!.copyWith(color: cs.onSurfaceVariant))),
                            ])
                          : const SizedBox.shrink(),
                ),
              ]),
            ),
          ]),
        ),
      ),
    );
  }
}

/// Download for offline. Tonal icon button. While running, a ring fills around it and a tap stops it.
class _DownloadButton extends StatelessWidget {
  final AppState app;
  final int batchId, onPhone, total;
  final DownloadProgress? progress;
  const _DownloadButton(
      {required this.app, required this.batchId, required this.progress, required this.onPhone, required this.total});

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    final running = progress != null && !progress!.finished;
    final all = total > 0 && onPhone >= total;
    final v = running && progress!.total > 0 ? progress!.done / progress!.total : null;
    return SizedBox.square(
      dimension: 52,
      child: Stack(alignment: Alignment.center, children: [
        if (running)
          SizedBox.square(
            dimension: 50,
            child: TweenAnimationBuilder<double>(
              tween: Tween(begin: 0, end: v ?? 0),
              duration: motion(context, Motion.spatialMs),
              curve: Motion.spatial,
              builder: (_, t, _) => CircularProgressIndicator(value: v == null ? null : t.clamp(0, 1), strokeWidth: 3),
            ),
          ),
        IconButton.filledTonal(
          tooltip: running ? 'Stop download' : (all ? 'Check for new images' : 'Download for offline'),
          onPressed: () => running ? app.cancelDownload(batchId) : app.downloadBatch(batchId),
          icon: AnimatedSwitcher(
            duration: motion(context, Motion.fastMs),
            switchInCurve: Motion.spatialFast,
            transitionBuilder: (c, a) => ScaleTransition(scale: a, child: c),
            child: Icon(
              running ? Icons.stop_rounded : (all ? Icons.offline_pin_rounded : Icons.cloud_download_rounded),
              key: ValueKey('$running$all'),
              color: all && !running ? cs.verified : null,
            ),
          ),
        ),
      ]),
    );
  }
}

/// Changes the server refused. Never dropped silently.
class _NotSent extends StatelessWidget {
  final AppState app;
  const _NotSent({required this.app});

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    final tt = Theme.of(context).textTheme;
    final f = app.failed;
    return Padding(
      padding: const EdgeInsets.fromLTRB(16, 12, 16, 0),
      child: Container(
        padding: const EdgeInsets.fromLTRB(20, 16, 12, 16),
        decoration: BoxDecoration(color: cs.errorContainer, borderRadius: BorderRadius.circular(Corners.xl)),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Row(children: [
            Icon(Icons.report_rounded, color: cs.onErrorContainer),
            const SizedBox(width: 10),
            Expanded(
              child: Text('${f.length} ${f.length == 1 ? 'change was' : 'changes were'} not accepted',
                  style: tt.titleSmall!.copyWith(color: cs.onErrorContainer)),
            ),
            TextButton(
              onPressed: app.clearFailed,
              style: TextButton.styleFrom(foregroundColor: cs.onErrorContainer),
              child: const Text('Clear'),
            ),
          ]),
          const SizedBox(height: 6),
          for (final it in f.take(5))
            Padding(
              padding: const EdgeInsets.only(bottom: 4, right: 8),
              child: Text('Image ${it.item.imageId}: ${it.error}', style: tt.bodySmall!.copyWith(color: cs.onErrorContainer)),
            ),
          if (f.length > 5) Text('and ${f.length - 5} more', style: tt.bodySmall!.copyWith(color: cs.onErrorContainer)),
          const SizedBox(height: 4),
          Text('Usually the image was reassigned or deleted. Ask your admin if this keeps happening.',
              style: tt.bodySmall!.copyWith(color: cs.onErrorContainer.withValues(alpha: 0.8))),
        ]),
      ),
    );
  }
}

class _Empty extends StatelessWidget {
  final String? error;
  final Future<void> Function() onRetry;
  const _Empty({required this.error, required this.onRetry});

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    final tt = Theme.of(context).textTheme;
    return Padding(
      padding: const EdgeInsets.all(32),
      child: Column(mainAxisAlignment: MainAxisAlignment.center, crossAxisAlignment: CrossAxisAlignment.start, children: [
        SizedBox.square(
          dimension: 72,
          child: CustomPaint(
            painter: _ShapePainter(MaterialShapes.cookie9Sided, cs.secondaryContainer),
            child: Icon(Icons.cloud_off_rounded, color: cs.onSecondaryContainer, size: 32),
          ),
        ),
        const SizedBox(height: 20),
        Text('Your work could not load', style: tt.headlineSmall),
        const SizedBox(height: 8),
        Text(
          'The server is not reachable and nothing is saved on this phone yet. '
          'Check your network, or the server address in Settings.',
          style: tt.bodyLarge!.copyWith(color: cs.onSurfaceVariant),
        ),
        if (error != null) ...[
          const SizedBox(height: 8),
          Text(error!, style: tt.bodySmall!.copyWith(color: cs.outline)),
        ],
        const SizedBox(height: 24),
        Row(children: [
          FilledButton(onPressed: onRetry, child: const Text('Try again')),
          const SizedBox(width: 8),
          TextButton(onPressed: () => showSettingsSheet(context), child: const Text('Settings')),
        ]),
      ]),
    );
  }
}
