// New or edit training job. Port of the webapp job form: the kind of model (detection
// or classification), name, the projects and batches to train on, which images and how
// to split them, the start model, the GPUs and the training parameters.
// The data counts below the data choices come from the server and follow every change.
// Save keeps the job. Save and run also queues a run and opens its page.

import 'dart:async';

import 'package:material_ui/material_ui.dart';

import '../../data/api.dart';
import '../../main.dart';
import '../../nav.dart';
import '../theme.dart';
import '../widgets/page.dart';
import '../widgets/training_parts.dart';
import 'training_job_screen.dart';
import 'training_run_screen.dart';

const _statusLabels = {
  'verified': 'Verified',
  'annotated': 'Annotated, not verified yet',
  'being_annotated': 'In progress',
  'inferred': 'Not started (model boxes only)',
};

class TrainingJobFormScreen extends StatefulWidget {
  /// The job to edit. Null makes a new job.
  final int? jobId;
  const TrainingJobFormScreen({super.key, this.jobId});

  @override
  State<TrainingJobFormScreen> createState() => _TrainingJobFormScreenState();
}

/// What one class becomes: kept or not, and its name in the model.
class _ClassEdit {
  bool keep;
  String target;
  _ClassEdit(this.keep, this.target);
}

class _TrainingJobFormScreenState extends State<TrainingJobFormScreen> {
  bool get _isEdit => widget.jobId != null;

  J? _options;
  Object? _error;
  String _task = 'detect';

  final _name = TextEditingController(), _desc = TextEditingController();
  final _valRatio = TextEditingController(), _seed = TextEditingController();
  final _priority = TextEditingController(), _extra = TextEditingController();
  final Map<String, TextEditingController> _numbers = {};
  final Map<String, dynamic> _params = {};

  Set<int> _projectIds = {}, _batchIds = {}, _valBatchIds = {};
  final Set<int> _open = {};
  Set<String> _statuses = {'verified'};
  String _splitMode = 'ratio';
  bool _includeEmpty = true;
  Map<String, dynamic> _batchRules = {};
  final Map<String, _ClassEdit> _classEdits = {};
  String _base = '';
  int _gpus = 1;

