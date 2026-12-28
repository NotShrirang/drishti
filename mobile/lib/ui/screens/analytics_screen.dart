// Analytics. Port of the webapp Analytics page (ML engineers and super admins only).
// GET /analytics/?range=&aggregate=

import 'package:material_ui/material_ui.dart';

import '../../data/api.dart';
import '../theme.dart';
import '../widgets/brand.dart';
import '../widgets/charts.dart';
import '../widgets/page.dart';

// Short labels: the two pickers share one row on a phone.
const _ranges = [
  ('1h', '1 hour'), ('6h', '6 hours'), ('12h', '12 hours'), ('24h', '24 hours'), ('48h', '2 days'),
  ('7d', '7 days'), ('14d', '14 days'), ('30d', '30 days'), ('90d', '90 days'), ('180d', '6 months'),
  ('1y', '1 year'), ('2y', '2 years'), ('5y', '5 years'), ('10y', '10 years'), ('all', 'All time'),
];

const _aggs = [
  ('1min', 'Minute'), ('5min', '5 min'), ('15min', '15 min'), ('30min', '30 min'), ('1hour', 'Hour'),
  ('3hour', '3 hours'), ('6hour', '6 hours'), ('12hour', '12 hours'), ('1day', 'Day'), ('1week', 'Week'),
  ('2week', '2 weeks'), ('1month', 'Month'), ('3month', 'Quarter'), ('6month', '6 months'), ('1year', 'Year'),
];

class AnalyticsScreen extends StatefulWidget {
  const AnalyticsScreen({super.key});

  @override
  State<AnalyticsScreen> createState() => _AnalyticsScreenState();
}

class _AnalyticsScreenState extends State<AnalyticsScreen> with Loads {
  String _range = '30d', _agg = '1day';

  @override
  String get path => '/analytics/';
  @override
  Map<String, Object?> get query => {'range': _range, 'aggregate': _agg};

  void _set(String? r, String? a) {
    setState(() {
      if (r != null) _range = r;
      if (a != null) _agg = a;
      data = null;
      error = null;
    });
    load();
  }

