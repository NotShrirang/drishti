// One training job. Port of the webapp job page: its settings and its runs, with Run now,
// Edit, Clone and Delete. The page reloads by itself while one of its runs works.
// Also holds the Run now sheet, which the Training list uses too.

import 'package:material_ui/material_ui.dart';

import '../../data/api.dart';
import '../../main.dart';
import '../../nav.dart';
import '../theme.dart';
import '../widgets/page.dart';
import '../widgets/training_parts.dart';
import 'training_job_form.dart';
import 'training_run_screen.dart';

const _statusWords = {
  'verified': 'verified',
  'annotated': 'annotated',
  'being_annotated': 'in progress',
  'inferred': 'not started',
};

class TrainingJobScreen extends StatefulWidget {
  final int jobId;
  const TrainingJobScreen({super.key, required this.jobId});

  @override
  State<TrainingJobScreen> createState() => _TrainingJobScreenState();
}

class _TrainingJobScreenState extends State<TrainingJobScreen> with Polls {
  J? _job, _options;
  Object? _error;
  bool _fromCache = false;

  @override
  Duration get every => const Duration(seconds: 5);

  @override
  bool get pollNow => _job != null && _job!.l('runs').any(runIsActive);

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    final app = AppScope.read(context);
    try {
      final (d, c) = await app.fetch('/training/jobs/${widget.jobId}/');
      if (!mounted) return;
      setState(() {
        _job = J.of(d);
        _fromCache = c;
        _error = null;
      });
      // The options name the projects, batches and start models of the job's kind.
      if (_options == null) {
        final (o, _) = await app.fetch('/training/options/', {'template': _job!.s('template')});
        if (mounted) setState(() => _options = J.of(o));
      }
    } catch (e) {
      if (!mounted) return;
      setState(() => _error = _job == null ? e : null);
      if (_job != null) app.showToast(errText(e), error: true);
    }
  }

  @override
  Future<void> poll() async {
    final d = await AppScope.read(context).req((a) => a.get('/training/jobs/${widget.jobId}/'));
    if (mounted) setState(() => _job = J.of(d));
  }

  Future<void> _edit() async {
    await push(TrainingJobFormScreen(jobId: widget.jobId));
    if (mounted) _load();
  }

  Future<void> _clone() async {
    final app = AppScope.read(context);
    try {
      final d = J.of(await app.req((a) => a.post('/training/jobs/${widget.jobId}/clone/')));
      app.showToast('Copied as "${d.s('name')}"');
      // Like the web app: the copy opens in the form, to change it before the first run.
      push(TrainingJobFormScreen(jobId: d.i('id')));
    } catch (e) {
      app.showToast(errText(e), error: true);
    }
  }

  Future<void> _delete() async {
    final job = _job!;
    if (!await confirm(context, 'Delete this job?',
        '"${job.s('name')}" and its runs leave the lists. The files of the runs stay on the server.', 'Delete job',
        danger: true)) {
      return;
    }
    if (!mounted) return;
    final app = AppScope.read(context);
    if (await act(context, () => app.req((a) => a.delete('/training/jobs/${widget.jobId}/')), done: 'Job deleted') && mounted) {
      Navigator.pop(context);
    }
  }

  Future<void> _openRun(int id) async {
    await push(TrainingRunScreen(runId: id));
    if (mounted) _load();
  }

  @override
  Widget build(BuildContext context) {
    final job = _job;
    return DrishtiPage(
      title: job?.s('name') ?? 'Job',
      subtitle: job == null || job.s('description').isEmpty ? null : job.s('description'),
      onRefresh: _load,
      actions: [
        if (job != null)
          PopupMenuButton<String>(
            onSelected: (v) => switch (v) {
              'edit' => _edit(),
              'clone' => _clone(),
              _ => _delete(),
            },
            itemBuilder: (_) => [
              const PopupMenuItem(value: 'edit', child: ListTile(leading: Icon(Icons.edit_rounded), title: Text('Edit'))),
              const PopupMenuItem(value: 'clone', child: ListTile(leading: Icon(Icons.copy_rounded), title: Text('Clone'))),
              PopupMenuItem(
                value: 'delete',
                child: ListTile(
                  leading: Icon(Icons.delete_rounded, color: Theme.of(context).colorScheme.error),
                  title: Text('Delete', style: TextStyle(color: Theme.of(context).colorScheme.error)),
                ),
              ),
            ],
          ),
      ],
      slivers: [
        if (_fromCache) const SliverToBoxAdapter(child: OfflineNote()),
        if (job == null && _error == null)
          loadingSliver()
        else if (job == null)
          messageSliver(Message.error(_error!, onRetry: _load))
        else ...[
          SliverToBoxAdapter(
            child: Padding(
              padding: const EdgeInsets.fromLTRB(16, 0, 16, 8),
              child: Row(children: [
                Expanded(
                  child: FilledButton.icon(
                    onPressed: () => openRunNow(context, job, onStarted: _load),
                    icon: const Icon(Icons.play_arrow_rounded),
                    label: const Text('Run now'),
                  ),
                ),
                const SizedBox(width: 8),
                IconButton.filledTonal(tooltip: 'Edit', onPressed: _edit, icon: const Icon(Icons.edit_rounded)),
                IconButton.filledTonal(tooltip: 'Clone', onPressed: _clone, icon: const Icon(Icons.copy_rounded)),
              ]),
            ),
          ),
          const SliverToBoxAdapter(child: SectionTitle('Runs')),
          if (job.l('runs').isEmpty)
            const SliverToBoxAdapter(
              child: Message(icon: Icons.timeline_rounded, title: 'This job has not run yet', body: 'Tap Run now to start it.'),
            )
          else
            SliverPadding(
              padding: const EdgeInsets.symmetric(horizontal: 16),
              sliver: SliverList.builder(
                itemCount: job.l('runs').length,
                itemBuilder: (_, i) {
                  final runs = job.l('runs');
                  return RunRow(
                    run: runs[i],
                    showJob: false,
                    radius: groupRadius(i, runs.length),
                    onTap: () => _openRun(runs[i].i('id')),
                  );
                },
              ),
            ),
          const SliverToBoxAdapter(child: SectionTitle('Settings')),
          SliverToBoxAdapter(child: _settings(job)),
        ],
      ],
    );
  }

  Widget _settings(J job) {
    final config = job.o('config');
    final data = config.o('data');
    final split = data.o('split');
    final params = config.o('params');
    final o = _options;
    final projects = <int, String>{}, batches = <int, String>{};
    for (final p in o?.l('projects') ?? const <J>[]) {
      projects[p.i('id')] = p.s('name');
      for (final b in p.l('batches')) {
        batches[b.i('id')] = b.s('name');
      }
    }
    String names(List<String> ids, Map<int, String> lookup) =>
        ids.map((id) => lookup[int.tryParse(id)] ?? '#$id').join(', ');
    final classMap = data.o('class_map').m;
    final changed = [
      for (final spec in o?.l('params') ?? const <J>[])
        if (!const {'epochs', 'imgsz', 'batch'}.contains(spec.s('key')) &&
            params.has(spec.s('key')) &&
            !sameParam(params[spec.s('key')], spec['default']))
          spec,
    ];
    final extra = extraToText(config['extra']);
    final classify = job.s('task') == 'classify';
    final rows = <Widget>[
      FactRow('Kind', classify ? 'Classifier (one class per image)' : 'Detection (boxes)'),
      FactRow('Projects', data.strs('project_ids').isEmpty ? 'None' : names(data.strs('project_ids'), projects)),
      if (data.strs('batch_ids').isNotEmpty) FactRow('Single batches', names(data.strs('batch_ids'), batches)),
      FactRow(
        'Images used',
        data.strs('statuses').map((s) => _statusWords[s] ?? s).join(', ') +
            (classify
                ? '. Images with no class are left out'
                : data['include_empty'] == false
                    ? '. Images with no boxes are left out'
                    : ''),
      ),
      FactRow(
        'Validation',
        split.s('mode') == 'batch'
            ? 'Batches: ${names(split.strs('val_batch_ids'), batches)}'
            : '${((split.has('val_ratio') ? split.d('val_ratio') : 0.1) * 100).round()}% of the images, seed ${split.i('seed')}',
      ),
      if (classMap.isNotEmpty)
        FactRow('Class changes',
            classMap.entries.map((e) => e.value == null ? '${e.key} is left out' : '${e.key} becomes ${e.value}').join('\n')),
      if (data.o('batch_rules').m.isNotEmpty) FactRow('Batch rules', '${data.o('batch_rules').m.length} batches have their own rules'),
      FactRow('Start model', baseModelLabel(config.o('model').s('base'), o)),
      FactRow('Compute', '${job.i('gpu_count')} ${job.i('gpu_count') == 1 ? 'GPU' : 'GPUs'}, priority ${job.i('priority')}'),
      FactRow('Epochs', params.s('epochs')),
      FactRow('Image size', params.s('imgsz')),
      FactRow('Batch size', params.s('batch')),
      for (final spec in changed) FactRow(spec.s('label'), '${params.s(spec.s('key'))} (default ${spec.s('default')})', strong: true),
      if (extra.isNotEmpty) FactRow('Extra arguments', extra),
    ];
    return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      Grouped(children: rows),
      Padding(
        padding: const EdgeInsets.fromLTRB(24, 8, 24, 0),
        child: Text('Parameters not listed here use their default value.',
            style: Theme.of(context).textTheme.bodySmall!.copyWith(color: Theme.of(context).colorScheme.onSurfaceVariant)),
      ),
    ]);
  }
}

