// Home: the dashboard. Search at the top, then what happened today and what needs
// someone. Admins see the whole team: today's output, where every image is in the
// pipeline, what needs attention, and who is working. Annotators see their own day,
// their streak, and the batch to continue.
// Numbers come from GET /dashboard/ in one request. The places of the app are in the
// drawer (menu button, top left).

import 'dart:async';
import 'dart:math' as math;

import 'package:material_ui/material_ui.dart';

import '../../data/api.dart';
import '../../data/models.dart';
import '../../main.dart';
import '../../nav.dart';
import '../theme.dart';
import '../widgets/brand.dart';
import '../widgets/charts.dart';
import '../widgets/nav_bar.dart';
import '../widgets/page.dart';
import 'assign_work_sheet.dart';
import 'batch_detail_screen.dart';
import 'batches_screen.dart';
import 'create_batch_screen.dart';
import 'images_screen.dart';
import 'search_screen.dart';
import 'shell.dart';

class HomeScreen extends StatefulWidget {
  const HomeScreen({super.key});

  @override
  State<HomeScreen> createState() => _HomeScreenState();
}

class _HomeScreenState extends State<HomeScreen> with Loads {
  @override
  String get path => '/batches/';

  J? _dash;
  Timer? _poll;

  @override
  void initState() {
    super.initState();
    _loadDash();
  }

  @override
  void dispose() {
    _poll?.cancel();
    super.dispose();
  }

  Future<void> _loadDash() async {
    _poll?.cancel();
    try {
      // Days are counted in the phone's time zone.
      final (d, _) = await AppScope.read(context).fetch('/dashboard/', {'tz': DateTime.now().timeZoneOffset.inMinutes});
      if (!mounted) return;
      setState(() => _dash = J.of(d));
    } catch (_) {
      // An older server has no /dashboard/. Home then shows the batch totals only.
    }
    // While a batch is being prepared, keep its row live.
    if (mounted && (_dash?.l('busy_batches').isNotEmpty ?? false)) {
      _poll = Timer(const Duration(seconds: 8), () {
        if (mounted) _loadDash();
      });
    }
  }

  Future<void> _refresh() async {
    await Future.wait([load(), _loadDash(), AppScope.read(context).refreshWork()]);
  }

  @override
  Widget build(BuildContext context) {
    final app = AppScope.of(context);
    final name = app.session?.user.shortName ?? '';
    final d = _dash;
    final batches = listOf(data);

    return DrishtiPage(
      title: 'Hi, $name',
      subtitle: roleText(app.role),
      onRefresh: _refresh,
      actions: [
        SyncPill(online: app.online, pending: app.pendingCount),
        const SizedBox(width: 4),
        const ProfileAvatar(),
      ],
      fab: app.isAdmin
          ? FloatingActionButton.extended(
              onPressed: () async {
                await push(const CreateBatchScreen());
                _refresh();
              },
              icon: const Icon(Icons.add_rounded),
              label: const Text('New batch'),
            )
          : null,
      slivers: [
        const SliverToBoxAdapter(child: _SearchPill()),
        if (fromCache) const SliverToBoxAdapter(child: OfflineNote()),
        if (d != null) ...[
          SliverToBoxAdapter(child: _Today(d: d)),
          // The server decides: team numbers for admins, your own for annotators.
          if (d.s('scope') == 'team') ...[
            SliverToBoxAdapter(child: _Pipeline(p: d.o('pipeline'))),
            SliverToBoxAdapter(child: _Attention(d: d)),
            SliverToBoxAdapter(child: _Team(d: d)),
          ] else ...[
            SliverToBoxAdapter(child: _Continue(work: app.work)),
            if (d.i('flagged') > 0) SliverToBoxAdapter(child: _Attention(d: d)),
          ],
        ] else if (data != null)
          SliverToBoxAdapter(child: _Totals(batches: batches))
        else if (error != null)
          SliverToBoxAdapter(child: Message.error(error!, onRetry: _refresh))
        else
          const SliverToBoxAdapter(
            child: Padding(padding: EdgeInsets.all(48), child: Center(child: ExpressiveLoader(size: 64, contained: true))),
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
              itemCount: math.min(3, batches.length),
              itemBuilder: (_, i) => _RecentRow(b: batches[i], radius: groupRadius(i, math.min(3, batches.length))),
            ),
          ),
        ],
      ],
    );
  }
}

