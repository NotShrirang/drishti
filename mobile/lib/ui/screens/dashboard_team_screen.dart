// Team dashboard for admins. Port of the team view of the webapp Dashboard page
// (frontend/src/pages/Dashboard.jsx). Opened from Home, which stays short.
//   GET /dashboard/?tz=<minutes>&detail=web
// The "web" detail adds: every annotator and reviewer of today with their hours, pace and
// work left, open work per project and batch, and training runs.
//
// Parts, most urgent first:
//   1. What needs a decision (people out of work, review queue, flagged, failed imports)
//   2. Today, person by person (hour cells, pace against their usual, work left)
//   3. Open work per project, with a bar per stage
//   4. The last 14 days, annotated and verified

import 'dart:async';
import 'dart:math' as math;

import 'package:material_ui/material_ui.dart';

import '../../data/api.dart';
import '../../main.dart';
import '../../nav.dart';
import '../theme.dart';
import '../widgets/brand.dart';
import '../widgets/charts.dart';
import '../widgets/nav_bar.dart';
import '../widgets/page.dart';
import 'analytics_screen.dart';
import 'batch_detail_screen.dart';
import 'batches_screen.dart';
import 'shell.dart';

String _num(num n) => groupDigits(n.round());
String _plural(num n, String one, String many) => '${_num(n)} ${n.round() == 1 ? one : many}';
String _names(List<String> l) => l.length <= 2 ? l.join(' and ') : '${l.take(2).join(', ')} and ${l.length - 2} more';

String _hourLabel(int h) => '${h % 12 == 0 ? 12 : h % 12}${h < 12 ? 'am' : 'pm'}';

String _ago(String iso) {
  final t = DateTime.tryParse(iso);
  if (t == null) return '';
  final m = DateTime.now().difference(t.toLocal()).inMinutes;
  if (m < 1) return 'just now';
  if (m < 60) return '$m min ago';
  final h = m ~/ 60;
  if (h < 24) return '$h h ${m % 60} min ago';
  final d = h ~/ 24;
  return '$d ${d == 1 ? 'day' : 'days'} ago';
}

String _waited(String iso) {
  final t = DateTime.tryParse(iso);
  if (t == null) return '';
  final hours = DateTime.now().difference(t.toLocal()).inMinutes / 60;
  if (hours < 1) return 'less than an hour';
  if (hours < 48) return _plural(hours, 'hour', 'hours');
  return '${(hours / 24).round()} days';
}

/// "3 days", "under a day": how long the images left last at this person's usual speed.
String _workLeft(int left, int perDay) {
  if (perDay == 0) return '';
  if (left == 0) return 'none';
  final days = left / perDay;
  if (days < 0.75) return 'under a day';
  if (days < 1.5) return '1 day';
  return '${days.round()} days';
}

/// Hour cells: {"9": 12, ...} as {9: 12}.
Map<int, int> _hours(J p) => {
      for (final e in (p['hours'] is Map ? (p['hours'] as Map) : const {}).entries)
        if (int.tryParse('${e.key}') != null) int.parse('${e.key}'): (e.value as num).toInt(),
    };

class TeamDashboardScreen extends StatefulWidget {
  const TeamDashboardScreen({super.key});

  @override
  State<TeamDashboardScreen> createState() => _TeamDashboardScreenState();
}