/// Opens the Run now sheet for [job]. Changes there are for this run only. When the run
/// starts, its page opens and [onStarted] is called.
Future<void> openRunNow(BuildContext context, J job, {VoidCallback? onStarted}) async {
  final app = AppScope.read(context);
  final runId = await showModalBottomSheet<int>(
    context: context,
    isScrollControlled: true,
    useSafeArea: true,
    useRootNavigator: true, // covers the bottom bar
    builder: (_) => AppScope(state: app, child: GlassSheet(child: _RunNowSheet(job: job))),
  );
  if (runId == null) return;
  onStarted?.call();
  await push(TrainingRunScreen(runId: runId));
}

class _RunNowSheet extends StatefulWidget {
  final J job;
  const _RunNowSheet({required this.job});

  @override
  State<_RunNowSheet> createState() => _RunNowSheetState();
}

class _RunNowSheetState extends State<_RunNowSheet> {
  late final J _params = widget.job.o('config').o('params');
  late final _epochs = TextEditingController(text: _params.s('epochs'));
  late final _imgsz = TextEditingController(text: _params.s('imgsz'));
  late final _batch = TextEditingController(text: _params.s('batch'));
  late final _priority = TextEditingController(text: '${widget.job.i('priority')}');
  late final _extra = TextEditingController(text: extraToText(widget.job.o('config')['extra']));
  late int _gpus = widget.job.i('gpu_count').clamp(1, 64);
  int _maxGpus = 1;
  int? _reuse;
  List<J> _runs = const [];
  bool _busy = false;