// ---------------------------------------------------------------------------
// Search
// ---------------------------------------------------------------------------

/// Looks like a search field, opens the search screen. Mic goes straight to voice.
class _SearchPill extends StatelessWidget {
  const _SearchPill();

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    final tt = Theme.of(context).textTheme;
    return Padding(
      padding: const EdgeInsets.fromLTRB(16, 0, 16, 16),
      child: Material(
        color: cs.surfaceContainerHigh,
        borderRadius: BorderRadius.circular(28),
        clipBehavior: Clip.antiAlias,
        child: InkWell(
          onTap: openSearch,
          child: SizedBox(
            height: 56,
            child: Row(children: [
              const SizedBox(width: 20),
              Icon(Icons.search_rounded, color: cs.onSurfaceVariant),
              const SizedBox(width: 16),
              Expanded(child: Text('Search batches, people, settings', style: tt.bodyLarge!.copyWith(color: cs.onSurfaceVariant))),
              Icon(Icons.mic_rounded, color: cs.onSurfaceVariant),
              const SizedBox(width: 20),
            ]),
          ),
        ),
      ),
    );
  }
}

// ---------------------------------------------------------------------------
// Today: the one large element. Today's count, compared with yesterday, over the
// last 14 days drawn as columns with today in the strongest colour.
// ---------------------------------------------------------------------------

class _Today extends StatelessWidget {
  final J d;
  const _Today({required this.d});

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    final tt = Theme.of(context).textTheme;
    final team = d.s('scope') == 'team';
    final days = (d.m['annotated_per_day'] as List? ?? const []).map((v) => (v as num).toInt()).toList();
    final today = days.isEmpty ? 0 : days.last;
    final yesterday = days.length < 2 ? 0 : days[days.length - 2];
    final diff = today - yesterday;
    final fg = cs.onPrimaryContainer;

    final compare = diff == 0
        ? 'Same as yesterday'
        : diff > 0
            ? '${groupDigits(diff)} more than yesterday'
            : '${groupDigits(-diff)} fewer than yesterday';
    final extra = [
      if (d.i('boxes_today') > 0) '${groupDigits(d.i('boxes_today'))} boxes drawn',
      if (!team && d.i('streak') > 1) '${d.i('streak')} days in a row',
      if (!team && d.i('streak') == 1) 'Started a streak',
    ];

    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 16),
      child: Material(
        color: cs.primaryContainer,
        borderRadius: BorderRadius.circular(Corners.xlPlus),
        clipBehavior: Clip.antiAlias,
        child: InkWell(
          onTap: () => openSection(team ? Section.batches : Section.work),
          child: Padding(
            padding: const EdgeInsets.fromLTRB(24, 22, 24, 20),
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(team ? 'Images annotated today' : 'Images you did today', style: tt.titleMedium!.copyWith(color: fg)),
              const SizedBox(height: 2),
              Row(crossAxisAlignment: CrossAxisAlignment.end, children: [
                CountUp(today, style: emphasized(tt.displayLarge!, weight: 750).copyWith(color: fg, height: 1.05)),
                const SizedBox(width: 12),
                Expanded(
                  child: Padding(
                    padding: const EdgeInsets.only(bottom: 10),
                    child: Row(children: [
                      Icon(
                        diff > 0 ? Icons.trending_up_rounded : diff < 0 ? Icons.trending_down_rounded : Icons.trending_flat_rounded,
                        size: 20,
                        color: fg.withValues(alpha: 0.8),
                      ),
                      const SizedBox(width: 6),
                      Flexible(child: Text(compare, style: tabular(tt.bodyMedium!.copyWith(color: fg.withValues(alpha: 0.85))))),
                    ]),
                  ),
                ),
              ]),
              if (extra.isNotEmpty)
                Text(extra.join(', '), style: tabular(tt.bodyMedium!.copyWith(color: fg.withValues(alpha: 0.85)))),
              const SizedBox(height: 18),
              SizedBox(height: 72, child: _Columns(values: days, color: cs.primary, rest: fg.withValues(alpha: 0.22))),
              const SizedBox(height: 6),
              Row(children: [
                Text(_dayLabel('${(d.m['days'] as List?)?.firstOrNull ?? ''}'), style: tt.labelSmall!.copyWith(color: fg.withValues(alpha: 0.7))),
                const Spacer(),
                Text('Today', style: tt.labelSmall!.copyWith(color: fg, fontWeight: FontWeight.w700)),
              ]),
            ]),
          ),
        ),
      ),
    );
  }
}