class _TeamDashboardScreenState extends State<TeamDashboardScreen> {
  J? _d;
  Object? _error;
  DateTime? _at;
  Timer? _t;

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _t?.cancel();
    super.dispose();
  }

  Future<void> _load() async {
    _t?.cancel();
    try {
      final d = J.of(await AppScope.read(context).req((a) => a.get('/dashboard/', {
            'tz': DateTime.now().timeZoneOffset.inMinutes,
            'detail': 'web',
          })));
      if (!mounted) return;
      setState(() {
        _d = d;
        _error = null;
        _at = DateTime.now();
      });
    } catch (e) {
      if (mounted) setState(() => _error = e);
    }
    // Fresh numbers every minute while the screen is open, like the webapp.
    if (mounted) _t = Timer(const Duration(minutes: 1), _load);
  }

  String _summary(J d) {
    final annotated = _ints(d, 'annotated_per_day');
    final verified = _ints(d, 'verified_per_day');
    final today = annotated.isEmpty ? 0 : annotated.last;
    final vToday = verified.isEmpty ? 0 : verified.last;
    final people = d.l('annotators');
    final working = people.where((a) => a.i('today') > 0).length;
    final usual = people.fold<int>(0, (s, a) => s + a.i('usual_by_now'));
    if (today + vToday == 0) return 'No image was annotated or verified yet today.';
    return '${_num(today)} annotated and ${_num(vToday)} verified so far today'
        '${usual > 0 ? '. By this time the team has usually annotated about ${_num(usual)}' : ''}. '
        '$working of ${_plural(people.length, 'annotator', 'annotators')} finished images today, '
        '${d.i('active_now')} in the last 15 minutes.';
  }

  @override
  Widget build(BuildContext context) {
    final d = _d;
    final team = d?.s('scope') == 'team';
    return DrishtiPage(
      title: 'Team dashboard',
      subtitle: d == null ? null : (team ? _summary(d) : 'Only admins see the team.'),
      onRefresh: _load,
      maxWidth: 900,
      actions: [
        if (_at != null)
          Padding(
            padding: const EdgeInsets.only(right: 4),
            child: Center(
              child: Text('Updated ${TimeOfDay.fromDateTime(_at!).format(context)}',
                  style: Theme.of(context).textTheme.labelMedium!.copyWith(color: Theme.of(context).colorScheme.onSurfaceVariant)),
            ),
          ),
      ],
      slivers: [
        if (d == null && _error != null)
          messageSliver(Message.error(_error!, onRetry: _load))
        else if (d == null)
          loadingSliver()
        else if (team) ...[
          for (final r in d.l('training').where((r) => r.s('status') != 'failed'))
            SliverToBoxAdapter(child: _TrainingLine(r: r)),
          SliverToBoxAdapter(child: _Decisions(items: _attention(context, d))),
          SliverToBoxAdapter(child: _Shift(d: d)),
          SliverToBoxAdapter(child: _OpenWork(d: d)),
          SliverToBoxAdapter(child: _History(d: d)),
        ],
      ],
    );
  }
}

// ---------------------------------------------------------------------------
// What needs a decision. Same rules as the webapp's attentionItems().
// ---------------------------------------------------------------------------

class _Item {
  final int level; // 2 bad, 1 warn, 0 info
  final String title, text, action;
  final VoidCallback? onTap;
  const _Item(this.level, this.title, this.text, this.action, this.onTap);
}

List<int> _ints(J d, String k) => (d.m[k] as List? ?? const []).map((v) => (v as num).toInt()).toList();

