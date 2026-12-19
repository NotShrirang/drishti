import 'dart:math' as math;

import 'package:material_ui/material_ui.dart';

import '../../data/models.dart';
import '../../data/store.dart';
import '../../main.dart';
import '../../nav.dart';
import '../theme.dart';
import '../widgets/brand.dart';
import '../widgets/page.dart';
import '../widgets/scroll_bar.dart';
import 'annotate_screen.dart';
import 'shell.dart';

/// Start annotating at index [i] of the open list. Annotate always uses the dark theme.
void openAnnotate(BuildContext context, int i) {
  AppScope.read(context).enterAnnotate(i);
  // root: annotate covers the bottom bar.
  push(const AnnotateScreen(), theme: Themes.of(context).dark, root: true);
}

const _filters = <(String?, String)>[
  (null, 'All'),
  ('inferred', 'Not started'),
  ('being_annotated', 'In progress'),
  ('annotated', 'Annotated'),
  ('verified', 'Verified'),
  // Skipped images are hidden under "All". This chip is the way to see them.
  ('skipped', 'Skipped'),
];

class ImagesScreen extends StatefulWidget {
  const ImagesScreen({super.key});

  @override
  State<ImagesScreen> createState() => _ImagesScreenState();
}

class _ImagesScreenState extends State<ImagesScreen> {
  final _scroll = ScrollController();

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
    final l = app.list;
    if (l == null) return const SizedBox.shrink();
    final items = l.data?.results ?? const <ImageListItem>[];
    final total = l.data?.totalCount ?? 0;
    final pages = math.max(1, (total + pageSize - 1) ~/ pageSize);
    final firstOpen = items.indexWhere((i) => !isDone(i.status));
    // Annotators do not get verified or skipped images in their list, so there are no
    // chips for them.
    final filters = app.isAdmin ? _filters : _filters.where((f) => f.$1 != 'verified' && f.$1 != 'skipped').toList();
    final flaggedOnly = l.extra['review'] == 'flagged';
    // On Android 17 the list runs under the frosted navigation bar: leave room for it.
    // Inside the shell: this includes the bottom bar when pages run under it (Android 17).
    final bottom = MediaQuery.paddingOf(context).bottom;
    final complete = l.total > 0 && l.completed >= l.total;

    return PopScope(
      onPopInvokedWithResult: (didPop, _) {
        if (didPop) app.closeBatch();
      },
      child: Scaffold(
        body: Stack(children: [
          Positioned.fill(child: RefreshIndicator(
          onRefresh: app.requestPage,
          edgeOffset: MediaQuery.paddingOf(context).top + 64,
          child: CustomScrollView(
            controller: _scroll,
            physics: const AlwaysScrollableScrollPhysics(parent: BouncingScrollPhysics()),
            slivers: [
              ScrollBarSliver(
                controller: _scroll,
                title: l.batch.name,
                titleAt: 90,
                leading: Padding(
                  padding: const EdgeInsets.only(left: 4),
                  child: const BackBtn(),
                ),
                actions: [
                  SyncPill(online: app.online, pending: app.pendingCount),
                  const SizedBox(width: 16),
                ],
              ),
              readingColumn(context, [
                SliverToBoxAdapter(
                  child: Padding(
                    padding: const EdgeInsets.fromLTRB(24, 4, 24, 0),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          l.batch.name,
                          style: emphasized(tt.headlineMedium!, weight: 650),
                          maxLines: 3,
                          overflow: TextOverflow.ellipsis,
                        ),
                        const SizedBox(height: 16),
                        ProgressBar(value: l.total == 0 ? 0 : l.completed / l.total, color: complete ? cs.verified : cs.primary),
                        const SizedBox(height: 10),
                        Row(
                          children: [
                            Text(
                              '${groupDigits(l.completed)} of ${groupDigits(l.total)} done',
                              style: tabular(tt.labelLarge!.copyWith(color: cs.onSurfaceVariant)),
                            ),
                            const Spacer(),
                            if (l.fromCache) ...[
                              Icon(Icons.cloud_off_rounded, size: 16, color: cs.onSurfaceVariant),
                              const SizedBox(width: 6),
                              Text('Saved list', style: tt.labelLarge!.copyWith(color: cs.onSurfaceVariant)),
                            ],
                          ],
                        ),
                      ],
                    ),
                  ),
                ),
                SliverToBoxAdapter(
                  child: SizedBox(
                    height: 64,
                    child: ListView.separated(
                      padding: const EdgeInsets.fromLTRB(16, 12, 16, 12),
                      scrollDirection: Axis.horizontal,
                      // One more chip at the end: "Flagged".
                      itemCount: filters.length + 1,
                      separatorBuilder: (_, _) => const SizedBox(width: 8),
                      itemBuilder: (_, i) {
                        if (i == filters.length) {
                          return FilterChip(
                            label: const Text('Flagged'),
                            selected: flaggedOnly,
                            avatar: _Dot(color: cs.error),
                            onSelected: (_) => app.setFilter(null, flagged: !flaggedOnly),
                          );
                        }
                        final (key, label) = filters[i];
                        return FilterChip(
                          label: Text(label),
                          selected: !flaggedOnly && l.filter == key,
                          avatar: key == null ? null : _Dot(color: cs.status(key)),
                          onSelected: (_) => app.setFilter(key),
                        );
                      },
                    ),
                  ),
                ),
              ]),
              if (l.data == null)
                SliverFillRemaining(
                  hasScrollBody: false,
                  child: l.loading
                      ? const Center(child: ExpressiveLoader(size: 64, contained: true))
                      : _ListError(onRetry: app.requestPage),
                )
              else if (items.isEmpty)
                SliverFillRemaining(hasScrollBody: false, child: _NoImages(filtered: l.filter != null || flaggedOnly))
              else
                readingColumn(context, [
                  SliverPadding(
                    padding: const EdgeInsets.fromLTRB(16, 4, 16, 0),
                    sliver: SliverList.builder(
                      itemCount: items.length,
                      itemBuilder: (_, i) => _ImageRow(
                        item: items[i],
                        className: l.batch.isClassification
                            ? (l.classes.where((c) => c.classId == items[i].classId).firstOrNull?.name ?? 'No class')
                            : null,
                        number: (l.page - 1) * pageSize + i + 1,
                        onPhone: l.cached.contains(items[i].id),
                        conflict: app.hasConflict(items[i].id),
                        first: i == 0,
                        last: i == items.length - 1,
                        onTap: () => openAnnotate(context, i),
                      ),
                    ),
                  ),
                  if (pages > 1)
                    SliverToBoxAdapter(
                      child: _Pager(page: l.page, pages: pages, onGo: app.goToPage),
                    ),
                  SliverToBoxAdapter(child: SizedBox(height: 112 + bottom)),
                ]),
            ],
          ),
          )),
          // Own FAB layer so it rises above snackbars (see LiftedFab).
          if (items.isNotEmpty)
            LiftedFab(
              child: _ContinueFab(
                label: firstOpen >= 0 || l.lastImage != null ? 'Continue annotating' : 'Review from the start',
                // Opens the image you had open last, or the first one that is not done.
                onTap: () async {
                  final i = await app.continueTarget();
                  if (context.mounted && app.pageItems.isNotEmpty) openAnnotate(context, i);
                },
              ),
            ),
        ]),
      ),
    );
  }
}

