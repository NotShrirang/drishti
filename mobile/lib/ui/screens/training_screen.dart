// Training: model training jobs and runs. Port of the webapp Training page.
// It shows the GPUs of the trainer in a small card, then the jobs or the runs.
// A job saves which data, model and settings to train with. Each start of a job is a
// run. Tap a job or a run to open it. The lists reload by themselves while a run works.
// Only super admins and ML engineers can use training. The server refuses the others.

import 'package:material_ui/material_ui.dart';

import '../../data/api.dart';
import '../../main.dart';
import '../../nav.dart';
import '../theme.dart';
import '../widgets/nav_bar.dart';
import '../widgets/page.dart';
import '../widgets/training_parts.dart';
import 'training_compare_screen.dart';
import 'training_job_form.dart';
import 'training_job_screen.dart';
import 'training_run_screen.dart';

export 'training_run_screen.dart' show TrainingRunScreen;

class TrainingScreen extends StatefulWidget {
  /// True when it was opened from the drawer: then it has a back button.
  /// False when it is the root of a bottom bar tab.
  final bool pushed;
  const TrainingScreen({super.key, this.pushed = false});

  @override
  State<TrainingScreen> createState() => _TrainingScreenState();
}

class _TrainingScreenState extends State<TrainingScreen> with Polls {
  J? _compute;
  List<J>? _jobs, _runs;
  Object? _error;
  bool _fromCache = false;
  String _view = 'jobs';
  String _status = '';
  int _ticks = 0;

  @override
  Duration get every => const Duration(seconds: 5);

  @override
  void initState() {
    super.initState();
    _loadAll();
  }

