// One training run. Port of the webapp run page: its state and steps, the numbers of
// each epoch as charts, the final numbers, the validation, the plots, the log and the
// files. Stop, Run again (same data, new data, or continue from the last checkpoint),
// Validate, Add to Models and Delete. The page reloads every 3 seconds while the run
// works or is being validated, and stops when the page closes.

import 'package:material_ui/material_ui.dart';

import '../../data/api.dart';
import '../../main.dart';
import '../../nav.dart';
import '../theme.dart';
import '../widgets/page.dart';
import '../widgets/training_charts.dart';
import '../widgets/training_parts.dart';
import 'training_files_screen.dart';

class TrainingRunScreen extends StatefulWidget {
  final int runId;
  const TrainingRunScreen({super.key, required this.runId});

  @override
  State<TrainingRunScreen> createState() => _TrainingRunScreenState();
}

class _TrainingRunScreenState extends State<TrainingRunScreen> with Polls {
  J? _run, _options;
  Object? _error;
  bool _fromCache = false;
  String _busy = '';

  // The end of the log, and where the next part starts.
  String _log = '';
  int? _logOffset;

  int get _id => widget.runId;

  @override
  Duration get every => const Duration(seconds: 3);

  bool get _active => _run != null && runIsActive(_run!);

  /// A finished run can be validated later. The page follows that too.
  bool get _validating {
    final s = _validateStep?.s('status');
    return !_active && (s == 'queued' || s == 'running');
  }

  J? get _validateStep {
    for (final s in _run?.l('steps') ?? const <J>[]) {
      if (s.s('key') == 'validate') return s;
    }
    return null;
  }