/// "20 Nov" for "2026-11-20".
String _dayLabel(String iso) {
  final t = DateTime.tryParse(iso);
  if (t == null) return '';
  const m = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return '${t.day} ${m[t.month - 1]}';
}

/// Day columns, oldest left. The last one (today) is drawn in [color].
class _Columns extends StatelessWidget {
  final List<int> values;
  final Color color, rest;
  const _Columns({required this.values, required this.color, required this.rest});

  @override
  Widget build(BuildContext context) => TweenAnimationBuilder<double>(
        tween: Tween(begin: 0, end: 1),
        duration: motion(context, 900),
        curve: Curves.easeOutCubic,
        builder: (_, t, _) => CustomPaint(size: Size.infinite, painter: _ColumnsPainter(values, color, rest, t)),
      );
}

class _ColumnsPainter extends CustomPainter {
  final List<int> values;
  final Color color, rest;
  final double t;
  _ColumnsPainter(this.values, this.color, this.rest, this.t);

  @override
  void paint(Canvas canvas, Size size) {
    if (values.isEmpty) return;
    final top = values.fold<int>(0, math.max);
    const gap = 5.0;
    final w = (size.width - gap * (values.length - 1)) / values.length;
    for (var i = 0; i < values.length; i++) {
      // Empty days still show a small stub, so the row of days stays readable.
      final h = top == 0 ? 4.0 : math.max(4.0, size.height * values[i] / top * t);
      final r = RRect.fromRectAndRadius(Rect.fromLTWH(i * (w + gap), size.height - h, w, h), Radius.circular(math.min(w / 2, 6)));
      canvas.drawRRect(r, Paint()..color = i == values.length - 1 ? color : rest);
    }
  }

  @override
  bool shouldRepaint(_ColumnsPainter o) => o.t != t || o.values != values || o.color != color;
}

// ---------------------------------------------------------------------------
// Where the images are: one bar split by stage, in the order images move through.
// ---------------------------------------------------------------------------

class _Pipeline extends StatelessWidget {
  final J p;
  const _Pipeline({required this.p});

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    final tt = Theme.of(context).textTheme;
    // Cold to done: grey, pale blue, amber while someone works on it, blue, green.
    final stages = [
      ('Not assigned', p.i('unassigned'), cs.outlineVariant),
      ('Waiting to start', p.i('assigned'), Color.lerp(cs.primary, cs.surface, 0.55)!),
      ('Being annotated', p.i('in_progress'), cs.inProgress),
      ('Waiting for review', p.i('review'), cs.primary),
      ('Verified', p.i('verified'), cs.verified),
    ];
    final total = stages.fold<int>(0, (s, e) => s + e.$2);
    final done = p.i('verified');
    return Padding(
      padding: const EdgeInsets.only(top: 12),
      child: ChartCard(
        title: 'Where the images are',
        sub: total == 0 ? 'No images yet' : '${groupDigits(total)} images, ${(done * 100 / total).toStringAsFixed(done * 100 < total ? 1 : 0)}% verified',
        child: Column(children: [
          SizedBox(
            height: 20,
            child: TweenAnimationBuilder<double>(
              tween: Tween(begin: 0, end: 1),
              duration: motion(context, 900),
              curve: Curves.easeOutCubic,
              builder: (_, t, _) => LayoutBuilder(builder: (_, c) {
                final shown = stages.where((s) => s.$2 > 0).toList();
                if (total == 0) {
                  return Container(decoration: BoxDecoration(color: cs.surfaceContainerHighest, borderRadius: BorderRadius.circular(10)));
                }
                // Each stage that has images gets at least 6 px, so small stages stay visible.
                final room = c.maxWidth - 3 * (shown.length - 1);
                final small = shown.where((s) => s.$2 / total * room < 6).length;
                final free = room - small * 6;
                final bigTotal = shown.where((s) => s.$2 / total * room >= 6).fold<int>(0, (a, s) => a + s.$2);
                return Row(children: [
                  for (var i = 0; i < shown.length; i++) ...[
                    if (i > 0) const SizedBox(width: 3),
                    Container(
                      width: (shown[i].$2 / total * room < 6 ? 6 : free * shown[i].$2 / bigTotal) * t,
                      decoration: BoxDecoration(
                        color: shown[i].$3,
                        borderRadius: BorderRadius.horizontal(
                          left: Radius.circular(i == 0 ? 10 : 3),
                          right: Radius.circular(i == shown.length - 1 ? 10 : 3),
                        ),
                      ),
                    ),
                  ],
                ]);
              }),
            ),
          ),
          const SizedBox(height: 14),
          for (final s in stages)
            Padding(
              padding: const EdgeInsets.symmetric(vertical: 4),
              child: Row(children: [
                Container(width: 10, height: 10, decoration: BoxDecoration(color: s.$3, shape: BoxShape.circle)),
                const SizedBox(width: 10),
                Expanded(child: Text(s.$1, style: tt.bodyMedium)),
                Text(groupDigits(s.$2), style: tabular(tt.labelLarge!)),
              ]),
            ),
        ]),
      ),
    );
  }
}

