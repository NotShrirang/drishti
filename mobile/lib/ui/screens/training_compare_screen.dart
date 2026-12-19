// Compare runs: the runs of one project in one chart. Port of the webapp Compare tab.
// Pick the project and the number to compare (like mAP50-95 or the validation loss).
// Each ticked run is one line, with the number of each epoch. Below the chart is the
// list of runs with their best value. The page reloads every 10 seconds while a run works.

import 'package:material_ui/material_ui.dart';

import '../../data/api.dart';
import '../../main.dart';
import '../../nav.dart';
import '../widgets/page.dart';
import '../widgets/training_charts.dart';
import '../widgets/training_parts.dart';
import 'training_run_screen.dart';

/// (key, label, higher is better) of the numbers a box model can compare.
const _detectMetrics = [
  ('metrics/mAP50-95(B)', 'mAP50-95', true),
  ('metrics/mAP50(B)', 'mAP50', true),
  ('metrics/precision(B)', 'Precision', true),
  ('metrics/recall(B)', 'Recall', true),
  ('val/box_loss', 'Val box loss', false),
  ('val/cls_loss', 'Val class loss', false),
  ('val/dfl_loss', 'Val DFL loss', false),
  ('train/box_loss', 'Train box loss', false),
  ('train/cls_loss', 'Train class loss', false),
  ('lr/pg0', 'Learning rate', false),
];

const _classifyMetrics = [
  ('metrics/accuracy_top1', 'Top-1 accuracy', true),
  ('metrics/accuracy_top5', 'Top-5 accuracy', true),
  ('val/loss', 'Validation loss', false),
  ('train/loss', 'Training loss', false),
  ('lr/pg0', 'Learning rate', false),
];

class TrainingCompareScreen extends StatefulWidget {
  /// The project group to show first. Null shows the project with the newest run.
  final String? group;
  const TrainingCompareScreen({super.key, this.group});

  @override
  State<TrainingCompareScreen> createState() => _TrainingCompareScreenState();
}

class _TrainingCompareScreenState extends State<TrainingCompareScreen> with Polls {
  J? _data;
  Object? _error;
  bool _fromCache = false;
  String? _group;
  String? _metric;
  Set<int>? _picked;

  @override
  Duration get every => const Duration(seconds: 10);

  @override
  bool get pollNow => _data != null && _data!.l('runs').any(runIsActive);

  @override
  void initState() {
    super.initState();
    _group = widget.group;
    _load();
  }

