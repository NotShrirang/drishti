// Make classification data from boxes. Port of the webapp CropDatasetDialog.
// Each box of a detection project is cut out and saved as one small image with the class
// of the box. The crops go into a new batch of a classification project.
//
//   GET  /crops/options/   crop styles, models, detection batches, classification projects
//   POST /crops/preview/   {options}: image and box counts, and a few sample crops
//   POST /crops/           {options, project_id or project_name, batch_name}: start the job
// See backend/core/crops.py for the options.

import 'dart:convert';

import 'package:material_ui/material_ui.dart';

import '../../data/api.dart';
import '../../main.dart';
import '../../nav.dart';
import '../theme.dart';
import '../widgets/brand.dart';
import '../widgets/nav_bar.dart';
import '../widgets/page.dart';
import 'batches_screen.dart';

const _statusText = {
  'verified': 'Verified',
  'annotated': 'Annotated',
  'being_annotated': 'Being annotated',
  'inferred': 'Not started',
};

class CropDatasetScreen extends StatefulWidget {
  /// The detection project. Its batches are listed. Null lists the batches in [batchIds].
  final int? projectId;
  final String projectName;

  /// The batches ticked at the start.
  final List<int> batchIds;
  const CropDatasetScreen({super.key, required this.projectId, required this.projectName, this.batchIds = const []});

  @override
  State<CropDatasetScreen> createState() => _CropDatasetScreenState();
}