// ---------------------------------------------------------------------------
// Needs attention: only what someone should act on. Each row opens the place to act.
// ---------------------------------------------------------------------------

class _Attention extends StatelessWidget {
  final J d;
  const _Attention({required this.d});

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    final team = d.s('scope') == 'team';
    final unassigned = d.o('pipeline').i('unassigned');
    final flagged = d.i('flagged');

    Widget row(IconData icon, Color tone, String title, String sub, VoidCallback onTap, {Widget? lead}) => ListTile(
          contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 4),
          leading: lead ??
              CircleAvatar(radius: 20, backgroundColor: tone.withValues(alpha: 0.16), child: Icon(icon, color: tone, size: 22)),
          title: Text(title, maxLines: 1, overflow: TextOverflow.ellipsis),
          subtitle: Text(sub, maxLines: 2, overflow: TextOverflow.ellipsis),
          trailing: const Icon(Icons.chevron_right_rounded),
          onTap: onTap,
        );

    final rows = <Widget>[
      for (final b in d.l('busy_batches'))
        row(Icons.sync_rounded, cs.tertiary, b.s('name'), '${batchStatus(cs, b.s('status')).$1}. Open to watch it.',
            () => push(BatchProgressScreen(batchId: b.i('id'), name: b.s('name'))),
            lead: const SizedBox.square(dimension: 40, child: ExpressiveLoader(size: 40))),
      for (final b in d.l('failed_batches'))
        row(Icons.error_rounded, cs.error, b.s('name'), 'Failed. Open it to see why.',
            () => push(BatchDetailScreen(batchId: b.i('id'), name: b.s('name')))),
      if (team && unassigned > 0)
        row(Icons.person_add_rounded, cs.primary, '${groupDigits(unassigned)} images not assigned', 'Nobody is working on these yet. Assign them.',
            () => showAssignWorkSheet(context)),
      if (flagged > 0)
        row(Icons.flag_rounded, cs.error, '${groupDigits(flagged)} ${flagged == 1 ? 'image' : 'images'} flagged as wrong',
            team ? 'A reviewer sent these back. Open a batch to see them.' : 'A reviewer sent these back to you. Fix them in My Work.',
            () => openSection(team ? Section.batches : Section.work)),
    ];

    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      const SectionTitle('Needs attention'),
      if (rows.isEmpty)
        Grouped(children: [
          ListTile(
            contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 4),
            leading: CircleAvatar(radius: 20, backgroundColor: cs.verified.withValues(alpha: 0.16), child: Icon(Icons.task_alt_rounded, color: cs.verified)),
            title: const Text('All clear'),
            subtitle: const Text('Nothing is stuck, failed or waiting for someone.'),
          ),
        ])
      else
        Grouped(children: rows),
    ]);
  }
}

// ---------------------------------------------------------------------------
// Team today: who did the most since midnight, and how many are working now.
// ---------------------------------------------------------------------------