  Future<void> _load() async {
    final app = AppScope.read(context);
    try {
      final (d, c) = await app.fetch('/training/compare/', {'group': _group});
      if (!mounted) return;
      setState(() {
        _apply(J.of(d));
        _fromCache = c;
        _error = null;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() => _error = _data == null ? e : null);
      if (_data != null) app.showToast(errText(e), error: true);
    }
  }

  void _apply(J d) {
    final changed = _data?.s('group') != d.s('group');
    _data = d;
    _group = d.ns('group');
    if (changed || _picked == null) {
      // The newest 5 runs with numbers are ticked at first.
      _picked = d.l('runs').where((r) => r.l('metrics').isNotEmpty).take(5).map((r) => r.i('id')).toSet();
      _metric = null;
    }
  }

  @override
  Future<void> poll() async {
    final d = await AppScope.read(context).req((a) => a.get('/training/compare/', {'group': _group}));
    if (mounted) setState(() => _apply(J.of(d)));
  }

  Future<void> _pickGroup(String? key) async {
    if (key == null || key == _group) return;
    setState(() {
      _group = key;
      _data = null;
      _picked = null;
    });
    await _load();
  }

  @override
  Widget build(BuildContext context) {
    final d = _data;
    return DrishtiPage(
      title: 'Compare runs',
      subtitle: 'The runs of one project, epoch by epoch.',
      onRefresh: _load,
      slivers: [
        if (_fromCache) const SliverToBoxAdapter(child: OfflineNote()),
        if (d == null && _error == null)
          loadingSliver()
        else if (d == null)
          messageSliver(Message.error(_error!, onRetry: _load))
        else if (d.l('groups').isEmpty)
          messageSliver(const Message(icon: Icons.stacked_line_chart_rounded, title: 'No runs yet', body: 'Run a job first.'))
        else
          SliverToBoxAdapter(child: _body(d)),
      ],
    );
  }

  Widget _body(J d) {
    final cs = Theme.of(context).colorScheme;
    final tt = Theme.of(context).textTheme;
    final runs = d.l('runs');
    final classify = runs.isNotEmpty && runs.first.s('task') == 'classify';
    final metrics = classify ? _classifyMetrics : _detectMetrics;
    final metric = metrics.firstWhere((m) => m.$1 == _metric, orElse: () => metrics.first);
    final colorOf = {for (final (i, r) in runs.indexed) r.i('id'): runColors[i % runColors.length]};
    final picked = _picked ?? {};
    final lines = [
      for (final r in runs)
        if (picked.contains(r.i('id')))
          (ChartLine(metric.$1, 'Run ${r.i('number')}', colorOf[r.i('id')]!), spotsOf(withEpochSeconds(r.l('metrics')), metric.$1)),
    ];
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      Padding(
        padding: const EdgeInsets.fromLTRB(16, 0, 16, 12),
        child: DropdownButtonFormField<String>(
          key: ValueKey(_group),
          initialValue: _group,
          isExpanded: true,
          decoration: const InputDecoration(labelText: 'Project'),
          items: [
            for (final g in d.l('groups'))
              DropdownMenuItem(value: g.s('key'), child: Text('${g.s('name')} (${g.i('run_count')} runs)', overflow: TextOverflow.ellipsis)),
          ],
          onChanged: _pickGroup,
        ),
      ),
      SingleChildScrollView(
        scrollDirection: Axis.horizontal,
        padding: const EdgeInsets.fromLTRB(16, 0, 16, 12),
        child: Row(children: [
          for (final m in metrics)
            Padding(
              padding: const EdgeInsets.only(right: 6),
              child: ChoiceChip(
                label: Text(m.$2),
                selected: m.$1 == metric.$1,
                onSelected: (_) => setState(() => _metric = m.$1),
              ),
            ),
        ]),
      ),
      TrainingCard(
        title: metric.$2,
        sub: metric.$3 ? 'Higher is better.' : 'Lower is better.',
        child: lines.isEmpty
            ? Text('Tick runs below to draw them.', style: tt.bodyMedium!.copyWith(color: cs.onSurfaceVariant))
            : EpochChart(lines: lines, height: 220),
      ),
      if (d.i('left_out') > 0)
        Padding(
          padding: const EdgeInsets.fromLTRB(24, 0, 24, 8),
          child: Text('Only the newest ${d.i('limit')} runs are here. ${d.i('left_out')} older runs are left out.',
              style: tt.bodySmall!.copyWith(color: cs.onSurfaceVariant)),
        ),
      SectionTitle('Runs (${runs.length})'),
      Padding(
        padding: const EdgeInsets.symmetric(horizontal: 16),
        child: Column(children: [
          for (final (i, r) in runs.indexed) _runRow(r, i, runs.length, colorOf[r.i('id')]!, metric),
        ]),
      ),
    ]);
  }

  Widget _runRow(J r, int i, int n, Color color, (String, String, bool) metric) {
    final cs = Theme.of(context).colorScheme;
    final tt = Theme.of(context).textTheme;
    final id = r.i('id');
    final on = _picked?.contains(id) ?? false;
    final values = [
      for (final m in r.l('metrics'))
        if (m[metric.$1] is num) (m[metric.$1] as num).toDouble(),
    ];
    final best = values.isEmpty ? null : values.reduce((a, b) => metric.$3 ? (a > b ? a : b) : (a < b ? a : b));
    final (label, statusColor, _) = runStatus(cs, r.s('status'));
    final p = r.o('params');
    final info = [
      label,
      if (best != null) '${metric.$3 ? 'best' : 'lowest'} ${fmtMetric(best)}',
      if (r.ns('model') != null) baseModelLabel(r.s('model')),
      if (p.has('epochs')) '${r.l('metrics').length} of ${p.s('epochs')} epochs',
      if (p.has('imgsz')) 'size ${p.s('imgsz')}',
      if (r['train_images'] is num) '${r.i('train_images')} train, ${r.i('val_images')} val images',
    ].join(', ');
    return Padding(
      padding: const EdgeInsets.only(bottom: 2),
      child: Material(
        color: cs.surfaceContainerLow,
        borderRadius: groupRadius(i, n),
        clipBehavior: Clip.antiAlias,
        child: InkWell(
          onTap: () => setState(() => on ? _picked!.remove(id) : (_picked ??= {}).add(id)),
          child: Padding(
            padding: const EdgeInsets.fromLTRB(4, 6, 4, 6),
            child: Row(children: [
              Checkbox(
                value: on,
                activeColor: color,
                side: BorderSide(color: color, width: 2),
                onChanged: (_) => setState(() => on ? _picked!.remove(id) : (_picked ??= {}).add(id)),
              ),
              Expanded(
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text('${r.s('job_name')}, run ${r.i('number')}', style: tt.titleSmall, maxLines: 1, overflow: TextOverflow.ellipsis),
                  Text(info, style: tt.bodySmall!.copyWith(color: statusColor == cs.error ? cs.error : cs.onSurfaceVariant)),
                ]),
              ),
              IconButton(
                tooltip: 'Open run',
                onPressed: () => push(TrainingRunScreen(runId: id)),
                icon: const Icon(Icons.chevron_right_rounded),
              ),
            ]),
          ),
        ),
      ),
    );
  }
}