List<_Item> _attention(BuildContext context, J d) {
  final role = AppScope.read(context).role;
  final items = <_Item>[];
  final people = d.l('annotators');
  final batches = [for (final p in d.l('projects')) ...p.l('batches')];
  final annotated = _ints(d, 'annotated_per_day'), verified = _ints(d, 'verified_per_day');
  final today = annotated.isEmpty ? 0 : annotated.last;
  final vToday = verified.isEmpty ? 0 : verified.last;
  final unassigned = batches.fold<int>(0, (s, b) => s + b.i('unassigned'));
  final mostUnassigned = batches.isEmpty ? null : (List.of(batches)..sort((a, b) => b.i('unassigned') - a.i('unassigned'))).first;
  void openBatch(J b) => push(BatchDetailScreen(batchId: b.i('id'), name: b.s('name')));
  final assign = unassigned > 0 && mostUnassigned != null
      ? ('Assign from ${mostUnassigned.s('name')}', () => openBatch(mostUnassigned))
      : ('Add a batch', () => openSection(Section.batches));

  for (final b in d.l('failed_batches')) {
    items.add(_Item(2, 'The import of "${b.s('name')}" failed', 'Its images are not available to the team.', 'Open the batch', () => openBatch(b)));
  }
  for (final r in d.l('training').where((r) => r.s('status') == 'failed')) {
    items.add(_Item(2, 'Training run ${r.i('number')} failed', 'Job "${r.s('job')}". It was not started again.', 'Open Training',
        Section.main(role) == 'training' ? () => openSection(Section.work) : null));
  }

  // People with too little work, soonest first.
  final short = people.where((a) => a.i('per_day') > 0 && (a.i('not_started') + a.i('in_progress')) / a.i('per_day') < 2).toList()
    ..sort((a, b) => (a.i('not_started') + a.i('in_progress')) - (b.i('not_started') + b.i('in_progress')));
  for (final a in short) {
    final left = a.i('not_started') + a.i('in_progress');
    final when = left == 0
        ? 'has no images left'
        : left / a.i('per_day') < 1
            ? 'runs out of images today'
            : 'runs out of images tomorrow';
    items.add(_Item(
      1,
      '${a.s('name')} $when',
      '${_plural(left, 'image', 'images')} left, at about ${_num(a.i('per_day'))} a day.'
          '${unassigned > 0 ? '' : ' No image is unassigned, so move some from another person or add a batch.'}',
      assign.$1,
      assign.$2,
    ));
  }

  // Review against annotation.
  final waiting = batches.where((b) => b.i('review') > 0).toList();
  if (waiting.isNotEmpty) {
    final total = waiting.fold<int>(0, (s, b) => s + b.i('review'));
    final withAge = waiting.where((b) => b.ns('review_oldest') != null).toList()
      ..sort((a, b) => a.s('review_oldest').compareTo(b.s('review_oldest')));
    final oldest = withAge.firstOrNull;
    final target = oldest ?? waiting.first;
    final ageH = oldest == null ? 0.0 : DateTime.now().difference(DateTime.parse(oldest.s('review_oldest')).toLocal()).inMinutes / 60;
    final pace = d.i('verified_usual_day');
    final behind = ageH > 24 || today > vToday * 1.5 || (pace > 0 && total > pace);
    final parts = ['${_num(today)} annotated and ${_num(vToday)} verified today.'];
    if (oldest != null) parts.add('The oldest image has waited ${_waited(oldest.s('review_oldest'))}.');
    if (pace > 0) parts.add('At the usual ${_num(pace)} a day, the queue takes about ${_workLeft(total, pace)} to clear.');
    items.add(_Item(
      behind ? 1 : 0,
      behind
          ? 'Review is falling behind: ${_plural(total, 'image waits', 'images wait')}'
          : '${_plural(total, 'image waits', 'images wait')} for review',
      parts.join(' '),
      'Review ${target.s('name')}',
      () => openBatch(target),
    ));
  }

  // People far below their own usual pace.
  final idle = people.where((a) => a.i('today') == 0 && a.i('usual_by_now') >= 40 && a.i('not_started') + a.i('in_progress') > 0).toList();
  if (idle.isNotEmpty) {
    items.add(_Item(
      1,
      '${_names([for (final a in idle) a.s('name')])} ${idle.length == 1 ? 'has' : 'have'} not finished an image today',
      '${idle.map((a) => '${a.s('name')} has usually done ${_num(a.i('usual_by_now'))} by now.').join(' ')} '
          'Work done offline shows up when the app syncs.',
      'Open users',
      () => openSection(Section.users),
    ));
  }
  final slow = people.where((a) => a.i('today') > 0 && a.i('usual_by_now') >= 40 && a.i('today') < a.i('usual_by_now') * 0.6).toList();
  if (slow.isNotEmpty) {
    items.add(_Item(
      1,
      '${_names([for (final a in slow) a.s('name')])} ${slow.length == 1 ? 'is' : 'are'} well below the usual pace',
      slow.map((a) => '${a.s('name')}: ${_num(a.i('today'))} so far, usually ${_num(a.i('usual_by_now'))} by now.').join(' '),
      'Open analytics',
      () => push(const AnalyticsScreen()),
    ));
  }

  final flaggedPeople = people.where((a) => a.i('flagged') > 0).toList()..sort((a, b) => b.i('flagged') - a.i('flagged'));
  if (d.i('flagged') > 0) {
    items.add(_Item(
      1,
      '${_plural(d.i('flagged'), 'flagged image is', 'flagged images are')} not fixed yet',
      flaggedPeople.isNotEmpty
          ? 'With ${flaggedPeople.map((a) => '${a.s('name')} (${a.i('flagged')})').join(', ')}.'
          : 'They are not assigned to anyone.',
      'Open analytics',
      () => push(const AnalyticsScreen()),
    ));
  }

  final opened = people.where((a) => a.i('in_progress') > 0).toList()..sort((a, b) => b.i('in_progress') - a.i('in_progress'));
  final openedTotal = opened.fold<int>(0, (s, a) => s + a.i('in_progress'));
  if (openedTotal > math.max(200, today) && batches.isNotEmpty) {
    final most = (List.of(batches)..sort((a, b) => b.i('in_progress') - a.i('in_progress'))).first;
    items.add(_Item(
      0,
      '${_num(openedTotal)} images were opened and not finished',
      'Most are with ${opened.take(3).map((a) => '${a.s('name')} (${_num(a.i('in_progress'))})').join(', ')}. '
          'An image counts as done only when the annotator finishes it.',
      'Open ${most.s('name')}',
      () => openBatch(most),
    ));
  }
  if (unassigned > 0 && mostUnassigned != null) {
    items.add(_Item(0, '${_plural(unassigned, 'image is', 'images are')} not assigned to anyone', 'Most are in ${mostUnassigned.s('name')}.',
        assign.$1, assign.$2));
  }
  for (final b in d.l('busy_batches')) {
    items.add(_Item(0, '"${b.s('name')}" is being imported', 'Step: ${b.s('status').replaceAll('_', ' ')}.', 'Watch it',
        () => push(BatchProgressScreen(batchId: b.i('id'), name: b.s('name')))));
  }
  return items;
}