  J? _preview;
  String? _previewError;
  bool _previewBusy = false;
  Timer? _debounce;
  String _saving = '';

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _debounce?.cancel();
    for (final c in [_name, _desc, _valRatio, _seed, _priority, _extra, ..._numbers.values]) {
      c.dispose();
    }
    super.dispose();
  }

  Future<void> _load() async {
    final app = AppScope.read(context);
    setState(() {
      _options = null;
      _error = null;
    });
    try {
      // The job first: its kind decides which projects and start models are offered.
      final job = _isEdit ? J.of(await app.req((a) => a.get('/training/jobs/${widget.jobId}/'))) : null;
      final template = job?.s('template') ?? (_task == 'classify' ? 'yolo_classify' : 'yolo_detect');
      final opts = J.of(await app.req((a) => a.get('/training/options/', {'template': template})));
      if (!mounted) return;
      setState(() {
        _options = opts;
        _fill(job != null && job.o('config').m.isNotEmpty ? job.o('config') : opts.o('default_config'), job);
      });
      _schedulePreview();
    } catch (e) {
      if (mounted) setState(() => _error = e);
    }
  }

  /// The form from a stored config.
  void _fill(J config, J? job) {
    final data = config.o('data');
    final split = data.o('split');
    // Old jobs have no task in their config. Their "task" field says it.
    _task = job?.ns('task') ?? data.ns('task') ?? 'detect';
    if (job != null) {
      _name.text = job.s('name');
      _desc.text = job.s('description');
    }
    _projectIds = data.strs('project_ids').map(int.parse).toSet();
    _batchIds = data.strs('batch_ids').map(int.parse).toSet();
    _statuses = data.strs('statuses').toSet();
    if (_statuses.isEmpty) _statuses = {'verified'};
    _splitMode = split.ns('mode') ?? 'ratio';
    _valRatio.text = split.has('val_ratio') ? split.s('val_ratio') : '0.1';
    _seed.text = split.has('seed') ? split.s('seed') : '0';
    _valBatchIds = split.strs('val_batch_ids').map(int.parse).toSet();
    _includeEmpty = data['include_empty'] != false;
    _batchRules = Map.of(data.o('batch_rules').m);
    _classEdits.clear();
    data.o('class_map').m.forEach((name, target) => _classEdits[name] = _ClassEdit(target != null, target == null ? name : '$target'));
    _base = config.o('model').ns('base') ?? '';
    _gpus = job?.i('gpu_count') ?? 1;
    if (_gpus < 1) _gpus = 1;
    _priority.text = '${job?.i('priority') ?? 0}';
    _extra.text = extraToText(config['extra']);
    _params
      ..clear()
      ..addAll(config.o('params').m);
    for (final spec in _options!.l('params')) {
      final key = spec.s('key');
      if (!_params.containsKey(key)) _params[key] = spec['default'];
      if (spec.s('type') == 'int' || spec.s('type') == 'float') {
        (_numbers[key] ??= TextEditingController()).text = '${_params[key] ?? ''}';
      }
    }
    _open
      ..clear()
      ..addAll([
        for (final p in _options!.l('projects'))
          if (p.l('batches').any((b) => _batchIds.contains(b.i('id')))) p.i('id'),
      ]);
    _preview = null;
  }

  Future<void> _switchKind(String task) async {
    if (task == _task) return;
    _task = task;
    await _load();
  }

  Map<String, dynamic> _dataForPreview() => {
        'task': _task,
        'project_ids': _projectIds.toList(),
        'batch_ids': _batchIds.toList(),
        'statuses': _statuses.toList(),
        'split': _splitMode == 'batch'
            ? {'mode': 'batch', 'val_batch_ids': _valBatchIds.toList()}
            : {'mode': 'ratio', 'val_ratio': _valRatio.text.trim(), 'seed': _seed.text.trim()},
        'include_empty': _includeEmpty,
        'batch_rules': _batchRules,
      };

  /// Only the classes that change: a new name, or null for a class that is left out.
  Map<String, String?> _classMap() => {
        for (final e in _classEdits.entries)
          if (!e.value.keep)
            e.key: null
          else if (e.value.target.trim().isNotEmpty && e.value.target.trim() != e.key)
            e.key: e.value.target.trim(),
      };

  bool get _hasData => _projectIds.isNotEmpty || _batchIds.isNotEmpty;

  /// Counts the data half a second after the last change.
  void _schedulePreview() {
    _debounce?.cancel();
    if (!_hasData) {
      setState(() {
        _preview = null;
        _previewError = null;
      });
      return;
    }
    _debounce = Timer(const Duration(milliseconds: 500), _runPreview);
  }

  Future<void> _runPreview() async {
    if (!mounted) return;
    final app = AppScope.read(context);
    setState(() => _previewBusy = true);
    try {
      final d = J.of(await app.req((a) => a.post('/training/preview/', {'data': _dataForPreview()})));
      if (mounted) {
        setState(() {
          _preview = d;
          _previewError = null;
        });
      }
    } catch (e) {
      if (mounted) setState(() => _previewError = errText(e));
    } finally {
      if (mounted) setState(() => _previewBusy = false);
    }
  }

  void _change(VoidCallback f) {
    setState(f);
    _schedulePreview();
  }

  Map<String, dynamic> _payload() {
    final params = <String, dynamic>{};
    for (final spec in _options!.l('params')) {
      final key = spec.s('key');
      final c = _numbers[key];
      params[key] = c != null ? c.text.trim() : _params[key];
    }
    return {
      'template': _task == 'classify' ? 'yolo_classify' : 'yolo_detect',
      'name': _name.text.trim(),
      'description': _desc.text.trim(),
      'gpu_count': _gpus,
      'priority': _priority.text.trim(),
      'config': {
        'data': {..._dataForPreview(), 'class_map': _classMap()},
        'model': {'base': _base},
        'params': params,
        'extra': _extra.text,
      },
    };
  }

  Future<void> _save(bool andRun) async {
    final app = AppScope.read(context);
    final nav = Navigator.of(context);
    setState(() => _saving = andRun ? 'run' : 'save');
    int jobId;
    try {
      final d = J.of(await app.req((a) => _isEdit
          ? a.patch('/training/jobs/${widget.jobId}/', _payload())
          : a.post('/training/jobs/', _payload())));
      jobId = d.i('id');
    } catch (e) {
      app.showToast(errText(e), error: true);
      if (mounted) setState(() => _saving = '');
      return;
    }
    if (!andRun) {
      app.showToast('Job saved');
      if (_isEdit) {
        nav.pop();
      } else {
        nav.pushReplacement(SpringRoute(builder: (_) => TrainingJobScreen(jobId: jobId)));
      }
      return;
    }
    try {
      final run = J.of(await app.req((a) => a.post('/training/jobs/$jobId/run/')));
      app.showToast('Job saved. Run ${run.i('number')} is queued.');
      nav.pushReplacement(SpringRoute(builder: (_) => TrainingRunScreen(runId: run.i('id'))));
    } catch (e) {
      // The job is saved. Only the run did not start.
      app.showToast('The job is saved, but the run could not start. ${errText(e)}', error: true);
      nav.pushReplacement(SpringRoute(builder: (_) => TrainingJobScreen(jobId: jobId)));
    }
  }

  @override
  Widget build(BuildContext context) {
    final o = _options;
    return DrishtiPage(
      title: _isEdit ? 'Edit job' : 'New training job',
      slivers: [
        if (_error != null)
          messageSliver(Message.error(_error!, onRetry: _load))
        else if (o == null)
          loadingSliver()
        else
          SliverToBoxAdapter(child: _form(o)),
      ],
    );
  }

  Widget _form(J o) {
    final cs = Theme.of(context).colorScheme;
    final tt = Theme.of(context).textTheme;
    final classify = _task == 'classify';
    final hint = tt.bodySmall!.copyWith(color: cs.onSurfaceVariant);
    final busy = _saving.isNotEmpty;
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      // Kind of model.
      TrainingCard(
        title: 'Kind of model',
        sub: _isEdit ? 'The kind of a saved job can not be changed. Make a new job for the other kind.' : null,
        child: SegmentedButton<String>(
          segments: const [
            ButtonSegment(value: 'detect', label: Text('Detection'), icon: Icon(Icons.crop_free_rounded)),
            ButtonSegment(value: 'classify', label: Text('Classification'), icon: Icon(Icons.label_rounded)),
          ],
          selected: {_task},
          onSelectionChanged: _isEdit ? null : (s) => _switchKind(s.first),
        ),
      ),
      TrainingCard(
        title: 'Name and description',
        child: Column(children: [
          TextField(controller: _name, decoration: const InputDecoration(labelText: 'Name', hintText: 'Part detector, yolo11m')),
          const SizedBox(height: 12),
          TextField(controller: _desc, minLines: 1, maxLines: 3, decoration: const InputDecoration(labelText: 'Description (optional)')),
        ]),
      ),
      // Data.
      TrainingCard(
        title: 'Data',
        sub: 'Each run takes a fresh snapshot, so new verified images are included.',
        child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Text('Projects and batches', style: tt.labelLarge),
          const SizedBox(height: 4),
          if (o.l('projects').isEmpty)
            Text('There is no ${classify ? 'classification' : 'detection'} project yet.', style: hint)
          else
            for (final p in o.l('projects')) _projectRow(p),
          Text('A ticked project also covers batches added to it later.', style: hint),
          const SizedBox(height: 16),
          Text('Use images with these statuses', style: tt.labelLarge),
          const SizedBox(height: 6),
          Wrap(spacing: 6, runSpacing: 6, children: [
            for (final s in o.strs('statuses'))
              FilterChip(
                label: Text(classify && s == 'inferred' ? 'Not started (draft class only)' : _statusLabels[s] ?? s),
                selected: _statuses.contains(s),
                onSelected: (on) => _change(() => on ? _statuses.add(s) : _statuses.remove(s)),
              ),
          ]),
          const SizedBox(height: 16),
          Text('Validation images', style: tt.labelLarge),
          const SizedBox(height: 6),
          SegmentedButton<String>(
            segments: const [
              ButtonSegment(value: 'ratio', label: Text('A share')),
              ButtonSegment(value: 'batch', label: Text('Whole batches')),
            ],
            selected: {_splitMode},
            onSelectionChanged: (s) => _change(() => _splitMode = s.first),
          ),
          const SizedBox(height: 10),
          if (_splitMode == 'ratio') ...[
            Row(children: [
              Expanded(
                child: TextField(
                  controller: _valRatio,
                  keyboardType: const TextInputType.numberWithOptions(decimal: true),
                  onChanged: (_) => _schedulePreview(),
                  decoration: const InputDecoration(labelText: 'Share, like 0.1'),
                ),
              ),
              const SizedBox(width: 8),
              Expanded(
                child: TextField(
                  controller: _seed,
                  keyboardType: TextInputType.number,
                  onChanged: (_) => _schedulePreview(),
                  decoration: const InputDecoration(labelText: 'Seed'),
                ),
              ),
            ]),
            const SizedBox(height: 4),
            Text('The same seed puts the same images into validation every time.', style: hint),
          ] else ...[
            if (_coveredBatches(o).isEmpty)
              Text('Tick a project or a batch first.', style: hint)
            else
              Wrap(spacing: 6, runSpacing: 6, children: [
                for (final (b, project) in _coveredBatches(o))
                  FilterChip(
                    label: Text('$project / ${b.s('name')}'),
                    selected: _valBatchIds.contains(b.i('id')),
                    onSelected: (on) => _change(() => on ? _valBatchIds.add(b.i('id')) : _valBatchIds.remove(b.i('id'))),
                  ),
              ]),
            const SizedBox(height: 4),
            Text('Ticked batches are used for validation only. The rest is for training.', style: hint),
          ],
          const SizedBox(height: 8),
          if (classify)
            Text('Images with no class are always left out. They can not teach a classifier anything.', style: hint)
          else
            SwitchListTile(
              contentPadding: EdgeInsets.zero,
              title: const Text('Keep images with no boxes'),
              subtitle: const Text('They teach the model what background looks like.'),
              value: _includeEmpty,
              onChanged: (v) => _change(() => _includeEmpty = v),
            ),
          if (_batchRules.isNotEmpty)
            Text('${_batchRules.length} batches have their own share or class rules. Change those on the web.', style: hint),
        ]),
      ),
      _previewCard(classify),
      // Model and compute.
      TrainingCard(
        title: 'Start model',
        child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Material(
            color: cs.surfaceContainerHigh,
            borderRadius: BorderRadius.circular(Corners.l),
            child: ListTile(
              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(Corners.l)),
              leading: const Icon(Icons.psychology_rounded),
              title: Text(_base.isEmpty ? 'Pick a model' : baseModelLabel(_base, o)),
              subtitle: const Text('Tap to change'),
              trailing: const Icon(Icons.expand_more_rounded),
              onTap: _pickModel,
            ),
          ),
          const SizedBox(height: 12),
          Row(children: [
            Expanded(
              child: DropdownButtonFormField<int>(
                initialValue: _gpus,
                decoration: const InputDecoration(labelText: 'GPUs'),
                items: [
                  for (var n = 1; n <= (o.i('max_gpus') < _gpus ? _gpus : o.i('max_gpus').clamp(1, 64)); n++)
                    DropdownMenuItem(value: n, child: Text('$n')),
                ],
                onChanged: (v) => setState(() => _gpus = v ?? _gpus),
              ),
            ),
            const SizedBox(width: 8),
            Expanded(
              child: TextField(
                controller: _priority,
                keyboardType: const TextInputType.numberWithOptions(signed: true),
                decoration: const InputDecoration(labelText: 'Priority', helperText: 'Higher starts earlier'),
              ),
            ),
          ]),
        ]),
      ),
      _paramsCard(o),
      TrainingCard(
        title: 'Extra arguments',
        sub: 'Other ultralytics training arguments, one "name: value" per line.',
        child: TextField(
          controller: _extra,
          minLines: 2,
          maxLines: 6,
          style: const TextStyle(fontFamily: 'monospace'),
          decoration: const InputDecoration(hintText: 'copy_paste: 0.1'),
        ),
      ),
      Padding(
        padding: const EdgeInsets.fromLTRB(16, 8, 16, 0),
        child: Row(children: [
          Expanded(
            child: OutlinedButton.icon(
              onPressed: busy ? null : () => _save(false),
              icon: _saving == 'save' ? _spinner() : const Icon(Icons.save_rounded),
              label: const Text('Save'),
            ),
          ),
          const SizedBox(width: 8),
          Expanded(
            child: FilledButton.icon(
              onPressed: busy ? null : () => _save(true),
              icon: _saving == 'run' ? _spinner() : const Icon(Icons.play_arrow_rounded),
              label: const Text('Save and run'),
            ),
          ),
        ]),
      ),
    ]);
  }

  static Widget _spinner() => const SizedBox.square(dimension: 18, child: CircularProgressIndicator(strokeWidth: 2));

  /// Every batch the current choice covers, with its project name. For the validation picker.
  List<(J, String)> _coveredBatches(J o) => [
        for (final p in o.l('projects'))
          for (final b in p.l('batches'))
            if (_projectIds.contains(p.i('id')) || _batchIds.contains(b.i('id'))) (b, p.s('name')),
      ];

  Widget _projectRow(J p) {
    final cs = Theme.of(context).colorScheme;
    final tt = Theme.of(context).textTheme;
    final id = p.i('id');
    final whole = _projectIds.contains(id);
    final open = _open.contains(id);
    final batches = p.l('batches');
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      Row(children: [
        Checkbox(value: whole, onChanged: (v) => _change(() => v == true ? _projectIds.add(id) : _projectIds.remove(id))),
        Expanded(
          child: InkWell(
            onTap: () => setState(() => open ? _open.remove(id) : _open.add(id)),
            child: Padding(
              padding: const EdgeInsets.symmetric(vertical: 8),
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text(p.s('name'), style: tt.bodyLarge),
                Text('${batches.length} ${batches.length == 1 ? 'batch' : 'batches'}',
                    style: tt.bodySmall!.copyWith(color: cs.onSurfaceVariant)),
              ]),
            ),
          ),
        ),
        IconButton(
          tooltip: open ? 'Hide batches' : 'Show batches',
          onPressed: () => setState(() => open ? _open.remove(id) : _open.add(id)),
          icon: Icon(open ? Icons.expand_less_rounded : Icons.expand_more_rounded),
        ),
      ]),
      if (open)
        Padding(
          padding: const EdgeInsets.only(left: 28),
          child: Column(children: [
            if (batches.isEmpty) Text('No batches.', style: tt.bodySmall!.copyWith(color: cs.onSurfaceVariant)),
            for (final b in batches)
              CheckboxListTile(
                dense: true,
                contentPadding: EdgeInsets.zero,
                controlAffinity: ListTileControlAffinity.leading,
                value: whole || _batchIds.contains(b.i('id')),
                onChanged: whole ? null : (v) => _change(() => v == true ? _batchIds.add(b.i('id')) : _batchIds.remove(b.i('id'))),
                title: Text(b.s('name')),
                subtitle: Text('${b.i('verified_images')} of ${b.i('total_images')} verified'),
              ),
          ]),
        ),
    ]);
  }

  Widget _previewCard(bool classify) {
    final cs = Theme.of(context).colorScheme;
    final tt = Theme.of(context).textTheme;
    final hint = tt.bodySmall!.copyWith(color: cs.onSurfaceVariant);
    final p = _preview;
    Widget body;
    if (!_hasData) {
      body = Text('Tick a project or a batch to see the counts.', style: hint);
    } else if (_previewError != null) {
      body = Text(_previewError!, style: tt.bodyMedium!.copyWith(color: cs.error));
    } else if (p == null) {
      body = const Center(child: Padding(padding: EdgeInsets.all(8), child: CircularProgressIndicator()));
    } else {
      final classes = p.l('classes');
      final outputs = <String>[];
      for (final c in classes) {
        final e = _classEdits[c.s('name')] ?? _ClassEdit(true, c.s('name'));
        if (e.keep && e.target.trim().isNotEmpty && !outputs.contains(e.target.trim())) outputs.add(e.target.trim());
      }
      body = Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        NumberGrid(padding: EdgeInsets.zero, tiles: [
          NumberTile(label: 'Images', value: '${p.i('images')}'),
          NumberTile(label: 'Train', value: '${p.i('train_images')}', tone: cs.tertiary),
          NumberTile(label: 'Validation', value: '${p.i('val_images')}', tone: cs.secondary),
          NumberTile(label: 'Classes in the model', value: '${outputs.length}', tone: cs.verified),
        ]),
        if (p.i('images') == 0) ...[
          const SizedBox(height: 8),
          Text('No image matches. Check the statuses.', style: tt.bodyMedium!.copyWith(color: cs.error)),
        ],
        const SizedBox(height: 14),
        Text('Classes', style: tt.labelLarge),
        Text('Switch a class off to leave it out. Tap a name to rename it. Give two classes the same name to merge them.',
            style: hint),
        const SizedBox(height: 4),
        if (classes.isEmpty) Text('No classes in these batches.', style: hint),
        for (final c in classes) _classRow(c, classify),
      ]);
    }
    return TrainingCard(
      title: 'What the model will see',
      trailing: _previewBusy ? const SizedBox.square(dimension: 18, child: CircularProgressIndicator(strokeWidth: 2)) : null,
      child: body,
    );
  }

  Widget _classRow(J c, bool classify) {
    final cs = Theme.of(context).colorScheme;
    final tt = Theme.of(context).textTheme;
    final name = c.s('name');
    final e = _classEdits[name] ?? _ClassEdit(true, name);
    final renamed = e.keep && e.target.trim() != name;
    return Padding(
      padding: EdgeInsets.zero,
      child: Row(children: [
        Expanded(
          child: InkWell(
            onTap: !e.keep
                ? null
                : () async {
                    final t = await promptText(context, title: 'Name in the model', label: 'Class name', initial: e.target);
                    if (t == null || !mounted) return;
                    setState(() => _classEdits[name] = _ClassEdit(true, t));
                  },
            child: Padding(
              padding: const EdgeInsets.symmetric(vertical: 6),
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text(renamed ? '$name becomes ${e.target.trim()}' : name,
                    style: tt.bodyMedium!.copyWith(
                        color: e.keep ? null : cs.onSurfaceVariant, decoration: e.keep ? null : TextDecoration.lineThrough)),
                Text('${c.i('boxes')} ${unitOf(classify ? 'classify' : 'detect')}', style: tt.bodySmall!.copyWith(color: cs.onSurfaceVariant)),
              ]),
            ),
          ),
        ),
        Switch(value: e.keep, onChanged: (v) => setState(() => _classEdits[name] = _ClassEdit(v, e.target))),
      ]),
    );
  }

  Future<void> _pickModel() async {
    final o = _options!;
    // Standard models come in families (YOLO, ResNet and so on), each its own group.
    final groups = <String, List<J>>{};
    for (final m in o.l('base_models')) {
      final g = m.s('group');
      groups.putIfAbsent(g.isEmpty || g == 'YOLO' ? 'YOLO' : '$g (torchvision)', () => []).add(m);
    }
    if (o.l('uploaded_models').isNotEmpty) groups['Uploaded models'] = o.l('uploaded_models');
    if (o.l('run_models').isNotEmpty) groups['Best weights of a run'] = o.l('run_models');
    final app = AppScope.read(context);
    final picked = await showModalBottomSheet<String>(
      context: context,
      isScrollControlled: true,
      useSafeArea: true,
      useRootNavigator: true,
      builder: (ctx) => AppScope(
        state: app,
        child: GlassSheet(
          child: SizedBox(
            height: MediaQuery.sizeOf(ctx).height * 0.75,
            child: ListView(padding: const EdgeInsets.only(bottom: 24), children: [
              Padding(
                padding: const EdgeInsets.fromLTRB(24, 0, 24, 8),
                child: Text('Start model', style: Theme.of(ctx).textTheme.headlineSmall),
              ),
              for (final e in groups.entries) ...[
                Padding(
                  padding: const EdgeInsets.fromLTRB(24, 12, 24, 4),
                  child: Text(e.key, style: Theme.of(ctx).textTheme.labelLarge!.copyWith(color: Theme.of(ctx).colorScheme.primary)),
                ),
                for (final m in e.value)
                  ListTile(
                    contentPadding: const EdgeInsets.symmetric(horizontal: 24),
                    title: Text(m.s('label')),
                    trailing: m.s('value') == _base ? const Icon(Icons.check_rounded) : null,
                    onTap: () => Navigator.pop(ctx, m.s('value')),
                  ),
              ],
            ]),
          ),
        ),
      ),
    );
    if (picked != null && mounted) setState(() => _base = picked);
  }

  Widget _paramsCard(J o) {
    final groups = <String, List<J>>{};
    for (final spec in o.l('params')) {
      groups.putIfAbsent(spec.s('group'), () => []).add(spec);
    }
    final names = groups.keys.toList();
    return TrainingCard(
      title: 'Training parameters',
      sub: 'Bold names differ from the default.',
      padding: const EdgeInsets.fromLTRB(16, 14, 16, 8),
      child: Column(children: [
        for (final (i, g) in names.indexed)
          ExpansionTile(
            title: Text(g),
            initiallyExpanded: i == 0,
            shape: const Border(),
            collapsedShape: const Border(),
            tilePadding: EdgeInsets.zero,
            childrenPadding: const EdgeInsets.only(bottom: 8),
            children: [for (final spec in groups[g]!) _paramField(spec)],
          ),
      ]),
    );
  }

  bool _isDefault(J spec) {
    final key = spec.s('key');
    final c = _numbers[key];
    return sameParam(c != null ? c.text.trim() : _params[key], spec['default']);
  }

  Widget _paramField(J spec) {
    final tt = Theme.of(context).textTheme;
    final key = spec.s('key');
    final changed = !_isDefault(spec);
    final label = Text(spec.s('label'), style: changed ? tt.bodyLarge!.copyWith(fontWeight: FontWeight.w700) : tt.bodyLarge);
    final help = spec.ns('help');
    void reset() => setState(() {
          _params[key] = spec['default'];
          _numbers[key]?.text = spec.s('default');
        });
    final resetButton = changed
        ? IconButton(tooltip: 'Reset to default (${spec.s('default')})', onPressed: reset, icon: const Icon(Icons.restart_alt_rounded))
        : null;
    switch (spec.s('type')) {
      case 'bool':
        return SwitchListTile(
          contentPadding: EdgeInsets.zero,
          title: label,
          subtitle: help == null ? null : Text(help),
          value: _params[key] == true,
          onChanged: (v) => setState(() => _params[key] = v),
        );
      case 'choice':
        final choices = spec.strs('choices');
        final value = choices.contains('${_params[key]}') ? '${_params[key]}' : spec.s('default');
        return Padding(
          padding: const EdgeInsets.symmetric(vertical: 6),
          child: Row(children: [
            Expanded(
              child: DropdownButtonFormField<String>(
                key: ValueKey('$key:$value'), // a reset shows the new value
                initialValue: value,
                decoration: InputDecoration(labelText: spec.s('label'), helperText: help, helperMaxLines: 3),
                items: [for (final c in choices) DropdownMenuItem(value: c, child: Text(c))],
                onChanged: (v) => setState(() => _params[key] = v),
              ),
            ),
            ?resetButton,
          ]),
        );
      default:
        return Padding(
          padding: const EdgeInsets.symmetric(vertical: 6),
          child: TextField(
            controller: _numbers[key],
            keyboardType: TextInputType.numberWithOptions(signed: true, decimal: spec.s('type') == 'float'),
            onChanged: (_) => setState(() {}),
            decoration: InputDecoration(
              label: label,
              helperText: help,
              helperMaxLines: 3,
              suffixIcon: resetButton,
            ),
          ),
        );
    }
  }
}