  @override
  bool get pollNow => _active || _validating;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    final app = AppScope.read(context);
    try {
      final (d, c) = await app.fetch('/training/runs/$_id/');
      if (!mounted) return;
      setState(() {
        _run = J.of(d);
        _fromCache = c;
        _error = null;
      });
      _loadLog(fresh: true);
      if (_options == null) {
        final task = _run!.s('task');
        final (o, _) = await app.fetch('/training/options/', {'template': task == 'classify' ? 'yolo_classify' : 'yolo_detect'});
        if (mounted) setState(() => _options = J.of(o));
      }
    } catch (e) {
      if (!mounted) return;
      setState(() => _error = _run == null ? e : null);
      if (_run != null) app.showToast(errText(e), error: true);
    }
  }

  /// Without an offset the server sends the last part of the log. After that only what is new.
  Future<void> _loadLog({bool fresh = false}) async {
    try {
      final before = fresh ? null : _logOffset;
      final d = J.of(await AppScope.read(context).req((a) => a.get('/training/runs/$_id/logs/', {'offset': before})));
      if (!mounted) return;
      setState(() {
        if (before == null || d.i('size') < before) {
          _log = d.s('text');
        } else {
          _log = _log + d.s('text');
          if (_log.length > 200000) _log = _log.substring(_log.length - 200000);
        }
        _logOffset = d.i('offset');
      });
    } catch (_) {
      // The log is optional. The next poll tries again.
    }
  }

  @override
  Future<void> poll() async {
    final d = await AppScope.read(context).req((a) => a.get('/training/runs/$_id/'));
    if (!mounted) return;
    setState(() => _run = J.of(d));
    await _loadLog();
  }

  Future<void> _do(String kind, Future<dynamic> Function(dynamic a) call, {String? done}) async {
    final app = AppScope.read(context);
    setState(() => _busy = kind);
    try {
      final d = await app.req((a) => call(a));
      if (done != null) app.showToast(done);
      if (!mounted) return;
      if (d is Map && J.of(d).i('id') == _id) setState(() => _run = J.of(d));
    } catch (e) {
      app.showToast(errText(e), error: true);
    } finally {
      if (mounted) setState(() => _busy = '');
    }
  }

  Future<void> _stop() async {
    final queued = _run!.s('status') == 'queued';
    if (!await confirm(
        context,
        'Stop this run?',
        queued
            ? 'The run leaves the queue.'
            : 'Training stops now. The weights saved so far stay, and you can continue from the last checkpoint later.',
        'Stop run',
        danger: true)) {
      return;
    }
    await _do('stop', (a) => a.post('/training/runs/$_id/stop/'), done: queued ? 'Run taken out of the queue' : 'Stopping the run');
  }

  Future<void> _validate() =>
      _do('validate', (a) => a.post('/training/runs/$_id/validate/'), done: 'Validation asked. It starts when a GPU is free.');

  Future<void> _retry(Map<String, dynamic> body) async {
    final app = AppScope.read(context);
    final nav = Navigator.of(context);
    setState(() => _busy = 'retry');
    try {
      final d = J.of(await app.req((a) => a.post('/training/runs/$_id/retry/', body)));
      if (d.i('id') == _id) {
        app.showToast('The run continues from its last checkpoint');
        if (mounted) setState(() => _run = d);
      } else {
        app.showToast('Run ${d.i('number')} is queued');
        nav.pushReplacement(SpringRoute(builder: (_) => TrainingRunScreen(runId: d.i('id'))));
      }
    } catch (e) {
      app.showToast(errText(e), error: true);
    } finally {
      if (mounted) setState(() => _busy = '');
    }
  }

  Future<void> _runAgain() async {
    final run = _run!;
    final hasSnapshot = run.o('snapshot')['train_images'] is num;
    final canContinue = (run.s('status') == 'failed' || run.s('status') == 'stopped') && run.b('can_resume');
    final app = AppScope.read(context);
    final body = await showModalBottomSheet<Map<String, dynamic>>(
      context: context,
      useSafeArea: true,
      useRootNavigator: true,
      builder: (ctx) => AppScope(
        state: app,
        child: GlassSheet(
          child: SafeArea(
            child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
              Padding(
                padding: const EdgeInsets.fromLTRB(24, 0, 24, 8),
                child: Text('Run again', style: Theme.of(ctx).textTheme.headlineSmall),
              ),
              if (canContinue)
                ListTile(
                  contentPadding: const EdgeInsets.symmetric(horizontal: 24),
                  leading: const Icon(Icons.play_circle_rounded),
                  title: const Text('Continue from the last checkpoint'),
                  subtitle: const Text('The same run goes on where it stopped.'),
                  onTap: () => Navigator.pop(ctx, {'resume': true}),
                ),
              ListTile(
                contentPadding: const EdgeInsets.symmetric(horizontal: 24),
                leading: const Icon(Icons.replay_rounded),
                title: const Text('Same settings, new data snapshot'),
                subtitle: const Text('A new run. It includes images verified since this run.'),
                onTap: () => Navigator.pop(ctx, <String, dynamic>{}),
              ),
              if (hasSnapshot)
                ListTile(
                  contentPadding: const EdgeInsets.symmetric(horizontal: 24),
                  leading: const Icon(Icons.dataset_rounded),
                  title: const Text('Same settings, same data'),
                  subtitle: const Text('A new run on the data snapshot of this run. Good for a fair comparison.'),
                  onTap: () => Navigator.pop(ctx, {'same_data': true}),
                ),
              const SizedBox(height: 16),
            ]),
          ),
        ),
      ),
    );
    if (body != null) await _retry(body);
  }

  Future<void> _delete() async {
    if (!await confirm(
        context,
        'Delete this run?',
        'The run and all its files are deleted from the server: the weights, the log, the plots and the data snapshot. '
            'This cannot be undone.',
        'Delete run and files',
        danger: true)) {
      return;
    }
    if (!mounted) return;
    final app = AppScope.read(context);
    if (await act(context, () => app.req((a) => a.delete('/training/runs/$_id/')), done: 'Run deleted') && mounted) {
      Navigator.pop(context);
    }
  }

  Future<void> _addModel() async {
    final run = _run!;
    final classify = run.s('task') == 'classify';
    final (key, _) = fitnessOf(run.s('task'));
    final overall = run.o('validation').o('overall');
    final score = overall[classify ? 'top1' : 'map5095'] ?? run.o('best')[key];
    final name = TextEditingController(text: run.s('job_name'));
    final version = TextEditingController(text: 'run${run.i('number')}');
    final desc = TextEditingController(
        text: 'Trained in "${run.s('job_name')}", run ${run.i('number')}.'
            '${score is num ? ' ${classify ? 'Top-1 accuracy' : 'mAP50-95'} ${fmtMetric(score)}.' : ''}');
    var weights = 'best';
    final app = AppScope.read(context);
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, set) => AlertDialog(
          title: const Text('Add to Models'),
          scrollable: true,
          content: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            Text(classify
                ? 'The weights are copied to the Models page. A classifier is not offered for finding boxes.'
                : 'The weights are copied to the Models page. Then you can pick the model when you make a batch.'),
            const SizedBox(height: 4),
            const Text('The copy stays when this run is deleted.'),
            const SizedBox(height: 12),
            TextField(controller: name, maxLength: 255, onChanged: (_) => set(() {}), decoration: const InputDecoration(labelText: 'Name')),
            TextField(controller: version, maxLength: 50, onChanged: (_) => set(() {}), decoration: const InputDecoration(labelText: 'Version')),
            TextField(controller: desc, minLines: 1, maxLines: 4, decoration: const InputDecoration(labelText: 'Description')),
            const SizedBox(height: 8),
            RadioGroup<String>(
              groupValue: weights,
              onChanged: (v) => set(() => weights = v ?? weights),
              child: Column(children: [
                RadioListTile<String>(
                  contentPadding: EdgeInsets.zero,
                  value: 'best',
                  title: const Text('Best epoch (best.pt)'),
                  subtitle: run.o('best')['epoch'] is num ? Text('epoch ${run.o('best').i('epoch')}') : null,
                ),
                const RadioListTile<String>(
                  contentPadding: EdgeInsets.zero,
                  value: 'last',
                  title: Text('Last epoch (last.pt)'),
                ),
              ]),
            ),
          ]),
          actions: [
            TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Cancel')),
            FilledButton(
              onPressed: name.text.trim().isEmpty || version.text.trim().isEmpty ? null : () => Navigator.pop(ctx, true),
              child: const Text('Add to Models'),
            ),
          ],
        ),
      ),
    );
    if (ok != true || !mounted) return;
    try {
      final m = J.of(await app.req((a) => a.post('/training/runs/$_id/register/', {
            'name': name.text.trim(),
            'version': version.text.trim(),
            'description': desc.text.trim(),
            'weights': weights,
          })));
      app.showToast('Added to Models as "${m.s('name')}", version ${m.s('version')}');
      _load();
    } catch (e) {
      app.showToast(errText(e), error: true);
    }
  }

  @override
  Widget build(BuildContext context) {
    final run = _run;
    return DrishtiPage(
      title: run == null ? 'Run' : '${run.s('job_name')}, run ${run.i('number')}',
      onRefresh: _load,
      actions: [
        if (run != null && !_active)
          IconButton(
            tooltip: 'Delete run',
            onPressed: _busy.isEmpty ? _delete : null,
            icon: const Icon(Icons.delete_outline_rounded),
          ),
      ],
      slivers: [
        if (_fromCache) const SliverToBoxAdapter(child: OfflineNote()),
        if (run == null && _error == null)
          loadingSliver()
        else if (run == null)
          messageSliver(Message.error(_error!, onRetry: _load))
        else ...[
          SliverToBoxAdapter(child: _header(run)),
          SliverToBoxAdapter(child: _steps(run)),
          SliverToBoxAdapter(child: _numbers(run)),
          ..._charts(run),
          SliverToBoxAdapter(child: _validation(run)),
          SliverToBoxAdapter(child: _plots(run)),
          SliverToBoxAdapter(child: _logCard(run)),
          SliverToBoxAdapter(child: _snapshot(run)),
          SliverToBoxAdapter(child: _settings(run)),
        ],
      ],
    );
  }

  Widget _header(J run) {
    final cs = Theme.of(context).colorScheme;
    final tt = Theme.of(context).textTheme;
    final status = run.s('status');
    final (label, color, icon) = runStatus(cs, status);
    final (key, name) = fitnessOf(run.s('task'));
    final best = run.o('best')[key];
    final epochs = run.i('epochs');
    final secs = run.ns('finished_at') != null ? run.ni('duration_seconds') : secondsBetween(run.ns('started_at'), null);
    final line = status == 'queued'
        ? 'Waiting for ${gpuText(run)} since ${fmtDateTime(run.s('queued_at'))}'
        : [
            gpuText(run),
            if (secs != null) fmtDuration(secs),
            if (run.ns('started_at') != null) 'started ${fmtDateTime(run.s('started_at'))}',
          ].join(', ');
    final finished = !_active;
    final canStop = status == 'queued' || status == 'running';
    final models = run.l('models');
    Widget spin(String kind, IconData i) =>
        _busy == kind ? const SizedBox.square(dimension: 18, child: CircularProgressIndicator(strokeWidth: 2)) : Icon(i);
    return TrainingCard(
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Row(children: [
          Icon(icon, color: color),
          const SizedBox(width: 8),
          StatusChip(label, color: color),
          if (run.b('resume') && _active) ...[const SizedBox(width: 6), StatusChip('Continues', color: cs.tertiary)],
          const Spacer(),
          StatusChip(run.s('task') == 'classify' ? 'Classifier' : 'Detection', color: run.s('task') == 'classify' ? cs.tertiary : cs.primary),
        ]),
        const SizedBox(height: 8),
        Text('$line${run.ns('created_by_name') != null ? ', by ${run.s('created_by_name')}' : ''}', style: tt.bodyMedium),
        if (epochs > 0 && status != 'queued') ...[
          const SizedBox(height: 12),
          Row(children: [
            Expanded(child: Text('Epoch ${run.i('epoch')} of $epochs', style: tt.labelLarge)),
            if (best is num) Text('Best $name ${fmtMetric(best)}', style: tt.labelLarge!.copyWith(color: cs.verified)),
          ]),
          const SizedBox(height: 6),
          ClipRRect(
            borderRadius: BorderRadius.circular(Corners.xs),
            child: LinearProgressIndicator(value: (run.i('epoch') / epochs).clamp(0.0, 1.0), minHeight: 6),
          ),
        ],
        if (models.isNotEmpty) ...[
          const SizedBox(height: 10),
          Text('On the Models page as ${models.map((m) => '"${m.s('name')}" version ${m.s('version')}').join(', ')}.',
              style: tt.bodySmall!.copyWith(color: cs.verified)),
        ],
        const SizedBox(height: 12),
        Wrap(spacing: 8, runSpacing: 8, children: [
          if (canStop)
            FilledButton.icon(
              style: FilledButton.styleFrom(backgroundColor: cs.error, foregroundColor: cs.onError),
              onPressed: _busy.isEmpty ? _stop : null,
              icon: spin('stop', Icons.stop_rounded),
              label: const Text('Stop'),
            ),
          if (status == 'stopping') Text('Stopping...', style: tt.bodyMedium!.copyWith(color: cs.inProgress)),
          if (finished)
            FilledButton.tonalIcon(
              onPressed: _busy.isEmpty ? _runAgain : null,
              icon: spin('retry', Icons.replay_rounded),
              label: const Text('Run again'),
            ),
          if (finished && run.b('has_weights'))
            FilledButton.tonalIcon(
              onPressed: _busy.isEmpty ? _addModel : null,
              icon: const Icon(Icons.add_box_rounded),
              label: const Text('Add to Models'),
            ),
          if (run.b('can_validate'))
            OutlinedButton.icon(
              onPressed: _busy.isEmpty ? _validate : null,
              icon: spin('validate', Icons.fact_check_rounded),
              label: const Text('Validate'),
            ),
          OutlinedButton.icon(
            onPressed: () => push(TrainingFilesScreen(runId: _id, active: _active)),
            icon: const Icon(Icons.folder_open_rounded),
            label: const Text('Files'),
          ),
        ]),
      ]),
    );
  }

  Widget _steps(J run) {
    final cs = Theme.of(context).colorScheme;
    final tt = Theme.of(context).textTheme;
    final steps = run.l('steps');
    final err = run.s('error_message');
    if (steps.isEmpty && err.isEmpty) return const SizedBox.shrink();
    return TrainingCard(
      title: 'Steps',
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        for (final s in steps)
          Padding(
            padding: const EdgeInsets.symmetric(vertical: 4),
            child: Row(children: [
              Icon(runStatus(cs, s.s('status')).$3, color: runStatus(cs, s.s('status')).$2, size: 20),
              const SizedBox(width: 10),
              Expanded(child: Text(s.ns('label') ?? s.s('key'), style: tt.bodyMedium)),
              Text(
                [
                  runStatus(cs, s.s('status')).$1,
                  if (s.ns('started_at') != null)
                    fmtDuration(secondsBetween(s.ns('started_at'), s.s('status') == 'running' ? null : (s.ns('finished_at') ?? s.ns('started_at')))),
                ].join(', '),
                style: tt.bodySmall!.copyWith(color: cs.onSurfaceVariant),
              ),
            ]),
          ),
        if (err.isNotEmpty) ...[
          const SizedBox(height: 8),
          Container(
            padding: const EdgeInsets.all(12),
            decoration: BoxDecoration(
              color: run.s('status') == 'failed' ? cs.errorContainer : cs.surfaceContainerHigh,
              borderRadius: BorderRadius.circular(Corners.m),
            ),
            child: SelectableText(err,
                style: tt.bodySmall!.copyWith(
                    fontFamily: 'monospace', color: run.s('status') == 'failed' ? cs.onErrorContainer : cs.onSurfaceVariant)),
          ),
        ],
      ]),
    );
  }

  /// The key numbers at the best epoch, how long since the best, and the time per epoch.
  Widget _numbers(J run) {
    final cs = Theme.of(context).colorScheme;
    final rows = withEpochSeconds(run.l('metrics'));
    if (rows.isEmpty) return const SizedBox.shrink();
    final classify = run.s('task') == 'classify';
    final bestEpoch = run.o('best')['epoch'];
    J? bestRow;
    for (final r in rows) {
      if (bestEpoch is num && r.d('epoch') == bestEpoch.toDouble()) bestRow = r;
    }
    String at(String key) => fmtMetric(bestRow?[key]);
    final last = rows.last;
    final times = [for (final r in rows) if (r['epoch_seconds'] is num) (r['epoch_seconds'] as num).toDouble()];
    final perEpoch = times.isEmpty ? null : times.reduce((a, b) => a + b) / times.length;
    final left = perEpoch != null && run.s('status') == 'running' && run.i('epochs') > run.i('epoch')
        ? perEpoch * (run.i('epochs') - run.i('epoch'))
        : null;
    final sinceBest = bestEpoch is num ? (last.d('epoch') - bestEpoch).round() : null;
    return Padding(
      padding: const EdgeInsets.only(bottom: 10),
      child: NumberGrid(tiles: [
        if (classify) ...[
          NumberTile(label: 'Best top-1 accuracy', value: at('metrics/accuracy_top1'), note: bestEpoch is num ? 'epoch $bestEpoch' : null, tone: cs.verified),
          NumberTile(label: 'Top-5 at best', value: at('metrics/accuracy_top5')),
          NumberTile(label: 'Validation loss at best', value: at('val/loss')),
        ] else ...[
          NumberTile(label: 'Best mAP50-95', value: at('metrics/mAP50-95(B)'), note: bestEpoch is num ? 'epoch $bestEpoch' : null, tone: cs.verified),
          NumberTile(label: 'mAP50 at best', value: at('metrics/mAP50(B)')),
          NumberTile(label: 'Precision at best', value: at('metrics/precision(B)')),
          NumberTile(label: 'Recall at best', value: at('metrics/recall(B)')),
        ],
        NumberTile(
          label: 'Epochs since the best',
          value: sinceBest == null ? '' : '$sinceBest',
          note: sinceBest == 0 ? 'still improving' : null,
          tone: cs.tertiary,
        ),
        NumberTile(
          label: 'Time per epoch',
          value: perEpoch == null ? '' : fmtDuration(perEpoch.round()),
          note: left != null ? 'about ${fmtDuration(left.round())} left' : null,
          tone: cs.tertiary,
        ),
      ]),
    );
  }

  List<Widget> _charts(J run) {
    final rows = withEpochSeconds(run.l('metrics'));
    if (rows.isEmpty) {
      return [
        SliverToBoxAdapter(
          child: TrainingCard(
            title: 'Charts',
            child: Text(_active ? 'The charts start after the first epoch.' : 'This run has no numbers per epoch.'),
          ),
        ),
      ];
    }
    final bestEpoch = run.o('best')['epoch'];
    final sections = run.s('task') == 'classify' ? classifySections : detectSections;
    return [
      for (final s in sections) ...[
        SliverToBoxAdapter(child: SectionTitle(s.title)),
        if (s.hint.isNotEmpty)
          SliverToBoxAdapter(
            child: Padding(
              padding: const EdgeInsets.fromLTRB(24, 0, 24, 10),
              child: Text(s.hint,
                  style: Theme.of(context).textTheme.bodySmall!.copyWith(color: Theme.of(context).colorScheme.onSurfaceVariant)),
            ),
          ),
        for (final p in s.panels)
          if (p.lines.any((l) => spotsOf(rows, l.key).isNotEmpty))
            SliverToBoxAdapter(
              child: TrainingCard(
                title: p.title,
                child: EpochChart(
                  lines: [for (final l in p.lines) (l, spotsOf(rows, l.key))],
                  maxY: p.maxY,
                  bestEpoch: bestEpoch is num ? bestEpoch.toDouble() : null,
                ),
              ),
            ),
      ],
    ];
  }

  Widget _validation(J run) {
    final cs = Theme.of(context).colorScheme;
    final tt = Theme.of(context).textTheme;
    final hint = tt.bodyMedium!.copyWith(color: cs.onSurfaceVariant);
    final v = run.o('validation');
    final step = _validateStep;
    final stepStatus = step?.s('status');
    final waiting = switch (stepStatus) {
      'queued' => 'Waiting for a free GPU to validate the weights.',
      'running' => 'Validating the weights now.',
      _ => null,
    };
    if (v.m.isEmpty) {
      String text;
      if (waiting != null) {
        text = waiting;
      } else if (stepStatus == 'failed') {
        text = 'The last validation failed. See the log.';
      } else if (_active) {
        text = 'The run is validated when training ends.';
      } else if (!run.b('has_weights')) {
        text = 'This run saved no weights, so there is nothing to validate.';
      } else if (run.b('can_validate')) {
        text = 'This run has no validation numbers yet. Tap Validate to check its best weights on the validation images.';
      } else {
        text = 'This run can not be validated.';
      }
      return TrainingCard(title: 'Validation', child: Text(text, style: hint));
    }
    final classify = v.s('task') == 'classify' || run.s('task') == 'classify';
    final o = v.o('overall');
    final main = classify ? 'f1' : 'map5095';
    final classes = v.l('classes').toList()..sort((a, b) => b.d(main).compareTo(a.d(main)));
    return TrainingCard(
      title: 'Validation',
      sub: '${v.ns('weights') ?? 'best.pt'} checked on ${v.i('images')} validation images'
          '${classify ? '' : ' with ${v.i('instances')} boxes'}'
          '${v.ns('created_at') != null ? ', ${fmtDateTime(v.s('created_at'))}' : ''}.',
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        if (waiting != null) ...[Text(waiting, style: hint), const SizedBox(height: 8)],
        if (stepStatus == 'failed') ...[
          Text('The last validation failed. These numbers are from before.', style: tt.bodyMedium!.copyWith(color: cs.error)),
          const SizedBox(height: 8),
        ],
        if (v.s('source') == 'log') ...[
          Text('Read from the training log. There are no curves for this run.', style: hint),
          const SizedBox(height: 8),
        ],
        NumberGrid(padding: EdgeInsets.zero, tiles: [
          if (classify) ...[
            NumberTile(
              label: 'Top-1 accuracy',
              value: fmtMetric(o['top1']),
              note: o['right'] is num ? '${o.i('right')} right, ${o.i('wrong')} wrong' : null,
              tone: cs.verified,
            ),
            NumberTile(label: 'Top-5 accuracy', value: fmtMetric(o['top5'])),
          ] else ...[
            NumberTile(label: 'mAP50-95', value: fmtMetric(o['map5095']), tone: cs.verified),
            NumberTile(label: 'mAP50', value: fmtMetric(o['map50'])),
            NumberTile(label: 'mAP75', value: fmtMetric(o['map75'])),
          ],
          NumberTile(label: 'Precision', value: fmtMetric(o['precision'])),
          NumberTile(label: 'Recall', value: fmtMetric(o['recall'])),
          NumberTile(label: 'F1', value: fmtMetric(o['f1'])),
        ]),
        if (classes.isNotEmpty) ...[
          const SizedBox(height: 16),
          Text('Per class, by ${classify ? 'F1' : 'mAP50-95'}', style: tt.labelLarge),
          const SizedBox(height: 6),
          for (final c in classes)
            Padding(
              padding: const EdgeInsets.symmetric(vertical: 5),
              child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                Row(children: [
                  Expanded(child: Text(c.s('name'), style: tt.bodyMedium, maxLines: 1, overflow: TextOverflow.ellipsis)),
                  Text(fmtMetric(c[main]), style: tt.labelLarge),
                ]),
                const SizedBox(height: 3),
                ClipRRect(
                  borderRadius: BorderRadius.circular(Corners.xs),
                  child: LinearProgressIndicator(value: c.d(main).clamp(0.0, 1.0), minHeight: 5, color: cs.verified),
                ),
                const SizedBox(height: 2),
                Text(
                  [
                    '${c.i('images')} images',
                    if (!classify) '${c.i('instances')} boxes',
                    'precision ${fmtMetric(c['precision'])}',
                    'recall ${fmtMetric(c['recall'])}',
                    if (!classify) 'mAP50 ${fmtMetric(c['map50'])}',
                  ].join(', '),
                  style: tt.bodySmall!.copyWith(color: cs.onSurfaceVariant),
                ),
              ]),
            ),
        ],
      ]),
    );
  }

  /// The plot images of the run (curves, confusion matrix, samples). Tap one to zoom.
  Widget _plots(J run) {
    final plots = run.strs('plots');
    final api = AppScope.of(context).api;
    if (plots.isEmpty || api == null) return const SizedBox.shrink();
    return TrainingCard(
      title: 'Plots',
      sub: 'Made by the trainer. Tap one to zoom.',
      child: SizedBox(
        height: 150,
        child: ListView.separated(
          scrollDirection: Axis.horizontal,
          itemCount: plots.length,
          separatorBuilder: (_, _) => const SizedBox(width: 8),
          itemBuilder: (_, i) => SizedBox(
            width: 190,
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Expanded(
                child: ClipRRect(
                  borderRadius: BorderRadius.circular(Corners.m),
                  child: InkWell(
                    onTap: () => push(TrainingImageScreen(runId: _id, path: plots[i])),
                    child: RunFileImage(runId: _id, path: plots[i], decodeWidth: 380),
                  ),
                ),
              ),
              const SizedBox(height: 4),
              Text(plots[i], style: Theme.of(context).textTheme.labelSmall, maxLines: 1, overflow: TextOverflow.ellipsis),
            ]),
          ),
        ),
      ),
    );
  }

  Widget _logCard(J run) {
    final cs = Theme.of(context).colorScheme;
    final tt = Theme.of(context).textTheme;
    final lines = cleanLog(_log).trimRight().split('\n');
    final tail = lines.length > 30 ? lines.sublist(lines.length - 30) : lines;
    final empty = _log.trim().isEmpty;
    return TrainingCard(
      title: 'Log',
      sub: _active ? 'The last lines. They update while the run works.' : 'The last lines.',
      trailing: TextButton(
        onPressed: () => push(TrainingLogScreen(runId: _id, active: _active)),
        child: const Text('Open full log'),
      ),
      child: Container(
        padding: const EdgeInsets.all(12),
        decoration: BoxDecoration(color: cs.surfaceContainerHighest, borderRadius: BorderRadius.circular(Corners.m)),
        child: empty
            ? Text('No log yet.', style: tt.bodySmall!.copyWith(color: cs.onSurfaceVariant))
            : SingleChildScrollView(
                scrollDirection: Axis.horizontal,
                reverse: false,
                child: SelectableText(tail.join('\n'), style: tt.bodySmall!.copyWith(fontFamily: 'monospace', fontSize: 11)),
              ),
      ),
    );
  }

  Widget _snapshot(J run) {
    final s = run.o('snapshot');
    final classify = run.s('task') == 'classify';
    if (s['train_images'] is! num) {
      return TrainingCard(
        title: 'Data snapshot',
        child: Text(_active ? 'The snapshot is not ready yet.' : 'This run stopped before the snapshot was ready.'),
      );
    }
    final classes = s.l('classes');
    return TrainingCard(
      title: 'Data snapshot',
      padding: const EdgeInsets.fromLTRB(0, 14, 0, 8),
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        FactRow('Train images', '${s.i('train_images')}'),
        FactRow('Validation images', '${s.i('val_images')}'),
        if (s.has('reused_from')) FactRow('Taken from', 'the snapshot of run id ${s.s('reused_from')}'),
        if (s.i('missing_files') > 0) FactRow('Left out', '${s.i('missing_files')} images whose file is not on the server'),
        if (s.i('skipped_empty') > 0) FactRow(classify ? 'No class' : 'No boxes', '${s.i('skipped_empty')} images left out'),
        if (s.i('clipped_boxes') > 0) FactRow('Boxes cut', '${s.i('clipped_boxes')} boxes reached over the image edge and were cut to fit'),
        if (s.i('dropped_boxes') > 0) FactRow('Boxes dropped', '${s.i('dropped_boxes')} boxes were fully outside the image'),
        if (classes.isNotEmpty)
          FactRow(
            'Classes',
            classes
                .map((c) => '${c.s('name')}: ${c.i('train_boxes')} train, ${c.i('val_boxes')} val ${unitOf(run.s('task'))}')
                .join('\n'),
          ),
      ]),
    );
  }

  Widget _settings(J run) {
    final config = run.o('config');
    final params = config.o('params');
    final specs = _options?.l('params') ?? const <J>[];
    final extra = extraToText(config['extra']);
    return TrainingCard(
      title: 'Settings',
      sub: specs.isEmpty ? null : 'Bold values differ from the default.',
      padding: const EdgeInsets.fromLTRB(0, 14, 0, 8),
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        FactRow('Start model', baseModelLabel(config.o('model').s('base'), _options)),
        FactRow('GPUs asked', '${run.i('gpu_count')}'),
        FactRow('Priority', '${run.i('priority')}'),
        if (specs.isNotEmpty)
          for (final spec in specs.where((s) => params.has(s.s('key'))))
            FactRow(spec.s('label'), params.s(spec.s('key')), strong: !sameParam(params[spec.s('key')], spec['default']))
        else
          for (final e in params.m.entries) FactRow(e.key, '${e.value}'),
        if (extra.isNotEmpty) FactRow('Extra arguments', extra),
      ]),
    );
  }
}