class _Decisions extends StatelessWidget {
  final List<_Item> items;
  const _Decisions({required this.items});

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    final tt = Theme.of(context).textTheme;
    Color tone(int level) => switch (level) {
          2 => cs.error,
          1 => cs.inProgress,
          _ => cs.outline,
        };
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      const SectionTitle('Needs a decision'),
      if (items.isEmpty)
        Grouped(children: [
          ListTile(
            leading: CircleAvatar(backgroundColor: cs.verified.withValues(alpha: 0.16), child: Icon(Icons.task_alt_rounded, color: cs.verified)),
            title: const Text('Nothing needs you right now'),
            subtitle: const Text('Everyone has work and the review queue is under control.'),
          ),
        ])
      else
        Grouped(children: [
          for (final it in items)
            InkWell(
              onTap: it.onTap,
              child: IntrinsicHeight(
                child: Row(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                  Container(width: 5, color: tone(it.level)),
                  Expanded(
                    child: Padding(
                      padding: const EdgeInsets.fromLTRB(16, 12, 16, 12),
                      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                        Text(it.title, style: tt.titleSmall),
                        const SizedBox(height: 2),
                        Text(it.text, style: tt.bodySmall!.copyWith(color: cs.onSurfaceVariant)),
                        if (it.onTap != null) ...[
                          const SizedBox(height: 4),
                          Text(it.action, style: tt.labelLarge!.copyWith(color: cs.primary)),
                        ],
                      ]),
                    ),
                  ),
                ]),
              ),
            ),
        ]),
    ]);
  }
}

class _TrainingLine extends StatelessWidget {
  final J r;
  const _TrainingLine({required this.r});

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    final tt = Theme.of(context).textTheme;
    final queued = r.s('status') == 'queued';
    final epochs = r.i('epochs');
    return Padding(
      padding: const EdgeInsets.fromLTRB(16, 0, 16, 8),
      child: Container(
        padding: const EdgeInsets.all(14),
        decoration: BoxDecoration(color: cs.secondaryContainer, borderRadius: BorderRadius.circular(Corners.l)),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Row(children: [
            Icon(Icons.model_training_rounded, color: cs.onSecondaryContainer),
            const SizedBox(width: 10),
            Expanded(
              child: Text(
                'Training run ${r.i('number')} of ${r.s('job')} '
                '${queued ? 'waits for a GPU.' : 'is at epoch ${r.i('epoch')} of $epochs.'}',
                style: tt.bodyMedium!.copyWith(color: cs.onSecondaryContainer),
              ),
            ),
          ]),
          if (!queued && epochs > 0) ...[
            const SizedBox(height: 8),
            ProgressBar(value: (r.i('epoch') / epochs).clamp(0, 1), color: cs.secondary, track: cs.onSecondaryContainer.withValues(alpha: 0.16)),
          ],
        ]),
      ),
    );
  }
}