class _CropDatasetScreenState extends State<CropDatasetScreen> {
  J? _options;
  Object? _error;
  late final Set<int> _batchIds = {...widget.batchIds};
  Set<String> _statuses = {'verified'};
  String _source = 'annotations';
  int? _modelId;
  double _confidence = 0.25;
  bool _onlyWithoutBoxes = true;
  String _style = 'padding';
  double _padding = 10; // percent
  final _size = TextEditingController(text: '0');
  final _minSide = TextEditingController(text: '16');
  final Set<String> _skipClasses = {};
  String _labelState = 'annotated';
  int? _target; // null: a new project
  late final _projectName = TextEditingController(text: '${widget.projectName} crops');
  final _batchName = TextEditingController(text: 'Crops 1');
  J? _preview;
  J? _result;
  String _busy = '';

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _size.dispose();
    _minSide.dispose();
    _projectName.dispose();
    _batchName.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    setState(() => _error = null);
    try {
      final d = J.of(await AppScope.read(context).req((a) => a.get('/crops/options/')));
      if (!mounted) return;
      setState(() {
        _options = d;
        // Nothing picked by the caller: tick every batch of the project.
        if (_batchIds.isEmpty) _batchIds.addAll(_batches(d).map((b) => b.i('id')));
      });
    } catch (e) {
      if (mounted) setState(() => _error = e);
    }
  }

  List<J> _batches(J o) => o
      .l('batches')
      .where((b) => widget.projectId != null ? b.i('project_id') == widget.projectId : widget.batchIds.contains(b.i('id')))
      .toList();

  bool get _fromModel => _source == 'model';
  bool get _square => _style == 'square' || _style == 'letterbox';
  bool get _canRun => _batchIds.isNotEmpty && _statuses.isNotEmpty && (!_fromModel || _modelId != null);

  /// A changed option makes the old counts and samples wrong.
  void _change(VoidCallback f) => setState(() {
        f();
        _preview = null;
      });

  Map<String, dynamic> _body() => {
        'batch_ids': _batchIds.toList(),
        'statuses': _statuses.toList(),
        'source': _source,
        if (_fromModel) 'model_id': _modelId,
        'confidence': double.parse(_confidence.toStringAsFixed(2)),
        'only_without_boxes': _onlyWithoutBoxes,
        'style': _style,
        'padding': _padding / 100,
        'size': int.tryParse(_size.text.trim()) ?? 0,
        'min_side': int.tryParse(_minSide.text.trim()) ?? 16,
        'skip_classes': _skipClasses.toList(),
        'label_state': _labelState,
      };

  Future<void> _run(String kind) async {
    final app = AppScope.read(context);
    FocusScope.of(context).unfocus();
    if (kind == 'create' && _batchName.text.trim().isEmpty) return app.showToast('Give the new batch a name.', error: true);
    if (kind == 'create' && _target == null && _projectName.text.trim().isEmpty) {
      return app.showToast('Give the new project a name.', error: true);
    }
    setState(() => _busy = kind);
    try {
      if (kind == 'preview') {
        final d = J.of(await app.req((a) => a.post('/crops/preview/', {'options': _body()})));
        if (mounted) setState(() => _preview = d);
      } else {
        final d = J.of(await app.req((a) => a.post('/crops/', {
              'options': _body(),
              if (_target != null) 'project_id': _target,
              if (_target == null) 'project_name': _projectName.text.trim(),
              'batch_name': _batchName.text.trim(),
            })));
        if (mounted) setState(() => _result = d);
      }
    } catch (e) {
      app.showToast(errText(e), error: true);
    } finally {
      if (mounted) setState(() => _busy = '');
    }
  }

  Widget _title(String t) => Padding(
        padding: const EdgeInsets.fromLTRB(24, 20, 24, 8),
        child: Text(t, style: Theme.of(context).textTheme.titleMedium),
      );

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    final tt = Theme.of(context).textTheme;
    final o = _options;
    final r = _result;

    if (r != null) {
      return DrishtiPage(
        title: 'Crops started',
        section: Section.batches,
        subtitle: 'The crops go into the batch "${r.s('batch_name')}" of the project "${r.s('project_name')}". '
            'A big batch can take a few minutes.',
        fab: FloatingActionButton.extended(
          heroTag: null,
          onPressed: () => Navigator.of(context).pushReplacement(
            SpringRoute(builder: (_) => BatchProgressScreen(batchId: r.i('batch_id'), name: r.s('batch_name'))),
          ),
          icon: const Icon(Icons.arrow_forward_rounded),
          label: const Text('Watch the progress'),
        ),
        slivers: const [],
      );
    }

    final p = _preview;
    return DrishtiPage(
      title: 'Make classification data',
      section: Section.batches,
      subtitle: 'Each box of "${widget.projectName}" is cut out and saved as one small image with the class of the box. '
          'The images here are not changed.',
      fab: o == null
          ? null
          : FloatingActionButton.extended(
              heroTag: null,
              onPressed: !_canRun || _busy.isNotEmpty ? null : () => _run('create'),
              icon: _busy == 'create' ? const ExpressiveLoader(size: 28) : const Icon(Icons.content_cut_rounded),
              label: const Text('Make crops'),
            ),
      slivers: [
        if (o == null && _error != null)
          messageSliver(Message.error(_error!, onRetry: _load))
        else if (o == null)
          loadingSliver()
        else ...[
          // ----- 1. which boxes -----
          SliverToBoxAdapter(child: _title('1. Which boxes')),
          SliverToBoxAdapter(
            child: _batches(o).isEmpty
                ? const Message(icon: Icons.folder_off_rounded, title: 'This project has no batch')
                : Grouped(children: [
                    for (final b in _batches(o))
                      CheckboxListTile(
                        value: _batchIds.contains(b.i('id')),
                        onChanged: (v) => _change(() => v! ? _batchIds.add(b.i('id')) : _batchIds.remove(b.i('id'))),
                        title: Text(b.s('name'), maxLines: 1, overflow: TextOverflow.ellipsis),
                        subtitle: Text('${groupDigits(b.i('images'))} images'),
                      ),
                  ]),
          ),
          SliverToBoxAdapter(
            child: Padding(
              padding: const EdgeInsets.fromLTRB(16, 12, 16, 0),
              child: Wrap(spacing: 8, runSpacing: 8, children: [
                for (final s in o.strs('statuses'))
                  FilterChip(
                    label: Text('${_statusText[s] ?? s} images'),
                    selected: _statuses.contains(s),
                    onSelected: (v) => _change(() => v ? _statuses.add(s) : _statuses.remove(s)),
                  ),
              ]),
            ),
          ),
          SliverToBoxAdapter(
            child: Padding(
              padding: const EdgeInsets.only(top: 12),
              child: RadioGroup<String>(
                groupValue: _source,
                onChanged: (v) => _change(() {
                  _source = v!;
                  if (_fromModel) {
                    if (_statuses.length == 1 && _statuses.first == 'verified') _statuses = {'inferred'};
                    _labelState = 'draft';
                  }
                }),
                child: Grouped(children: [
                  const RadioListTile<String>(value: 'annotations', title: Text('Use the boxes that are on the images')),
                  const RadioListTile<String>(
                    value: 'model',
                    title: Text('Run a model to find the boxes'),
                    subtitle: Text('For images that are not annotated. The images are not changed.'),
                  ),
                ]),
              ),
            ),
          ),
          if (_fromModel)
            SliverToBoxAdapter(
              child: Padding(
                padding: const EdgeInsets.fromLTRB(16, 16, 16, 0),
                child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                  if (o.l('models').isEmpty)
                    Container(
                      padding: const EdgeInsets.all(14),
                      decoration: BoxDecoration(color: cs.errorContainer, borderRadius: BorderRadius.circular(Corners.l)),
                      child: Text('No active detection model. Turn one on in Models first.',
                          style: tt.bodyMedium!.copyWith(color: cs.onErrorContainer)),
                    )
                  else
                    DropdownMenu<int>(
                      expandedInsets: EdgeInsets.zero,
                      initialSelection: _modelId,
                      label: const Text('Model'),
                      leadingIcon: const Icon(Icons.psychology_rounded),
                      onSelected: (v) => _change(() => _modelId = v),
                      dropdownMenuEntries: [
                        for (final m in o.l('models')) DropdownMenuEntry(value: m.i('id'), label: m.s('name')),
                      ],
                    ),
                  const SizedBox(height: 16),
                  Row(children: [
                    Expanded(child: Text('Confidence', style: tt.titleSmall)),
                    Text(_confidence.toStringAsFixed(2), style: tabular(emphasized(tt.titleMedium!))),
                  ]),
                  Slider(value: _confidence, min: 0.05, max: 0.95, divisions: 18, onChanged: (v) => _change(() => _confidence = v)),
                  Text('Boxes the model is less sure about are left out.', style: tt.bodySmall!.copyWith(color: cs.onSurfaceVariant)),
                  SwitchListTile(
                    contentPadding: EdgeInsets.zero,
                    value: _onlyWithoutBoxes,
                    onChanged: (v) => _change(() => _onlyWithoutBoxes = v),
                    title: const Text('Only images that have no box yet'),
                  ),
                ]),
              ),
            ),

          // ----- 2. how to cut -----
          SliverToBoxAdapter(child: _title('2. How to cut')),
          SliverToBoxAdapter(
            child: RadioGroup<String>(
              groupValue: _style,
              onChanged: (v) => _change(() => _style = v!),
              child: Grouped(children: [
                for (final s in o.l('styles'))
                  RadioListTile<String>(value: s.s('key'), title: Text(s.s('label')), subtitle: Text(s.s('help'))),
              ]),
            ),
          ),
          SliverToBoxAdapter(
            child: Padding(
              padding: const EdgeInsets.fromLTRB(24, 16, 24, 0),
              child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                if (_style != 'tight') ...[
                  Row(children: [
                    Expanded(child: Text('Padding', style: tt.titleSmall)),
                    Text('${_padding.round()}%', style: tabular(emphasized(tt.titleMedium!))),
                  ]),
                  Slider(value: _padding, min: 0, max: 200, divisions: 40, onChanged: (v) => _change(() => _padding = v)),
                  Text('Part of the box size added on each side.', style: tt.bodySmall!.copyWith(color: cs.onSurfaceVariant)),
                  const SizedBox(height: 16),
                ],
                Row(children: [
                  if (_square) ...[
                    Expanded(
                      child: TextField(
                        controller: _size,
                        keyboardType: TextInputType.number,
                        onChanged: (_) => _change(() {}),
                        decoration: const InputDecoration(labelText: 'Result size (px)', helperText: '0 keeps its own size'),
                      ),
                    ),
                    const SizedBox(width: 12),
                  ],
                  Expanded(
                    child: TextField(
                      controller: _minSide,
                      keyboardType: TextInputType.number,
                      onChanged: (_) => _change(() {}),
                      decoration: const InputDecoration(labelText: 'Smallest box (px)', helperText: 'Smaller boxes are left out'),
                    ),
                  ),
                ]),
                const SizedBox(height: 16),
                FilledButton.tonalIcon(
                  onPressed: !_canRun || _busy.isNotEmpty ? null : () => _run('preview'),
                  icon: _busy == 'preview' ? const ExpressiveLoader(size: 22) : const Icon(Icons.visibility_rounded),
                  label: const Text('Preview'),
                ),
              ]),
            ),
          ),

          // ----- preview -----
          if (p != null) ...[
            SliverToBoxAdapter(child: _title('Preview')),
            SliverToBoxAdapter(
              child: Padding(
                padding: const EdgeInsets.symmetric(horizontal: 24),
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text(
                    p.has('boxes')
                        ? '${groupDigits(p.i('images'))} images, ${groupDigits(p.i('boxes'))} boxes to cut. Untick a class to leave it out.'
                        : '${groupDigits(p.i('images'))} images. The number of boxes is only known after the model ran.',
                    style: tt.bodyMedium,
                  ),
                  const SizedBox(height: 10),
                  Wrap(spacing: 8, runSpacing: 8, children: [
                    for (final c in p.l('classes'))
                      FilterChip(
                        label: Text(c.has('boxes') ? '${c.s('name')} (${groupDigits(c.i('boxes'))})' : c.s('name')),
                        selected: !_skipClasses.contains(c.s('name')),
                        onSelected: (v) => setState(() => v ? _skipClasses.remove(c.s('name')) : _skipClasses.add(c.s('name'))),
                      ),
                  ]),
                  if (p.l('samples').isNotEmpty) ...[
                    const SizedBox(height: 14),
                    Wrap(spacing: 8, runSpacing: 8, children: [
                      for (final s in p.l('samples')) _Sample(s: s),
                    ]),
                  ],
                ]),
              ),
            ),
          ],

          // ----- 3. where to save -----
          SliverToBoxAdapter(child: _title('3. Where to save')),
          SliverToBoxAdapter(
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: 16),
              child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                DropdownMenu<int>(
                  expandedInsets: EdgeInsets.zero,
                  initialSelection: _target ?? -1,
                  label: const Text('Project'),
                  leadingIcon: const Icon(Icons.folder_rounded),
                  onSelected: (v) => setState(() => _target = v == -1 ? null : v),
                  dropdownMenuEntries: [
                    const DropdownMenuEntry(value: -1, label: 'A new classification project'),
                    for (final pr in o.l('projects')) DropdownMenuEntry(value: pr.i('id'), label: pr.s('name')),
                  ],
                ),
                if (_target == null) ...[
                  const SizedBox(height: 12),
                  TextField(controller: _projectName, decoration: const InputDecoration(labelText: 'Name of the new project')),
                ],
                const SizedBox(height: 12),
                TextField(controller: _batchName, decoration: const InputDecoration(labelText: 'Name of the new batch')),
                const SizedBox(height: 16),
                Text('The class of a crop is', style: tt.titleSmall),
                const SizedBox(height: 8),
                SegmentedButton<String>(
                  segments: const [
                    ButtonSegment(value: 'annotated', label: Text('Final')),
                    ButtonSegment(value: 'draft', label: Text('A first draft')),
                  ],
                  selected: {_labelState},
                  onSelectionChanged: (v) => setState(() => _labelState = v.first),
                ),
                const SizedBox(height: 6),
                Text(
                  _labelState == 'annotated'
                      ? 'The crops count as annotated and wait for verification.'
                      : 'The crops count as not started. An annotator confirms or changes each class.',
                  style: tt.bodySmall!.copyWith(color: cs.onSurfaceVariant),
                ),
              ]),
            ),
          ),
        ],
      ],
    );
  }
}

/// One sample crop from the preview. The server sends it as a data URL.
class _Sample extends StatelessWidget {
  final J s;
  const _Sample({required this.s});

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    final tt = Theme.of(context).textTheme;
    final url = s.s('image');
    final comma = url.indexOf(',');
    final bytes = comma < 0 ? null : base64Decode(url.substring(comma + 1));
    return SizedBox(
      width: 96,
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        ClipRRect(
          borderRadius: BorderRadius.circular(Corners.m),
          child: Container(
            width: 96,
            height: 96,
            color: cs.surfaceContainerHighest,
            child: bytes == null ? null : Image.memory(bytes, fit: BoxFit.contain, gaplessPlayback: true),
          ),
        ),
        const SizedBox(height: 4),
        Text('${s.s('class')}, ${s.i('width')}x${s.i('height')}', style: tt.labelSmall, maxLines: 1, overflow: TextOverflow.ellipsis),
      ]),
    );
  }
}