  @override
  void initState() {
    super.initState();
    _maxGpus = _gpus;
    _loadMore();
  }

  /// The old runs (for their data snapshots) and how many GPUs one run may ask for.
  Future<void> _loadMore() async {
    final app = AppScope.read(context);
    try {
      final job = J.of(await app.req((a) => a.get('/training/jobs/${widget.job.i('id')}/')));
      final opts = J.of(await app.req((a) => a.get('/training/options/', {'template': widget.job.s('template')})));
      if (!mounted) return;
      setState(() {
        _runs = job.l('runs').where((r) => r.b('has_snapshot')).toList();
        _maxGpus = opts.i('max_gpus').clamp(1, 64);
        if (_gpus > _maxGpus) _maxGpus = _gpus;
      });
    } catch (_) {
      // The sheet still works without the old runs.
    }
  }

  Future<void> _start() async {
    final app = AppScope.read(context);
    final changed = <String, dynamic>{};
    void put(String key, TextEditingController c) {
      final t = c.text.trim();
      if (t.isNotEmpty && t != _params.s(key)) changed[key] = t;
    }

    put('epochs', _epochs);
    put('imgsz', _imgsz);
    put('batch', _batch);
    setState(() => _busy = true);
    try {
      final d = J.of(await app.req((a) => a.post('/training/jobs/${widget.job.i('id')}/run/', {
            'config': {
              'params': changed,
              'extra': _extra.text,
              if (_reuse != null) 'data': {'reuse_run': _reuse},
            },
            'gpu_count': _gpus,
            'priority': _priority.text.trim(),
          })));
      app.showToast('Run ${d.i('number')} is queued');
      if (mounted) Navigator.pop(context, d.i('id'));
    } catch (e) {
      app.showToast(errText(e), error: true);
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final tt = Theme.of(context).textTheme;
    final cs = Theme.of(context).colorScheme;
    const digits = TextInputType.numberWithOptions(signed: true);
    return Padding(
      padding: EdgeInsets.only(bottom: MediaQuery.viewInsetsOf(context).bottom),
      child: SingleChildScrollView(
        padding: const EdgeInsets.fromLTRB(24, 0, 24, 24),
        child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Text('Run "${widget.job.s('name')}"', style: tt.headlineSmall),
          const SizedBox(height: 4),
          Text('Changes here are for this run only. The job keeps its saved values.',
              style: tt.bodyMedium!.copyWith(color: cs.onSurfaceVariant)),
          const SizedBox(height: 16),
          Row(children: [
            Expanded(child: TextField(controller: _epochs, keyboardType: digits, decoration: const InputDecoration(labelText: 'Epochs'))),
            const SizedBox(width: 8),
            Expanded(child: TextField(controller: _imgsz, keyboardType: digits, decoration: const InputDecoration(labelText: 'Image size'))),
            const SizedBox(width: 8),
            Expanded(child: TextField(controller: _batch, keyboardType: digits, decoration: const InputDecoration(labelText: 'Batch size'))),
          ]),
          const SizedBox(height: 12),
          Row(children: [
            Expanded(
              child: DropdownButtonFormField<int>(
                initialValue: _gpus,
                decoration: const InputDecoration(labelText: 'GPUs'),
                items: [for (var n = 1; n <= _maxGpus; n++) DropdownMenuItem(value: n, child: Text('$n'))],
                onChanged: (v) => setState(() => _gpus = v ?? _gpus),
              ),
            ),
            const SizedBox(width: 8),
            Expanded(
              child: TextField(
                controller: _priority,
                keyboardType: digits,
                decoration: const InputDecoration(labelText: 'Priority', helperText: 'Higher starts earlier'),
              ),
            ),
          ]),
          const SizedBox(height: 12),
          DropdownButtonFormField<int?>(
            initialValue: _reuse,
            isExpanded: true,
            decoration: const InputDecoration(
              labelText: 'Data',
              helperText: 'A new snapshot has the images verified since the last run. An old one gives a fair comparison with that run.',
              helperMaxLines: 3,
            ),
            items: [
              const DropdownMenuItem<int?>(value: null, child: Text('Take a new snapshot of the data')),
              for (final r in _runs)
                DropdownMenuItem<int?>(value: r.i('id'), child: Text('Use the snapshot of run ${r.i('number')} again')),
            ],
            onChanged: (v) => setState(() => _reuse = v),
          ),
          const SizedBox(height: 12),
          TextField(
            controller: _extra,
            minLines: 2,
            maxLines: 5,
            style: const TextStyle(fontFamily: 'monospace'),
            decoration: const InputDecoration(
              labelText: 'Extra arguments (optional)',
              hintText: 'copy_paste: 0.1',
              alignLabelWithHint: true,
            ),
          ),
          const SizedBox(height: 20),
          FilledButton.icon(
            onPressed: _busy ? null : _start,
            icon: _busy
                ? const SizedBox.square(dimension: 18, child: CircularProgressIndicator(strokeWidth: 2))
                : const Icon(Icons.play_arrow_rounded),
            label: const Text('Run now'),
          ),
        ]),
      ),
    );
  }
}