// ---------------------------------------------------------------------------
// Today, person by person. A row of hour cells: darker means more images in that hour.
// ---------------------------------------------------------------------------

/// The hours to show: the working day, made wider when someone worked early or late.
List<int> _range(List<Map<int, int>> maps, int nowHour) {
  var first = 9, last = math.max(17, nowHour);
  for (final m in maps) {
    for (final h in m.keys) {
      first = math.min(first, h);
      last = math.max(last, h);
    }
  }
  return [for (var h = first; h <= last; h++) h];
}

class _Shift extends StatelessWidget {
  final J d;
  const _Shift({required this.d});

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    final tt = Theme.of(context).textTheme;
    final people = d.l('annotators');
    final reviewers = d.l('reviewers');
    final nowHour = DateTime.now().hour;
    final range = _range([for (final p in [...people, ...reviewers]) _hours(p)], nowHour);
    final max = [for (final p in people) ..._hours(p).values].fold<int>(1, math.max);
    final rMax = [for (final p in reviewers) ..._hours(p).values].fold<int>(1, math.max);

    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      const SectionTitle('Today, person by person'),
      if (people.isEmpty && reviewers.isEmpty)
        Padding(
          padding: const EdgeInsets.symmetric(horizontal: 24),
          child: Text('Nobody has images assigned. Open a batch to assign some.', style: tt.bodyMedium),
        )
      else ...[
        Padding(
          padding: const EdgeInsets.fromLTRB(24, 0, 24, 10),
          child: Text('A cell is the images finished in that hour, from ${_hourLabel(range.first)} to ${_hourLabel(range.last)}. '
              'Darker means more.',
              style: tt.bodySmall!.copyWith(color: cs.onSurfaceVariant)),
        ),
        Grouped(children: [
          for (final p in people) _PersonRow(p: p, range: range, max: max, nowHour: nowHour),
          for (final p in reviewers) _PersonRow(p: p, range: range, max: rMax, nowHour: nowHour, reviewer: true),
        ]),
      ],
    ]);
  }
}