class _Team extends StatelessWidget {
  final J d;
  const _Team({required this.d});

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    final tt = Theme.of(context).textTheme;
    final team = d.l('team_today');
    final now = d.i('active_now');
    return Padding(
      padding: const EdgeInsets.only(top: 24),
      child: ChartCard(
        title: 'Team today',
        sub: 'Images annotated since midnight',
        trailing: now == 0 ? null : StatusChip('$now working now', color: cs.verified, icon: Icons.circle),
        child: team.isEmpty
            ? Text('Nobody has annotated anything yet today.', style: tt.bodyMedium!.copyWith(color: cs.onSurfaceVariant))
            : HBars(items: [
                for (final t in team) BarItem(t.s('name'), t.i('images').toDouble(), cs.primary),
              ]),
      ),
    );
  }
}

// ---------------------------------------------------------------------------
// Annotators: the batch to continue, the one with the most left.
// ---------------------------------------------------------------------------

class _Continue extends StatelessWidget {
  final MyWork? work;
  const _Continue({required this.work});

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    final tt = Theme.of(context).textTheme;
    final w = work;
    final open = (w?.batches ?? const <MyWorkBatch>[]).where((b) => b.pending > 0).toList()
      ..sort((a, b) => b.pending.compareTo(a.pending));
    if (w == null) return const SizedBox.shrink();
    final next = open.isEmpty ? null : open.first;
    return Padding(
      padding: const EdgeInsets.fromLTRB(16, 12, 16, 0),
      child: Material(
        color: cs.secondaryContainer,
        borderRadius: BorderRadius.circular(Corners.xl),
        clipBehavior: Clip.antiAlias,
        child: InkWell(
          onTap: next == null
              ? () => openSection(Section.work)
              : () {
                  AppScope.read(context).openBatch(next);
                  push(const ImagesScreen());
                },
          child: Padding(
            padding: const EdgeInsets.all(20),
            child: Row(children: [
              Expanded(
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text(next == null ? 'You are all done' : 'Continue', style: tt.labelLarge!.copyWith(color: cs.onSecondaryContainer)),
                  const SizedBox(height: 2),
                  Text(next?.batch.name ?? 'No images are waiting for you.',
                      style: emphasized(tt.titleLarge!).copyWith(color: cs.onSecondaryContainer), maxLines: 2, overflow: TextOverflow.ellipsis),
                  const SizedBox(height: 10),
                  if (next != null) ...[
                    ProgressBar(value: next.total == 0 ? 0 : next.completed / next.total, color: cs.secondary, track: cs.onSecondaryContainer.withValues(alpha: 0.16)),
                    const SizedBox(height: 8),
                    Text('${groupDigits(next.pending)} left of ${groupDigits(next.total)}. ${groupDigits(w.pending)} left in all.',
                        style: tabular(tt.bodyMedium!.copyWith(color: cs.onSecondaryContainer.withValues(alpha: 0.85)))),
                  ],
                ]),
              ),
              const SizedBox(width: 12),
              SizedBox.square(
                dimension: 56,
                child: CustomPaint(
                  painter: ShapeFill(MaterialShapes.cookie9Sided, cs.secondary),
                  child: Icon(next == null ? Icons.check_rounded : Icons.draw_rounded, color: cs.onSecondary),
                ),
              ),
            ]),
          ),
        ),
      ),
    );
  }
}

// ---------------------------------------------------------------------------
// Fallback for a server without /dashboard/: totals from the batch list.
// ---------------------------------------------------------------------------

class _Totals extends StatelessWidget {
  final List<J> batches;
  const _Totals({required this.batches});

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    final total = batches.fold<int>(0, (s, b) => s + b.i('total_images'));
    final verified = batches.fold<int>(0, (s, b) => s + b.i('verified_images'));
    final annotated = batches.fold<int>(0, (s, b) => s + b.i('annotated_images'));
    return StatGrid(tiles: [
      StatTile(label: 'Batches', value: batches.length, icon: Icons.folder_rounded, tone: cs.secondary),
      StatTile(label: 'Images', value: total, icon: Icons.photo_library_rounded, tone: cs.primary),
      StatTile(label: 'Annotated', value: annotated, icon: Icons.edit_rounded, tone: cs.inProgress),
      StatTile(label: 'Verified', value: verified, icon: Icons.verified_rounded, tone: cs.verified),
    ]);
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