/// Removes terminal colour codes, and keeps only the last version of a line that a
/// progress bar wrote again and again with "\r".
String cleanLog(String text) {
  final codes = RegExp(r'\x1B\[[0-9;?]*[A-Za-z]');
  return text.replaceAll(codes, '').split('\n').map((line) {
    final t = line.replaceAll(RegExp(r'\r+$'), '');
    final cut = t.lastIndexOf('\r');
    return cut == -1 ? t : t.substring(cut + 1);
  }).join('\n');
}

/// The whole log of a run, as far as the server sends it. Follows new lines every
/// 2 seconds while the run works.
class TrainingLogScreen extends StatefulWidget {
  final int runId;
  final bool active;
  const TrainingLogScreen({super.key, required this.runId, required this.active});

  @override
  State<TrainingLogScreen> createState() => _TrainingLogScreenState();
}

class _TrainingLogScreenState extends State<TrainingLogScreen> with Polls {
  String _text = '';
  int? _offset;
  bool _truncated = false;
  Object? _error;
  bool _loaded = false;

  @override
  Duration get every => const Duration(seconds: 2);

  @override
  bool get pollNow => widget.active && _loaded;

  @override
  void initState() {
    super.initState();
    _load(fresh: true);
  }

  Future<void> _load({bool fresh = false}) async {
    try {
      final before = fresh ? null : _offset;
      final d = J.of(await AppScope.read(context).req((a) => a.get('/training/runs/${widget.runId}/logs/', {'offset': before})));
      if (!mounted) return;
      setState(() {
        if (before == null || d.i('size') < before) {
          _text = d.s('text');
          _truncated = d.b('truncated');
        } else {
          _text += d.s('text');
          if (_text.length > 400000) {
            _text = _text.substring(_text.length - 400000);
            _truncated = true;
          }
        }
        _offset = d.i('offset');
        _loaded = true;
        _error = null;
      });
    } catch (e) {
      if (mounted) setState(() => _error = _loaded ? null : e);
    }
  }