  /// Short x-axis label for a period, by the grouping unit.
  String _label(String iso) {
    final t = DateTime.tryParse(iso)?.toLocal();
    if (t == null) return iso;
    const m = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    String two(int v) => v.toString().padLeft(2, '0');
    if (_agg.endsWith('min') || _agg.endsWith('hour')) return '${two(t.hour)}:${two(t.minute)}';
    if (_agg.endsWith('month')) return '${m[t.month - 1]} ${t.year % 100}';
    if (_agg.endsWith('year')) return '${t.year}';
    return '${t.day} ${m[t.month - 1]}';
  }

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    final tt = Theme.of(context).textTheme;
    final d = data == null ? null : J.of(data);
    return DrishtiPage(
      title: 'Analytics',
      subtitle: 'How the team is doing.',
      onRefresh: load,
      maxWidth: 1000,
      slivers: [
        SliverToBoxAdapter(
          child: Padding(
            padding: const EdgeInsets.fromLTRB(16, 0, 16, 12),
            child: Row(children: [
              Expanded(
                child: DropdownMenu<String>(
                  expandedInsets: EdgeInsets.zero,
                  label: const Text('Last'),
                  initialSelection: _range,
                  leadingIcon: const Icon(Icons.date_range_rounded),
                  onSelected: (v) => _set(v, null),
                  dropdownMenuEntries: [for (final (k, l) in _ranges) DropdownMenuEntry(value: k, label: l)],
                ),
              ),
              const SizedBox(width: 10),
              Expanded(
                child: DropdownMenu<String>(
                  expandedInsets: EdgeInsets.zero,
                  label: const Text('One point per'),
                  initialSelection: _agg,
                  leadingIcon: const Icon(Icons.view_week_rounded),
                  onSelected: (v) => _set(null, v),
                  dropdownMenuEntries: [for (final (k, l) in _aggs) DropdownMenuEntry(value: k, label: l)],
                ),
              ),
            ]),
          ),
        ),
        if (fromCache) const SliverToBoxAdapter(child: OfflineNote()),
        if (d == null && error != null)
          messageSliver(Message.error(error!, onRetry: load))
        else if (d == null)
          loadingSliver()
        else ..._body(context, d, cs, tt),
      ],
    );
  }

  List<Widget> _body(BuildContext context, J d, ColorScheme cs, TextTheme tt) {
    final o = d.o('overview'), q = d.o('quality'), tr = d.o('trends');
    List<String> labels(List<J> s) => [for (final p in s) _label(p.s('period'))];
    List<double> vals(List<J> s) => [for (final p in s) p.d('count')];
    final ann = tr.l('annotations'), imgs = tr.l('images'), flagged = tr.l('flagged');
    final people = tr.l('by_annotator');
    final dist = q.o('distribution');
    final byStatus = d.o('batches').o('by_status');
    final active = d.o('batches').l('active');
    final perf = d.l('annotator_performance');
    final qa = d.l('qa_stats');
    // One row per person and task. Classifying is far faster than drawing boxes, so each
    // speed is coloured against the middle speed of its own task.
    String taskOf(J p) => p.s('task').isEmpty ? 'detection' : p.s('task');
    final medians = <String, double>{};
    for (final t in const ['detection', 'classification']) {
      final s = [for (final p in perf) if (taskOf(p) == t && p.d('avg_speed') > 0) p.d('avg_speed')]..sort();
      if (s.isNotEmpty) medians[t] = s[s.length ~/ 2];
    }

    return [
      SliverToBoxAdapter(
        child: StatGrid(tiles: [
          StatTile(label: 'Boxes drawn', value: o.i('total_annotations'), icon: Icons.crop_free_rounded, sub: '+${groupDigits(o.i('recent_annotations_24h'))} today'),
          StatTile(label: 'Images annotated', value: o.i('annotated_images'), icon: Icons.edit_rounded, tone: cs.inProgress, sub: 'of ${groupDigits(o.i('total_images'))}'),
          StatTile(label: 'Images verified', value: o.i('verified_images'), icon: Icons.verified_rounded, tone: cs.verified, sub: '+${groupDigits(o.i('recent_images_24h'))} today'),
          StatTile(label: 'Quality issues', value: q.i('total_issues'), icon: Icons.warning_amber_rounded, tone: cs.error, sub: '${q.d('issue_rate').toStringAsFixed(1)}% of boxes'),
        ]),
      ),
      const SliverToBoxAdapter(child: SizedBox(height: 12)),
      SliverToBoxAdapter(
        child: ChartCard(
          title: 'Boxes drawn over time',
          child: TrendChart(labels: labels(ann), series: [Series('Boxes', cs.primary, vals(ann))]),
        ),
      ),
      SliverToBoxAdapter(
        child: ChartCard(
          title: 'Images finished over time',
          child: TrendChart(labels: labels(imgs), series: [Series('Images', cs.tertiary, vals(imgs))], bars: true),
        ),
      ),
      if (people.isNotEmpty)
        SliverToBoxAdapter(
          child: ChartCard(
            title: 'Activity by annotator',
            child: TrendChart(
              labels: labels(people.first.l('data')),
              series: [for (final p in people) Series(p.s('name'), parseColor(p.s('color'), p.s('name').hashCode), vals(p.l('data')))],
              height: 220,
            ),
          ),
        ),
      SliverToBoxAdapter(
        child: ChartCard(
          title: 'Box quality',
          sub: 'From the last quality checks',
          child: Donut(centerLabel: 'boxes', parts: [
            BarItem('Okay', dist.d('okay'), cs.verified),
            BarItem('Blurry', dist.d('blurry'), cs.inProgress),
            BarItem('Pixelated', dist.d('pixelated'), cs.error),
            BarItem('Too small', dist.d('small_object'), cs.tertiary),
            BarItem('Not checked', dist.d('unknown'), cs.outline),
          ]),
        ),
      ),
      SliverToBoxAdapter(
        child: ChartCard(
          title: 'Boxes per class',
          sub: 'Top 15',
          child: d.l('class_distribution').isEmpty
              ? Text('No boxes yet.', style: tt.bodyMedium)
              : HBars(items: [
                  for (final c in d.l('class_distribution')) BarItem(c.s('name'), c.d('count'), parseColor(c.s('color'), c.s('name').hashCode)),
                ]),
        ),
      ),
      SliverToBoxAdapter(
        child: ChartCard(
          title: 'Flagged images',
          trailing: Wrap(spacing: 6, children: [
            StatusChip('${q.i('flagged_images')} flagged', color: cs.error, icon: Icons.flag_rounded),
            StatusChip('${q.i('rectified_images')} fixed', color: cs.verified, icon: Icons.build_circle_rounded),
          ]),
          child: TrendChart(labels: labels(flagged), series: [Series('Flagged', cs.error, vals(flagged))], height: 160),
        ),
      ),
      SliverToBoxAdapter(
        child: ChartCard(
          title: 'Batches',
          trailing: Wrap(spacing: 6, children: [
            StatusChip('${byStatus.i('ready')} ready', color: cs.primary),
            StatusChip('${byStatus.i('in_progress')} in progress', color: cs.inProgress),
            StatusChip('${byStatus.i('completed')} done', color: cs.verified),
          ]),
          child: active.isEmpty
              ? Text('No active batches.', style: tt.bodyMedium)
              : Column(children: [
                  for (final b in active)
                    Padding(
                      padding: const EdgeInsets.symmetric(vertical: 6),
                      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                        Row(children: [
                          Expanded(child: Text(b.s('name'), style: tt.labelLarge, maxLines: 1, overflow: TextOverflow.ellipsis)),
                          Text('${b.i('done_images')} / ${b.i('active_images')}', style: tabular(tt.labelMedium!)),
                        ]),
                        const SizedBox(height: 6),
                        ProgressBar(value: b.i('active_images') == 0 ? 0 : b.i('done_images') / b.i('active_images')),
                      ]),
                    ),
                ]),
        ),
      ),
      if (perf.isNotEmpty) ...[
        const SliverToBoxAdapter(child: SectionTitle('Annotator speed, per task')),
        SliverPadding(
          padding: const EdgeInsets.symmetric(horizontal: 16),
          sliver: SliverList.builder(
            itemCount: perf.length,
            itemBuilder: (_, i) {
              final p = perf[i];
              final sp = p.d('avg_speed');
              final task = taskOf(p);
              final med = medians[task] ?? sp;
              return Padding(
                padding: const EdgeInsets.only(bottom: 2),
                child: Material(
                  color: cs.surfaceContainerLow,
                  borderRadius: groupRadius(i, perf.length),
                  child: ListTile(
                    leading: CircleAvatar(child: Text('${i + 1}')),
                    title: Text(p.s('name')),
                    subtitle: Text(task == 'classification'
                        ? 'Classification: ${groupDigits(p.i('images'))} images, ${p.d('time_hours').toStringAsFixed(1)} h'
                        : 'Boxes: ${groupDigits(p.i('images'))} images, ${groupDigits(p.i('boxes'))} boxes, ${p.d('time_hours').toStringAsFixed(1)} h'),
                    trailing: StatusChip('${sp.toStringAsFixed(1)} s per image',
                        color: sp <= med ? cs.verified : (sp <= med * 1.5 ? cs.inProgress : cs.error)),
                  ),
                ),
              );
            },
          ),
        ),
      ],
      if (qa.isNotEmpty) ...[
        const SliverToBoxAdapter(child: SectionTitle('Quality by annotator')),
        SliverPadding(
          padding: const EdgeInsets.symmetric(horizontal: 16),
          sliver: SliverList.builder(
            itemCount: qa.length,
            itemBuilder: (_, i) {
              final a = qa[i];
              final r = a.d('error_rate');
              return Padding(
                padding: const EdgeInsets.only(bottom: 2),
                child: Material(
                  color: cs.surfaceContainerLow,
                  borderRadius: groupRadius(i, qa.length),
                  child: ListTile(
                    title: Text(a.s('name').isEmpty ? a.s('username') : a.s('name')),
                    subtitle: Text('${a.i('validated')} checked: ${a.i('blurry')} blurry, ${a.i('pixelated')} pixelated, ${a.i('small_object')} too small'),
                    trailing: StatusChip('${r.toStringAsFixed(1)}%', color: r < 5 ? cs.verified : (r < 15 ? cs.inProgress : cs.error)),
                  ),
                ),
              );
            },
          ),
        ),
      ],
    ];
  }
}