class _PersonRow extends StatelessWidget {
  final J p;
  final List<int> range;
  final int max, nowHour;
  final bool reviewer;
  const _PersonRow({required this.p, required this.range, required this.max, required this.nowHour, this.reviewer = false});

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    final tt = Theme.of(context).textTheme;
    final hours = _hours(p);
    final left = p.i('not_started') + p.i('in_progress');
    final perDay = p.i('per_day');
    final short = !reviewer && perDay > 0 && left / perDay < 2;
    final usual = p.i('usual_by_now');
    final base = reviewer ? cs.verified : cs.primary;
    return Padding(
      padding: const EdgeInsets.fromLTRB(16, 12, 16, 12),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Row(children: [
          Expanded(
            child: Text.rich(
              TextSpan(children: [
                TextSpan(text: p.s('name'), style: tt.titleSmall),
                if (reviewer) TextSpan(text: '  reviewer', style: tt.labelSmall!.copyWith(color: cs.verified)),
              ]),
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
            ),
          ),
          if (p.i('flagged') > 0) ...[
            StatusChip('${p.i('flagged')} flagged', color: cs.inProgress),
            const SizedBox(width: 8),
          ],
          Text(_num(p.i('today')), style: tabular(emphasized(tt.titleLarge!))),
        ]),
        const SizedBox(height: 8),
        // Hour cells
        Row(children: [
          for (final h in range)
            Expanded(
              child: Padding(
                padding: const EdgeInsets.symmetric(horizontal: 1),
                child: Tooltip(
                  message: '${_hourLabel(h)}: ${_plural(hours[h] ?? 0, 'image', 'images')}',
                  child: Container(
                    height: 16,
                    decoration: BoxDecoration(
                      color: h > nowHour
                          ? Colors.transparent
                          : (hours[h] ?? 0) == 0
                              ? cs.surfaceContainerHighest
                              : base.withValues(alpha: 0.25 + 0.75 * ((hours[h] ?? 0) / math.max(max, 1)).clamp(0, 1)),
                      border: h > nowHour ? Border.all(color: cs.outlineVariant) : null,
                      borderRadius: BorderRadius.circular(3),
                    ),
                  ),
                ),
              ),
            ),
        ]),
        const SizedBox(height: 8),
        if (reviewer)
          Text('${_plural(p.i('today'), 'image', 'images')} verified today. Last ${_ago(p.s('last'))}.',
              style: tt.bodySmall!.copyWith(color: cs.onSurfaceVariant))
        else ...[
          if (usual > 0) _Pace(today: p.i('today'), usual: usual),
          const SizedBox(height: 4),
          Text(
            [
              '${_num(left)} left',
              if (perDay > 0) 'enough for ${_workLeft(left, perDay)}',
              p.ns('last') != null ? 'last image ${_ago(p.s('last'))}' : 'none today',
            ].join(', '),
            style: tt.bodySmall!.copyWith(color: short ? cs.inProgress : cs.onSurfaceVariant, fontWeight: short ? FontWeight.w600 : null),
          ),
        ],
      ]),
    );
  }
}

/// Today against what this person has usually done by this time of day.
class _Pace extends StatelessWidget {
  final int today, usual;
  const _Pace({required this.today, required this.usual});

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    final tt = Theme.of(context).textTheme;
    final part = today / usual;
    final low = part < 0.6;
    final text = part >= 1 ? '+${((part - 1) * 100).round()}%' : '-${((1 - part) * 100).round()}%';
    return Row(children: [
      Expanded(
        child: LayoutBuilder(builder: (_, c) {
          final w = c.maxWidth;
          return SizedBox(
            height: 10,
            child: Stack(clipBehavior: Clip.none, children: [
              Container(decoration: BoxDecoration(color: cs.surfaceContainerHighest, borderRadius: BorderRadius.circular(5))),
              Container(
                width: w * math.min(part / 1.5, 1),
                decoration: BoxDecoration(color: low ? cs.inProgress : cs.primary, borderRadius: BorderRadius.circular(5)),
              ),
              // The line marks the usual amount.
              Positioned(left: w / 1.5, top: -2, bottom: -2, child: Container(width: 2, color: cs.onSurface)),
            ]),
          );
        }),
      ),
      const SizedBox(width: 10),
      SizedBox(
        width: 120,
        child: Text('$text, usually ${_num(usual)}',
            style: tabular(tt.labelMedium!.copyWith(color: low ? cs.inProgress : cs.onSurfaceVariant)), textAlign: TextAlign.end),
      ),
    ]);
  }
}

// ---------------------------------------------------------------------------
// Open work per project. One bar per project, split by stage.
// ---------------------------------------------------------------------------

List<(String, String, Color)> _stages(ColorScheme cs) => [
      ('unassigned', 'Not assigned', cs.outlineVariant),
      ('assigned', 'Assigned, not started', cs.outline),
      ('in_progress', 'Opened, not finished', cs.inProgress),
      ('review', 'Waiting for review', cs.primary),
      ('verified', 'Verified', cs.verified),
      ('skipped', 'Skipped', cs.verified.withValues(alpha: 0.4)),
    ];