  Future<void> _loadAll() async {
    final app = AppScope.read(context);
    try {
      final results = await Future.wait([
        app.fetch('/training/compute/'),
        app.fetch('/training/jobs/'),
        app.fetch('/training/runs/', {'status': _status}),
      ]);
      if (!mounted) return;
      setState(() {
        _compute = J.of(results[0].$1);
        _jobs = listOf(results[1].$1);
        _runs = listOf(results[2].$1);
        _fromCache = results.any((r) => r.$2);
        _error = null;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() => _error = _jobs == null ? e : null);
      if (_jobs != null) app.showToast(errText(e), error: true);
    }
  }

  Future<void> _loadRuns() async {
    final d = await AppScope.read(context).req((a) => a.get('/training/runs/', {'status': _status}));
    if (mounted) setState(() => _runs = listOf(d));
  }

  bool get _anyActive =>
      (_runs ?? const []).any(runIsActive) ||
      (_jobs ?? const []).any((j) => j.l('recent_runs').any(runIsActive));

  /// Every 5 s: the lists while something runs. The GPUs every 10 s.
  @override
  Future<void> poll() async {
    final app = AppScope.read(context);
    _ticks++;
    if (_ticks.isEven) {
      final c = await app.req((a) => a.get('/training/compute/'));
      if (mounted) setState(() => _compute = J.of(c));
    }
    if (!_anyActive || !mounted) return;
    if (_view == 'jobs') {
      final j = await app.req((a) => a.get('/training/jobs/'));
      if (mounted) setState(() => _jobs = listOf(j));
    } else {
      await _loadRuns();
    }
  }

  Future<void> _setStatus(String s) async {
    setState(() => _status = s);
    try {
      await _loadRuns();
    } catch (e) {
      if (mounted) AppScope.read(context).showToast(errText(e), error: true);
    }
  }

  Future<void> _open(Widget screen) async {
    await push(screen);
    if (mounted) _loadAll();
  }

  @override
  Widget build(BuildContext context) {
    final loading = _jobs == null && _error == null;
    return DrishtiPage(
      title: 'Training',
      subtitle: 'Train models on the verified data of your projects.',
      tabRoot: !widget.pushed,
      section: Section.work,
      onRefresh: _loadAll,
      fab: FloatingActionButton.extended(
        heroTag: null,
        onPressed: () => _open(const TrainingJobFormScreen()),
        icon: const Icon(Icons.add_rounded),
        label: const Text('New job'),
      ),
      slivers: [
        if (_fromCache) const SliverToBoxAdapter(child: OfflineNote()),
        if (loading)
          loadingSliver()
        else if (_error != null)
          messageSliver(Message.error(_error!, onRetry: _loadAll))
        else ...[
          if (_compute != null) SliverToBoxAdapter(child: ComputeCard(data: _compute!, onOpenRun: (id) => _open(TrainingRunScreen(runId: id)))),
          SliverToBoxAdapter(
            child: Padding(
              padding: const EdgeInsets.fromLTRB(16, 6, 16, 12),
              child: Row(children: [
                Expanded(
                  child: SegmentedButton<String>(
                    segments: const [
                      ButtonSegment(value: 'jobs', label: Text('Jobs'), icon: Icon(Icons.work_outline_rounded)),
                      ButtonSegment(value: 'runs', label: Text('Runs'), icon: Icon(Icons.timeline_rounded)),
                    ],
                    selected: {_view},
                    showSelectedIcon: false,
                    onSelectionChanged: (s) => setState(() => _view = s.first),
                  ),
                ),
                const SizedBox(width: 8),
                IconButton.filledTonal(
                  tooltip: 'Compare runs',
                  onPressed: () => _open(const TrainingCompareScreen()),
                  icon: const Icon(Icons.stacked_line_chart_rounded),
                ),
              ]),
            ),
          ),
          if (_view == 'jobs') ..._jobSlivers() else ..._runSlivers(),
        ],
      ],
    );
  }

  List<Widget> _jobSlivers() {
    final jobs = _jobs!;
    if (jobs.isEmpty) {
      return [
        const SliverToBoxAdapter(
          child: Message(
            icon: Icons.model_training_rounded,
            title: 'No training jobs yet',
            body: 'A job saves which data, which model and which settings to train with. You can run it as often as you like.',
          ),
        ),
      ];
    }
    return [
      SliverPadding(
        padding: const EdgeInsets.symmetric(horizontal: 16),
        sliver: SliverList.builder(
          itemCount: jobs.length,
          itemBuilder: (_, i) => _JobRow(
            job: jobs[i],
            radius: groupRadius(i, jobs.length),
            onTap: () => _open(TrainingJobScreen(jobId: jobs[i].i('id'))),
            onRun: () => openRunNow(context, jobs[i]),
          ),
        ),
      ),
    ];
  }

  List<Widget> _runSlivers() {
    final cs = Theme.of(context).colorScheme;
    final runs = _runs ?? const <J>[];
    // Runs come newest first. Groups keep that order: the project with the newest run first.
    final groups = <String, (String, List<J>)>{};
    for (final r in runs) {
      final g = r.o('group');
      final key = g.ns('key') ?? 'none';
      groups.putIfAbsent(key, () => (g.ns('name') ?? 'No project', <J>[])).$2.add(r);
    }
    return [
      SliverToBoxAdapter(
        child: SingleChildScrollView(
          scrollDirection: Axis.horizontal,
          padding: const EdgeInsets.fromLTRB(16, 0, 16, 8),
          child: Row(children: [
            for (final s in ['', ...runStatusOrder])
              Padding(
                padding: const EdgeInsets.only(right: 6),
                child: FilterChip(
                  label: Text(s.isEmpty ? 'All' : runStatus(cs, s).$1),
                  selected: _status == s,
                  onSelected: (_) => _setStatus(s),
                ),
              ),
          ]),
        ),
      ),
      if (runs.isEmpty)
        SliverToBoxAdapter(
          child: Message(
            icon: Icons.timeline_rounded,
            title: _status.isEmpty ? 'No runs yet' : 'No runs with this status',
            body: _status.isEmpty ? 'Open a job and tap Run now.' : null,
          ),
        )
      else
        for (final e in groups.entries) ...[
          SliverToBoxAdapter(
            child: SectionTitle(
              '${e.value.$1} (${e.value.$2.length})',
              trailing: TextButton(
                onPressed: () => _open(TrainingCompareScreen(group: e.key)),
                child: const Text('Compare'),
              ),
            ),
          ),
          SliverPadding(
            padding: const EdgeInsets.symmetric(horizontal: 16),
            sliver: SliverList.builder(
              itemCount: e.value.$2.length,
              itemBuilder: (_, i) {
                final r = e.value.$2[i];
                return RunRow(
                  run: r,
                  radius: groupRadius(i, e.value.$2.length),
                  onTap: () => _open(TrainingRunScreen(runId: r.i('id'))),
                );
              },
            ),
          ),
        ],
    ];
  }
}

class _JobRow extends StatelessWidget {
  final J job;
  final BorderRadius radius;
  final VoidCallback onTap, onRun;
  const _JobRow({required this.job, required this.radius, required this.onTap, required this.onRun});

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    final tt = Theme.of(context).textTheme;
    final g = job.o('group');
    final recent = job.l('recent_runs').reversed.toList(); // oldest left, newest right
    final classify = job.s('task') == 'classify';
    final gpus = job.i('gpu_count');
    return Padding(
      padding: const EdgeInsets.only(bottom: 2),
      child: Material(
        color: cs.surfaceContainerLow,
        borderRadius: radius,
        clipBehavior: Clip.antiAlias,
        child: InkWell(
          onTap: onTap,
          child: Padding(
            padding: const EdgeInsets.fromLTRB(16, 12, 6, 12),
            child: Row(children: [
              Expanded(
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Row(children: [
                    Flexible(child: Text(job.s('name'), style: tt.titleSmall, maxLines: 1, overflow: TextOverflow.ellipsis)),
                    const SizedBox(width: 8),
                    StatusChip(classify ? 'Classifier' : 'Detection', color: classify ? cs.tertiary : cs.primary),
                  ]),
                  const SizedBox(height: 2),
                  Text(
                    [
                      if (g.strs('project_ids').isNotEmpty) g.s('name'),
                      'starts from ${baseModelLabel(job.o('config').o('model').s('base'))}',
                      gpus == 1 ? '1 GPU' : '$gpus GPUs',
                    ].join(', '),
                    style: tt.bodySmall!.copyWith(color: cs.onSurfaceVariant),
                    maxLines: 2,
                    overflow: TextOverflow.ellipsis,
                  ),
                  if (recent.isNotEmpty) ...[
                    const SizedBox(height: 6),
                    Row(children: [
                      for (final r in recent)
                        Padding(
                          padding: const EdgeInsets.only(right: 4),
                          child: Tooltip(
                            message: 'Run ${r.i('number')}: ${runStatus(cs, r.s('status')).$1}',
                            child: Container(
                              width: 10,
                              height: 10,
                              decoration: BoxDecoration(color: runStatus(cs, r.s('status')).$2, shape: BoxShape.circle),
                            ),
                          ),
                        ),
                      const SizedBox(width: 6),
                      if (job.ns('last_run_at') != null)
                        Flexible(
                          child: Text('Last run ${timeAgo(job.s('last_run_at'))}',
                              style: tt.labelSmall!.copyWith(color: cs.onSurfaceVariant), overflow: TextOverflow.ellipsis),
                        ),
                    ]),
                  ],
                ]),
              ),
              IconButton(tooltip: 'Run now', onPressed: onRun, icon: Icon(Icons.play_arrow_rounded, color: cs.primary)),
            ]),
          ),
        ),
      ),
    );
  }
}