  @override
  Future<void> poll() => _load();

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    final tt = Theme.of(context).textTheme;
    return DrishtiPage(
      title: 'Log',
      subtitle: widget.active ? 'New lines show by themselves.' : null,
      onRefresh: () => _load(fresh: true),
      slivers: [
        if (!_loaded && _error == null)
          loadingSliver()
        else if (!_loaded)
          messageSliver(Message.error(_error!, onRetry: () => _load(fresh: true)))
        else ...[
          if (_truncated)
            SliverToBoxAdapter(
              child: Padding(
                padding: const EdgeInsets.fromLTRB(24, 0, 24, 8),
                child: Text('Only the end of the log is shown.', style: tt.bodySmall!.copyWith(color: cs.onSurfaceVariant)),
              ),
            ),
          SliverToBoxAdapter(
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: 16),
              child: Container(
                padding: const EdgeInsets.all(12),
                decoration: BoxDecoration(color: cs.surfaceContainerHighest, borderRadius: BorderRadius.circular(Corners.m)),
                child: SelectableText(
                  _text.trim().isEmpty ? 'No log yet.' : cleanLog(_text),
                  style: tt.bodySmall!.copyWith(fontFamily: 'monospace', fontSize: 11),
                ),
              ),
            ),
          ),
        ],
      ],
    );
  }
}