class _StageBar extends StatelessWidget {
  final J row;
  final double height;
  const _StageBar({required this.row, this.height = 12});

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    final total = math.max(row.i('total'), 1);
    final parts = [for (final s in _stages(cs)) if (row.i(s.$1) > 0) (row.i(s.$1), s.$3)];
    final rest = ((total - parts.fold<int>(0, (s, e) => s + e.$1)) * 1000 / total).round();
    return ClipRRect(
      borderRadius: BorderRadius.circular(height / 2),
      child: Container(
        height: height,
        color: cs.surfaceContainerHighest,
        child: Row(children: [
          for (final (n, c) in parts) Flexible(flex: math.max(1, (n * 1000 / total).round()), child: Container(color: c)),
          if (rest > 0) Flexible(flex: rest, child: const SizedBox()),
        ]),
      ),
    );
  }
}

class _OpenWork extends StatelessWidget {
  final J d;
  const _OpenWork({required this.d});

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    final tt = Theme.of(context).textTheme;
    final projects = d.l('projects');
    final open = projects.fold<int>(0, (s, p) => s + p.i('unassigned') + p.i('assigned') + p.i('in_progress'));
    final worked = _ints(d, 'annotated_per_day');
    final lastWeek = worked.length > 1 ? worked.sublist(math.max(0, worked.length - 8), worked.length - 1).where((n) => n > 0).toList() : <int>[];
    final pace = lastWeek.isEmpty ? 0 : (lastWeek.fold<int>(0, (a, b) => a + b) / lastWeek.length).round();
    final used = _stages(cs).where((s) => projects.any((p) => p.i(s.$1) > 0)).toList();
    final done = d.o('done');

    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      const SectionTitle('Open work'),
      if (projects.isEmpty)
        Padding(
          padding: const EdgeInsets.symmetric(horizontal: 24),
          child: Text('Every image is verified. Add a batch to give the team new work.', style: tt.bodyMedium),
        )
      else ...[
        Padding(
          padding: const EdgeInsets.fromLTRB(24, 0, 24, 8),
          child: Text(
            '${_plural(open, 'image is', 'images are')} still to annotate.'
            '${pace > 0 && open > 0 ? ' The team did about ${_num(pace)} a day last week, so that is about ${_plural((open / pace).ceil(), 'working day', 'working days')}.' : ''}',
            style: tt.bodyMedium,
          ),
        ),
        Padding(
          padding: const EdgeInsets.fromLTRB(24, 0, 24, 12),
          child: Wrap(spacing: 14, runSpacing: 6, children: [
            for (final s in used)
              Row(mainAxisSize: MainAxisSize.min, children: [
                Container(width: 10, height: 10, decoration: BoxDecoration(color: s.$3, borderRadius: BorderRadius.circular(2))),
                const SizedBox(width: 6),
                Text(s.$2, style: tt.labelMedium),
              ]),
          ]),
        ),
        for (final p in projects)
          ChartCard(
            title: p.s('name'),
            sub: '${_num(p.i('verified') + p.i('skipped'))} of ${_num(p.i('total'))} done',
            child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
              _StageBar(row: p),
              const SizedBox(height: 10),
              for (final b in p.l('batches').take(5))
                InkWell(
                  borderRadius: BorderRadius.circular(Corners.s),
                  onTap: () => push(BatchDetailScreen(batchId: b.i('id'), name: b.s('name'))),
                  child: Padding(
                    padding: const EdgeInsets.symmetric(vertical: 6),
                    child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                      Row(children: [
                        Expanded(child: Text(b.s('name'), style: tt.bodyMedium, maxLines: 1, overflow: TextOverflow.ellipsis)),
                        Text(
                          [
                            if (b.i('unassigned') + b.i('assigned') + b.i('in_progress') > 0)
                              '${_num(b.i('unassigned') + b.i('assigned') + b.i('in_progress'))} to annotate',
                            if (b.i('review') > 0) '${_num(b.i('review'))} to review',
                          ].join(', '),
                          style: tabular(tt.labelMedium!.copyWith(color: cs.onSurfaceVariant)),
                        ),
                      ]),
                      const SizedBox(height: 4),
                      _StageBar(row: b, height: 6),
                    ]),
                  ),
                ),
              if (p.l('batches').length > 5)
                Text('and ${_plural(p.l('batches').length - 5, 'more batch', 'more batches')} with open work',
                    style: tt.bodySmall!.copyWith(color: cs.onSurfaceVariant)),
            ]),
          ),
      ],
      if (done.i('images') > 0)
        Padding(
          padding: const EdgeInsets.fromLTRB(24, 4, 24, 0),
          child: Text('${_plural(done.i('batches'), 'other batch is', 'other batches are')} finished (${_num(done.i('images'))} images).',
              style: tt.bodySmall!.copyWith(color: cs.onSurfaceVariant)),
        ),
    ]);
  }
}