/// The GPUs of the trainer in a small card: how busy each one is and which run uses it,
/// then how many runs wait. Tap a run to open it.
class ComputeCard extends StatelessWidget {
  final J data;
  final void Function(int runId) onOpenRun;
  const ComputeCard({super.key, required this.data, required this.onOpenRun});

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    final tt = Theme.of(context).textTheme;
    final alive = data.o('trainer').b('alive');
    final running = data.l('running');
    final queue = data.l('queue');
    final allowed = data.strs('allowed_gpus').toSet();
    final gpus = data.l('gpus');
    J? runOn(int index) {
      for (final r in running) {
        if (r.strs('gpu_ids').contains('$index')) return r;
      }
      return null;
    }

    Widget note(IconData icon, String text, Color color) => Padding(
          padding: const EdgeInsets.only(bottom: 8),
          child: Row(children: [
            Icon(icon, size: 18, color: color),
            const SizedBox(width: 8),
            Expanded(child: Text(text, style: tt.bodySmall!.copyWith(color: color))),
          ]),
        );

    return TrainingCard(
      title: 'Compute',
      sub: '${running.length} running, ${queue.length} waiting',
      trailing: StatusChip(alive ? 'Trainer on' : 'Trainer off', color: alive ? cs.verified : cs.error),
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        if (!alive) note(Icons.warning_amber_rounded, 'The trainer is not running. Queued runs wait until it starts.', cs.error),
        if (data.b('cpu_only')) note(Icons.memory_rounded, 'The trainer is set to use the CPU only.', cs.onSurfaceVariant),
        if (data.b('no_gpu')) note(Icons.memory_rounded, 'The trainer found no GPU. Runs use the CPU.', cs.onSurfaceVariant),
        for (final g in gpus) _gpuRow(context, g, runOn(g.i('index')), allowed.isEmpty || allowed.contains(g.s('index'))),
        if (queue.isNotEmpty) ...[
          const SizedBox(height: 4),
          Text('Waiting', style: tt.labelLarge),
          for (final r in queue.take(3))
            InkWell(
              onTap: () => onOpenRun(r.i('id')),
              child: Padding(
                padding: const EdgeInsets.symmetric(vertical: 4),
                child: Text('${r.s('job_name')}, run ${r.i('number')}: ${gpuText(r)}, priority ${r.i('priority')}',
                    style: tt.bodySmall, maxLines: 1, overflow: TextOverflow.ellipsis),
              ),
            ),
          if (queue.length > 3) Text('and ${queue.length - 3} more', style: tt.bodySmall!.copyWith(color: cs.onSurfaceVariant)),
        ],
      ]),
    );
  }

  Widget _gpuRow(BuildContext context, J g, J? run, bool allowed) {
    final cs = Theme.of(context).colorScheme;
    final tt = Theme.of(context).textTheme;
    final total = g.d('memory_total');
    final used = g.d('memory_used');
    final share = total > 0 ? (used / total).clamp(0.0, 1.0) : 0.0;
    return Padding(
      padding: const EdgeInsets.only(bottom: 10),
      child: Opacity(
        opacity: allowed ? 1 : 0.5,
        child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Row(children: [
            Text('GPU ${g.i('index')}', style: tt.labelLarge),
            const SizedBox(width: 8),
            Expanded(
              child: Text(
                '${g.i('utilization')}% busy, ${(used / 1024).toStringAsFixed(1)} of ${(total / 1024).toStringAsFixed(0)} GB'
                '${allowed ? '' : ', not used by the trainer'}',
                style: tt.bodySmall!.copyWith(color: cs.onSurfaceVariant),
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
              ),
            ),
          ]),
          const SizedBox(height: 4),
          ClipRRect(
            borderRadius: BorderRadius.circular(Corners.xs),
            child: LinearProgressIndicator(value: share, minHeight: 5, color: run != null ? cs.primary : cs.outline),
          ),
          if (run != null)
            InkWell(
              onTap: () => onOpenRun(run.i('id')),
              child: Padding(
                padding: const EdgeInsets.only(top: 4),
                child: Text(
                  '${run.s('job_name')}, run ${run.i('number')}'
                  '${run.i('epochs') > 0 ? ', epoch ${run.i('epoch')} of ${run.i('epochs')}' : ''}',
                  style: tt.bodySmall!.copyWith(color: cs.primary),
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                ),
              ),
            ),
        ]),
      ),
    );
  }
}