class _Dot extends StatelessWidget {
  final Color color;
  const _Dot({required this.color});

  @override
  Widget build(BuildContext context) => Container(
    width: 10,
    height: 10,
    decoration: BoxDecoration(color: color, shape: BoxShape.circle),
  );
}

/// One row in a grouped list: rows share one rounded block with thin gaps,
/// like Android's own settings lists. The badge on the left carries the status colour.
class _ImageRow extends StatelessWidget {
  final ImageListItem item;
  final int number;
  final bool onPhone, first, last;
  final VoidCallback onTap;

  /// A save of this image waits for a choice in Merge conflict.
  final bool conflict;

  /// Classification batches: the class name to show where the box count is. Null for detection.
  final String? className;
  const _ImageRow({
    required this.item,
    this.className,
    this.conflict = false,
    required this.number,
    required this.onPhone,
    required this.first,
    required this.last,
    required this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    final tt = Theme.of(context).textTheme;
    final flagged = item.verificationStatus == 'flagged';
    final color = flagged ? cs.error : cs.status(item.status);
    final big = const Radius.circular(Corners.xl), small = const Radius.circular(Corners.xs);
    final radius = BorderRadius.vertical(top: first ? big : small, bottom: last ? big : small);
    final meta = <String>[
      statusText(item.status),
      className ?? '${item.annotationCount} ${item.annotationCount == 1 ? 'box' : 'boxes'}',
      if (item.width > 0) '${item.width}×${item.height}',
    ];
    return Padding(
      padding: EdgeInsets.only(bottom: last ? 0 : 2),
      child: Material(
        color: cs.surfaceContainerLow,
        borderRadius: radius,
        clipBehavior: Clip.antiAlias,
        child: InkWell(
          onTap: onTap,
          child: Padding(
            padding: const EdgeInsets.fromLTRB(16, 12, 16, 12),
            child: Row(
              children: [
                // Status badge: tonal square with the row number, coloured by status.
                AnimatedContainer(
                  duration: motion(context, Motion.spatialMs),
                  curve: Motion.spatial,
                  width: 44,
                  height: 44,
                  alignment: Alignment.center,
                  decoration: BoxDecoration(color: color.withValues(alpha: 0.2), borderRadius: BorderRadius.circular(Corners.m)),
                  child: Text(
                    '$number',
                    style: tabular(emphasized(tt.labelLarge!).copyWith(color: Color.lerp(color, cs.onSurface, 0.35))),
                  ),
                ),
                const SizedBox(width: 16),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(item.filename, style: tt.titleSmall, maxLines: 1, overflow: TextOverflow.ellipsis),
                      const SizedBox(height: 2),
                      Text(
                        meta.join(', '),
                        style: tabular(tt.bodyMedium!.copyWith(color: cs.onSurfaceVariant)),
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                      ),
                      if (conflict)
                        Padding(
                          padding: const EdgeInsets.only(top: 4),
                          child: Row(children: [
                            Icon(Icons.merge_type_rounded, size: 16, color: cs.tertiary),
                            const SizedBox(width: 4),
                            Expanded(
                              child: Text('Merge conflict: open the image to pick a version',
                                  style: tt.bodyMedium!.copyWith(color: cs.tertiary), maxLines: 1, overflow: TextOverflow.ellipsis),
                            ),
                          ]),
                        ),
                      if (flagged && item.flagReason != null)
                        Padding(
                          padding: const EdgeInsets.only(top: 4),
                          child: Row(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Icon(Icons.flag_rounded, size: 16, color: cs.error),
                              const SizedBox(width: 4),
                              Expanded(
                                child: Text(
                                  item.flagReason!,
                                  style: tt.bodyMedium!.copyWith(color: cs.error),
                                  maxLines: 2,
                                  overflow: TextOverflow.ellipsis,
                                ),
                              ),
                            ],
                          ),
                        ),
                    ],
                  ),
                ),
                if (item.verificationStatus == 'rectified')
                  Padding(
                    padding: const EdgeInsets.only(left: 8),
                    child: Icon(Icons.build_circle_rounded, size: 20, color: cs.verified, semanticLabel: 'Marked as fixed'),
                  ),
                if (onPhone)
                  Padding(
                    padding: const EdgeInsets.only(left: 8),
                    child: Icon(Icons.offline_pin_rounded, size: 20, color: cs.onSurfaceVariant, semanticLabel: 'On this phone'),
                  ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

class _Pager extends StatelessWidget {
  final int page, pages;
  final void Function(int) onGo;
  const _Pager({required this.page, required this.pages, required this.onGo});

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.symmetric(vertical: 20),
    child: Row(
      mainAxisAlignment: MainAxisAlignment.center,
      children: [
        IconButton.filledTonal(
          tooltip: 'Previous page',
          onPressed: page > 1 ? () => onGo(page - 1) : null,
          icon: const Icon(Icons.chevron_left_rounded),
        ),
        const SizedBox(width: 16),
        Text('Page $page of $pages', style: tabular(Theme.of(context).textTheme.titleSmall!)),
        const SizedBox(width: 16),
        IconButton.filledTonal(
          tooltip: 'Next page',
          onPressed: page < pages ? () => onGo(page + 1) : null,
          icon: const Icon(Icons.chevron_right_rounded),
        ),
      ],
    ),
  );
}

/// Extended FAB that pops in on a spring.
class _ContinueFab extends StatelessWidget {
  final String label;
  final VoidCallback onTap;
  const _ContinueFab({required this.label, required this.onTap});

  @override
  Widget build(BuildContext context) => TweenAnimationBuilder<double>(
    tween: Tween(begin: 0, end: 1),
    duration: motion(context, Motion.spatialMs),
    curve: Motion.spatial,
    builder: (_, t, c) => Transform.scale(
      scale: 0.6 + 0.4 * t,
      child: Opacity(opacity: t.clamp(0, 1), child: c),
    ),
    child: FloatingActionButton.extended(onPressed: onTap, icon: const Icon(Icons.draw_rounded), label: Text(label)),
  );
}

class _NoImages extends StatelessWidget {
  final bool filtered;
  const _NoImages({required this.filtered});

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    return Padding(
      padding: const EdgeInsets.all(32),
      child: Column(
        mainAxisAlignment: MainAxisAlignment.center,
        children: [
          Icon(filtered ? Icons.filter_alt_off_rounded : Icons.image_not_supported_rounded, size: 40, color: cs.onSurfaceVariant),
          const SizedBox(height: 12),
          Text(
            filtered ? 'No images with this status. Try another filter.' : 'This batch has no images yet.',
            style: Theme.of(context).textTheme.bodyLarge!.copyWith(color: cs.onSurfaceVariant),
            textAlign: TextAlign.center,
          ),
        ],
      ),
    );
  }
}

class _ListError extends StatelessWidget {
  final Future<void> Function() onRetry;
  const _ListError({required this.onRetry});

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    final tt = Theme.of(context).textTheme;
    return Padding(
      padding: const EdgeInsets.all(32),
      child: Column(
        mainAxisAlignment: MainAxisAlignment.center,
        children: [
          Icon(Icons.cloud_off_rounded, size: 40, color: cs.onSurfaceVariant),
          const SizedBox(height: 12),
          Text(
            'This page is not on the phone and the server is not reachable.',
            style: tt.bodyLarge,
            textAlign: TextAlign.center,
          ),
          const SizedBox(height: 6),
          Text(
            'Use the download button on My Work before going offline.',
            style: tt.bodyMedium!.copyWith(color: cs.onSurfaceVariant),
            textAlign: TextAlign.center,
          ),
          const SizedBox(height: 20),
          FilledButton.tonal(onPressed: onRetry, child: const Text('Try again')),
        ],
      ),
    );
  }
}