// ---------------------------------------------------------------------------
// Last 14 days: annotated and verified, side by side per day.
// ---------------------------------------------------------------------------

class _History extends StatelessWidget {
  final J d;
  const _History({required this.d});

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    final tt = Theme.of(context).textTheme;
    final a = _ints(d, 'annotated_per_day'), v = _ints(d, 'verified_per_day');
    final days = d.strs('days');
    final none = a.every((n) => n == 0) && v.every((n) => n == 0);
    const wd = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
    return Padding(
      padding: const EdgeInsets.only(top: 24),
      child: ChartCard(
        title: 'Last 14 days',
        sub: '${_num(a.fold<int>(0, (s, n) => s + n))} annotated, ${_num(v.fold<int>(0, (s, n) => s + n))} verified',
        child: none
            ? Text('No image was finished in the last 14 days.', style: tt.bodyMedium)
            : Column(children: [
                SizedBox(
                  height: 120,
                  child: TweenAnimationBuilder<double>(
                    tween: Tween(begin: 0, end: 1),
                    duration: motion(context, 900),
                    curve: Curves.easeOutCubic,
                    builder: (_, t, _) => CustomPaint(size: Size.infinite, painter: _DayPainter(a, v, cs.primary, cs.verified, t)),
                  ),
                ),
                const SizedBox(height: 4),
                Row(children: [
                  for (var i = 0; i < days.length; i++)
                    Expanded(
                      child: Text(
                        i == days.length - 1 ? 'Today' : wd[(DateTime.tryParse(days[i])?.weekday ?? 1) - 1],
                        textAlign: TextAlign.center,
                        style: tt.labelSmall!.copyWith(
                          color: i == days.length - 1 ? cs.onSurface : cs.onSurfaceVariant,
                          fontWeight: i == days.length - 1 ? FontWeight.w700 : null,
                        ),
                        maxLines: 1,
                        overflow: TextOverflow.visible,
                        softWrap: false,
                      ),
                    ),
                ]),
                const SizedBox(height: 10),
                Row(children: [
                  for (final (n, c) in [('Annotated', cs.primary), ('Verified', cs.verified)]) ...[
                    Container(width: 10, height: 10, decoration: BoxDecoration(color: c, shape: BoxShape.circle)),
                    const SizedBox(width: 6),
                    Text(n, style: tt.labelMedium),
                    const SizedBox(width: 14),
                  ],
                ]),
              ]),
      ),
    );
  }
}

class _DayPainter extends CustomPainter {
  final List<int> a, v;
  final Color ca, cv;
  final double t;
  _DayPainter(this.a, this.v, this.ca, this.cv, this.t);

  @override
  void paint(Canvas canvas, Size size) {
    final n = math.max(a.length, v.length);
    if (n == 0) return;
    final top = [...a, ...v].fold<int>(1, math.max);
    final slot = size.width / n;
    final w = math.min(10.0, (slot - 4) / 2);
    void bar(double x, int value, Color c) {
      if (value == 0) return;
      final h = math.max(2.0, size.height * value / top * t);
      canvas.drawRRect(
        RRect.fromRectAndCorners(Rect.fromLTWH(x, size.height - h, w, h), topLeft: const Radius.circular(3), topRight: const Radius.circular(3)),
        Paint()..color = c,
      );
    }

    for (var i = 0; i < n; i++) {
      final mid = slot * i + slot / 2;
      bar(mid - w - 0.5, i < a.length ? a[i] : 0, ca);
      bar(mid + 0.5, i < v.length ? v[i] : 0, cv);
    }
  }

  @override
  bool shouldRepaint(_DayPainter o) => o.t != t || o.a != a || o.v != v;
}
