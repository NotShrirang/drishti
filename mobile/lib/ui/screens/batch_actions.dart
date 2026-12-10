// Batch Detail actions: assign, filters, smart assign, reassign, classes, quality check, export.

import 'dart:async';

import 'package:material_ui/material_ui.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../data/api.dart';
import '../../data/models.dart';
import '../../main.dart';
import '../theme.dart';
import '../widgets/brand.dart';
import '../widgets/nav_bar.dart';
import '../widgets/page.dart';
import 'batch_detail_screen.dart';
import 'create_batch_screen.dart';

String personName(J u) {
  final full = '${u.s('first_name')} ${u.s('last_name')}'.trim();
  return full.isEmpty ? u.s('username') : full;
}

// ---------------------------------------------------------------------------
// Assign selected images to one annotator. POST /assignments/
// ---------------------------------------------------------------------------

Future<bool?> showAssignSheet(BuildContext context, {required int batchId, required List<int> imageIds, required List<J> annotators}) {
  final app = AppScope.read(context);
  return showModalBottomSheet<bool>(
    context: context,
    isScrollControlled: true,
    useSafeArea: true,
    useRootNavigator: true, // covers the bottom bar
    builder: (ctx) => GlassSheet(
      child: ConstrainedBox(
        constraints: BoxConstraints(maxHeight: MediaQuery.sizeOf(ctx).height * 0.7),
        child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(24, 0, 24, 12),
            child: Text('Assign ${imageIds.length} ${imageIds.length == 1 ? 'image' : 'images'} to', style: Theme.of(ctx).textTheme.headlineSmall),
          ),
          if (annotators.isEmpty)
            const Padding(padding: EdgeInsets.all(24), child: Text('No annotators yet. Add one in Users.'))
          else
            Flexible(
              child: ListView(shrinkWrap: true, padding: const EdgeInsets.fromLTRB(12, 0, 12, 24), children: [
                for (final u in annotators)
                  ListTile(
                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(Corners.l)),
                    leading: CircleAvatar(child: Text(personName(u)[0].toUpperCase())),
                    title: Text(personName(u)),
                    subtitle: Text('@${u.s('username')}'),
                    onTap: () async {
                      final ok = await act(ctx, () => app.req((a) => a.post('/assignments/', {
                                'batch_id': batchId,
                                'annotator_id': u.i('id'),
                                'image_ids': imageIds,
                              })),
                          done: '${imageIds.length} assigned to ${personName(u)}');
                      if (ctx.mounted) Navigator.pop(ctx, ok);
                    },
                  ),
              ]),
            ),
        ]),
      ),
    ),
  );
}

// ---------------------------------------------------------------------------
// Image grid filters
// ---------------------------------------------------------------------------

Future<bool?> showFilterSheet(BuildContext context,
    {required GridFilters f, required List<ClassLabel> classes, required List<J> annotators, required bool admin}) {
  return showModalBottomSheet<bool>(
    context: context,
    isScrollControlled: true,
    useSafeArea: true,
    useRootNavigator: true, // covers the bottom bar
    builder: (_) => GlassSheet(child: _FilterSheet(f: f, classes: classes, annotators: annotators, admin: admin)),
  );
}

class _FilterSheet extends StatefulWidget {
  final GridFilters f;
  final List<ClassLabel> classes;
  final List<J> annotators;
  final bool admin;
  const _FilterSheet({required this.f, required this.classes, required this.annotators, required this.admin});

  @override
  State<_FilterSheet> createState() => _FilterSheetState();
}

class _FilterSheetState extends State<_FilterSheet> {
  late String? status = widget.f.status, assignment = widget.f.assignment, count = widget.f.count, quality = widget.f.quality;
  late int? assignedTo = widget.f.assignedTo;
  late Set<int> classIds = {...widget.f.classIds};

  Widget _group<T>(String title, List<(T?, String)> opts, T? value, void Function(T?) set) => Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Padding(padding: const EdgeInsets.fromLTRB(0, 16, 0, 8), child: Text(title, style: Theme.of(context).textTheme.titleSmall)),
          Wrap(spacing: 8, runSpacing: 8, children: [
            for (final (v, l) in opts) ChoiceChip(label: Text(l), selected: value == v, onSelected: (_) => setState(() => set(v))),
          ]),
        ],
      );

  @override
  Widget build(BuildContext context) {
    final tt = Theme.of(context).textTheme;
    return ConstrainedBox(
      constraints: BoxConstraints(maxHeight: MediaQuery.sizeOf(context).height * 0.85),
      child: Column(mainAxisSize: MainAxisSize.min, children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(24, 0, 16, 0),
          child: Row(children: [
            Expanded(child: Text('Filter images', style: tt.headlineSmall)),
            TextButton(
              onPressed: () => setState(() {
                status = assignment = count = quality = null;
                assignedTo = null;
                classIds = {};
              }),
              child: const Text('Clear all'),
            ),
          ]),
        ),
        Flexible(
          child: SingleChildScrollView(
            padding: const EdgeInsets.fromLTRB(24, 0, 24, 16),
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              _group<String>('Status', const [(null, 'Any'), ('inferred', 'Not started'), ('being_annotated', 'In progress'), ('annotated', 'Annotated'), ('verified', 'Verified'), ('skipped', 'Skipped')], status, (v) => status = v),
              if (widget.admin)
                _group<String>('Assignment', const [(null, 'Any'), ('assigned', 'Assigned'), ('unassigned', 'Not assigned')], assignment, (v) => assignment = v),
              if (widget.admin && widget.annotators.isNotEmpty)
                _group<int>('Assigned to', [(null, 'Anyone'), for (final u in widget.annotators) (u.i('id'), personName(u))], assignedTo, (v) => assignedTo = v),
              _group<String>('Boxes', const [(null, 'Any'), ('0', 'None'), ('1-5', '1 to 5'), ('6-10', '6 to 10'), ('11-20', '11 to 20'), ('21+', '21 or more')], count, (v) => count = v),
              _group<String>('Quality', const [(null, 'Any'), ('issues', 'Has issues'), ('okay', 'No issues')], quality, (v) => quality = v),
              if (widget.classes.isNotEmpty) ...[
                Padding(padding: const EdgeInsets.fromLTRB(0, 16, 0, 8), child: Text('Has class', style: tt.titleSmall)),
                Wrap(spacing: 8, runSpacing: 8, children: [
                  for (final c in widget.classes)
                    FilterChip(
                      avatar: CircleAvatar(backgroundColor: parseColor(c.color, c.classId), radius: 7),
                      label: Text(c.name),
                      selected: classIds.contains(c.classId),
                      onSelected: (v) => setState(() => v ? classIds.add(c.classId) : classIds.remove(c.classId)),
                    ),
                ]),
              ],
            ]),
          ),
        ),
        SafeArea(
          top: false,
          child: Padding(
            padding: const EdgeInsets.fromLTRB(24, 8, 24, 16),
            child: SizedBox(
              width: double.infinity,
              child: FilledButton(
                onPressed: () {
                  widget.f
                    ..status = status
                    ..assignment = assignment
                    ..assignedTo = assignedTo
                    ..count = count
                    ..quality = quality
                    ..classIds = classIds;
                  Navigator.pop(context, true);
                },
                child: const Text('Show images'),
              ),
            ),
          ),
        ),
      ]),
    );
  }
}

// ---------------------------------------------------------------------------
// Smart assign. POST /assignments/smart_assign/
// ---------------------------------------------------------------------------

class SmartAssignScreen extends StatefulWidget {
  final int batchId;
  final List<J> annotators;
  const SmartAssignScreen({super.key, required this.batchId, required this.annotators});

  @override
  State<SmartAssignScreen> createState() => _SmartAssignScreenState();
}

class _SmartAssignScreenState extends State<SmartAssignScreen> {
  String _mode = 'equal';
  final Set<int> _picked = {};
  final Map<int, double> _pct = {};
  double _count = 50;
  int? _unassigned;
  bool _busy = false;

  @override
  void initState() {
    super.initState();
    AppScope.read(context).req((a) => a.get('/batches/${widget.batchId}/all_image_ids/', {'assignment': 'unassigned'})).then((d) {
      if (mounted) setState(() => _unassigned = J.of(d).i('total'));
    }).catchError((_) {});
  }

  int get _pctSum => _picked.fold(0.0, (s, id) => s + (_pct[id] ?? 0)).round();

  int _preview(int id) {
    final n = _unassigned ?? 0;
    final k = _picked.length;
    if (k == 0) return 0;
    final order = _picked.toList();
    return switch (_mode) {
      'fixed_count' => _count.round().clamp(0, n),
      'percentage' => (n * (_pct[id] ?? 0) / 100).floor(),
      _ => n ~/ k + (order.indexOf(id) < n % k ? 1 : 0),
    };
  }

  Future<void> _submit() async {
    final app = AppScope.read(context);
    if (_picked.isEmpty) return app.showToast('Pick at least one annotator.', error: true);
    if (_mode == 'percentage' && _pctSum != 100) return app.showToast('Percentages must add up to 100. Now: $_pctSum.', error: true);
    setState(() => _busy = true);
    try {
      final r = J.of(await app.req((a) => a.post('/assignments/smart_assign/', {
            'batch_id': widget.batchId,
            'distribution_mode': _mode,
            'annotator_allocations': [
              for (final id in _picked) {'annotator_id': id, if (_mode == 'percentage') 'percentage': _pct[id] ?? 0},
            ],
            if (_mode == 'fixed_count') 'count_per_annotator': _count.round(),
          })));
      app.showToast('${groupDigits(r.i('total_assigned'))} images assigned');
      if (mounted) Navigator.pop(context, true);
    } catch (e) {
      app.showToast(errText(e), error: true);
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    final tt = Theme.of(context).textTheme;
    const modes = [
      ('equal', 'Equal', 'Split the unassigned images evenly.'),
      ('fixed_count', 'Fixed count', 'Give each person the same number.'),
      ('percentage', 'Percentage', 'Give each person a share you choose.'),
      ('round_robin', 'Round robin', 'Deal images out one by one, in turn.'),
      ('speed_based', 'By speed', 'Faster annotators get more, from past speed.'),
    ];
    return DrishtiPage(
      title: 'Assign images',
      section: Section.batches,
      subtitle: _unassigned == null ? 'Counting unassigned images' : '${groupDigits(_unassigned!)} images are not assigned yet.',
      fab: FloatingActionButton.extended(
        onPressed: _busy ? null : _submit,
        icon: _busy ? const ExpressiveLoader(size: 28) : const Icon(Icons.check_rounded),
        label: const Text('Assign'),
      ),
      slivers: [
        SliverToBoxAdapter(
          child: RadioGroup<String>(
            groupValue: _mode,
            onChanged: (v) => setState(() => _mode = v!),
            child: Grouped(children: [
              for (final (k, l, d) in modes) RadioListTile<String>(value: k, title: Text(l), subtitle: Text(d)),
            ]),
          ),
        ),
        if (_mode == 'fixed_count')
          SliverToBoxAdapter(
            child: Padding(
              padding: const EdgeInsets.fromLTRB(24, 16, 24, 0),
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Row(children: [
                  Expanded(child: Text('Images per person', style: tt.titleSmall)),
                  Text('${_count.round()}', style: tabular(emphasized(tt.titleLarge!))),
                ]),
                Slider(value: _count, min: 1, max: 500, divisions: 499, onChanged: (v) => setState(() => _count = v)),
              ]),
            ),
          ),
        SliverToBoxAdapter(
          child: SectionTitle('Annotators',
              trailing: _mode == 'percentage'
                  ? Text('$_pctSum% of 100%', style: tabular(tt.labelLarge!.copyWith(color: _pctSum == 100 ? cs.verified : cs.error)))
                  : null),
        ),
        if (widget.annotators.isEmpty)
          const SliverToBoxAdapter(child: Message(icon: Icons.group_off_rounded, title: 'No annotators yet', body: 'Add them in Users.'))
        else
          SliverPadding(
            padding: const EdgeInsets.symmetric(horizontal: 16),
            sliver: SliverList.builder(
              itemCount: widget.annotators.length,
              itemBuilder: (_, i) {
                final u = widget.annotators[i];
                final id = u.i('id');
                final on = _picked.contains(id);
                return Padding(
                  padding: const EdgeInsets.only(bottom: 2),
                  child: Material(
                    color: on ? cs.secondaryContainer : cs.surfaceContainerLow,
                    borderRadius: groupRadius(i, widget.annotators.length),
                    clipBehavior: Clip.antiAlias,
                    child: Column(children: [
                      CheckboxListTile(
                        value: on,
                        onChanged: (v) => setState(() => v! ? _picked.add(id) : _picked.remove(id)),
                        title: Text(personName(u)),
                        subtitle: Text(on && _unassigned != null ? 'About ${groupDigits(_preview(id))} images' : '@${u.s('username')}'),
                      ),
                      if (on && _mode == 'percentage')
                        Padding(
                          padding: const EdgeInsets.fromLTRB(16, 0, 16, 8),
                          child: Row(children: [
                            Expanded(
                              child: Slider(value: _pct[id] ?? 0, min: 0, max: 100, divisions: 20, onChanged: (v) => setState(() => _pct[id] = v)),
                            ),
                            SizedBox(width: 48, child: Text('${(_pct[id] ?? 0).round()}%', style: tabular(tt.labelLarge!))),
                          ]),
                        ),
                    ]),
                  ),
                );
              },
            ),
          ),
      ],
    );
  }
}

// ---------------------------------------------------------------------------
// Reassign images from one person to others. POST /assignments/reassign_images/
// ---------------------------------------------------------------------------

class ReassignScreen extends StatefulWidget {
  final int batchId;
  final List<J> annotators;
  const ReassignScreen({super.key, required this.batchId, required this.annotators});

  @override
  State<ReassignScreen> createState() => _ReassignScreenState();
}

class _ReassignScreenState extends State<ReassignScreen> {
  List<J>? _summary;
  int? _from;
  double _count = 1;
  bool _onlyPending = true;
  String _mode = 'single';
  int? _to;
  final Set<int> _targets = {};
  bool _busy = false;

  @override
  void initState() {
    super.initState();
    AppScope.read(context).req((a) => a.get('/assignments/batch_annotator_summary/', {'batch_id': widget.batchId})).then((d) {
      if (mounted) setState(() => _summary = J.of(d).l('annotators').where((a) => a.i('total_assigned') > 0).toList());
    }).catchError((e) {
      if (mounted) setState(() => _summary = const []);
    });
  }

  J? get _fromJ => _summary?.where((a) => a.i('id') == _from).firstOrNull;
  int get _max => _fromJ == null ? 1 : (_onlyPending ? _fromJ!.i('pending') : _fromJ!.i('total_assigned'));

  Future<void> _submit() async {
    final app = AppScope.read(context);
    if (_from == null) return app.showToast('Choose whose images to move.', error: true);
    if (_mode == 'single' && _to == null) return app.showToast('Choose who gets them.', error: true);
    if (_mode == 'distribute' && _targets.length < 2) return app.showToast('Choose at least two people to share them.', error: true);
    setState(() => _busy = true);
    try {
      final r = J.of(await app.req((a) => a.post('/assignments/reassign_images/', {
            'batch_id': widget.batchId,
            'from_annotator_id': _from,
            'image_count': _count.round(),
            'only_pending': _onlyPending,
            'mode': _mode,
            if (_mode == 'single') 'to_annotator_id': _to,
            if (_mode == 'distribute') 'target_annotators': [for (final t in _targets) {'annotator_id': t}],
            if (_mode == 'distribute') 'distribution_method': 'equal',
          })));
      app.showToast('${groupDigits(r.i('total_reassigned'))} images moved');
      if (mounted) Navigator.pop(context, true);
    } catch (e) {
      app.showToast(errText(e), error: true);
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final tt = Theme.of(context).textTheme;
    final s = _summary;
    final others = widget.annotators.where((u) => u.i('id') != _from).toList();
    return DrishtiPage(
      title: 'Move images',
      section: Section.batches,
      subtitle: 'Take images from one person and give them to others.',
      fab: FloatingActionButton.extended(
        onPressed: _busy ? null : _submit,
        icon: _busy ? const ExpressiveLoader(size: 28) : const Icon(Icons.swap_horiz_rounded),
        label: const Text('Move'),
      ),
      slivers: [
        if (s == null)
          loadingSliver()
        else if (s.isEmpty)
          messageSliver(const Message(icon: Icons.group_off_rounded, title: 'Nobody has images in this batch yet'))
        else ...[
          const SliverToBoxAdapter(child: SectionTitle('From')),
          SliverToBoxAdapter(
            child: RadioGroup<int>(
              groupValue: _from,
              onChanged: (v) => setState(() {
                _from = v;
                _count = _max.toDouble().clamp(1, double.infinity);
                _to = null;
                _targets.remove(v);
              }),
              child: Grouped(children: [
                for (final a in s)
                  RadioListTile<int>(
                    value: a.i('id'),
                    title: Text(a.s('full_name').isEmpty ? a.s('username') : a.s('full_name')),
                    subtitle: Text('${a.i('pending')} pending of ${a.i('total_assigned')}'),
                  ),
              ]),
            ),
          ),
          if (_from != null) ...[
            SliverToBoxAdapter(
              child: Padding(
                padding: const EdgeInsets.fromLTRB(24, 16, 24, 0),
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  SwitchListTile(
                    contentPadding: EdgeInsets.zero,
                    value: _onlyPending,
                    onChanged: (v) => setState(() {
                      _onlyPending = v;
                      _count = _count.clamp(1, _max.toDouble().clamp(1, double.infinity));
                    }),
                    title: const Text('Only images not done yet'),
                  ),
                  Row(children: [
                    Expanded(child: Text('How many', style: tt.titleSmall)),
                    Text('${_count.round()}', style: tabular(emphasized(tt.titleLarge!))),
                  ]),
                  if (_max > 1)
                    Slider(value: _count.clamp(1, _max.toDouble()), min: 1, max: _max.toDouble(), onChanged: (v) => setState(() => _count = v)),
                  const SizedBox(height: 8),
                  SegmentedButton<String>(
                    segments: const [
                      ButtonSegment(value: 'single', label: Text('To one person')),
                      ButtonSegment(value: 'distribute', label: Text('Share out')),
                    ],
                    selected: {_mode},
                    onSelectionChanged: (v) => setState(() => _mode = v.first),
                  ),
                ]),
              ),
            ),
            const SliverToBoxAdapter(child: SectionTitle('To')),
            SliverToBoxAdapter(
              child: RadioGroup<int>(
                groupValue: _to,
                onChanged: (v) => setState(() => _to = v),
                child: Grouped(children: [
                  for (final u in others)
                    _mode == 'single'
                        ? RadioListTile<int>(value: u.i('id'), title: Text(personName(u)))
                        : CheckboxListTile(
                            value: _targets.contains(u.i('id')),
                            onChanged: (v) => setState(() => v! ? _targets.add(u.i('id')) : _targets.remove(u.i('id'))),
                            title: Text(personName(u)),
                          ),
                ]),
              ),
            ),
          ],
        ],
      ],
    );
  }
}

// ---------------------------------------------------------------------------
// Classes: rename and recolour. POST /batches/{id}/update_labels/
// ---------------------------------------------------------------------------

class LabelsScreen extends StatefulWidget {
  final int batchId;
  final List<J> labels;
  const LabelsScreen({super.key, required this.batchId, required this.labels});

  @override
  State<LabelsScreen> createState() => _LabelsScreenState();
}

class _LabelsScreenState extends State<LabelsScreen> {
  late final List<LabelDraft> _l = [
    for (final c in widget.labels) LabelDraft(c.i('class_id'), c.s('name'), parseColor(c.s('color'), c.i('class_id'))),
  ]..sort((a, b) => a.classId.compareTo(b.classId));
  late final Map<int, int> _counts = {for (final c in widget.labels) c.i('class_id'): c.i('count')};
  bool _busy = false;

  Future<void> _save() async {
    setState(() => _busy = true);
    final app = AppScope.read(context);
    final ok = await act(context, () => app.req((a) => a.post('/batches/${widget.batchId}/update_labels/', {
              'labels': [for (final l in _l) l.toJson()],
            })), done: 'Classes saved');
    if (!mounted) return;
    if (ok) {
      Navigator.pop(context, true);
    } else {
      setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    return DrishtiPage(
      title: 'Classes',
      section: Section.batches,
      subtitle: 'Rename a class or change its colour. Boxes keep their class.',
      fab: FloatingActionButton.extended(
        onPressed: _busy ? null : _save,
        icon: _busy ? const ExpressiveLoader(size: 28) : const Icon(Icons.save_rounded),
        label: const Text('Save classes'),
      ),
      slivers: [
        if (_l.isEmpty)
          messageSliver(const Message(icon: Icons.label_off_rounded, title: 'This batch has no classes yet'))
        else
          SliverPadding(
            padding: const EdgeInsets.symmetric(horizontal: 16),
            sliver: SliverList.builder(
              itemCount: _l.length,
              itemBuilder: (_, i) {
                final l = _l[i];
                return Padding(
                  padding: const EdgeInsets.only(bottom: 2),
                  child: Material(
                    color: cs.surfaceContainerLow,
                    borderRadius: groupRadius(i, _l.length),
                    clipBehavior: Clip.antiAlias,
                    child: ListTile(
                      leading: CircleAvatar(backgroundColor: l.color, child: Text('${l.classId}', style: TextStyle(color: onColor(l.color)))),
                      title: Text(l.name),
                      subtitle: Text('${groupDigits(_counts[l.classId] ?? 0)} boxes'),
                      trailing: const Icon(Icons.edit_rounded),
                      onTap: () async {
                        final r = await showDialog<LabelDraft>(context: context, builder: (_) => LabelDialog(draft: LabelDraft(l.classId, l.name, l.color), idLocked: true));
                        if (r != null) setState(() => l..name = r.name..color = r.color);
                      },
                    ),
                  ),
                );
              },
            ),
          ),
      ],
    );
  }
}

// ---------------------------------------------------------------------------
// Quality check. Runs image by image in the background, like the webapp:
// GET all_image_ids, then POST validate_image_annotations per image.
// ---------------------------------------------------------------------------

class ValidationRunner extends ChangeNotifier {
  static final Map<int, ValidationRunner> _runs = {};
  static ValidationRunner? of(int batchId) => _runs[batchId];

  final int batchId;
  final Map<String, dynamic> params;
  int done = 0, total = 0, issues = 0;
  String current = '';
  final List<J> recent = [];
  bool finished = false, cancelled = false;
  String? error;

  ValidationRunner._(this.batchId, this.params);

  static ValidationRunner start(BuildContext context, int batchId, Map<String, dynamic> params) {
    final old = _runs[batchId];
    if (old != null && !old.finished) return old;
    final r = ValidationRunner._(batchId, params);
    _runs[batchId] = r;
    r._run(AppScope.read(context));
    return r;
  }

  void cancel() {
    cancelled = true;
    notifyListeners();
  }

  Future<void> _run(dynamic app) async {
    try {
      final d = J.of(await app.req((a) => a.get('/batches/$batchId/all_image_ids/')));
      final ids = (d['image_ids'] as List? ?? const []).map((e) => (e as num).toInt()).toList();
      total = ids.length;
      notifyListeners();
      for (final id in ids) {
        if (cancelled) break;
        try {
          final r = J.of(await app.req((a) => a.post('/batches/$batchId/validate_image_annotations/', {'image_id': id, ...params})));
          current = r.s('image_filename');
          final found = r.l('annotations_with_issues');
          issues += found.length;
          recent.insertAll(0, found);
          if (recent.length > 6) recent.removeRange(6, recent.length);
        } catch (e) {
          if (e is NetworkError) rethrow;
        }
        done++;
        notifyListeners();
      }
    } catch (e) {
      error = errText(e);
    }
    finished = true;
    notifyListeners();
  }
}

class ValidationCard extends StatelessWidget {
  final ValidationRunner runner;
  const ValidationCard({super.key, required this.runner});

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    final tt = Theme.of(context).textTheme;
    return ListenableBuilder(
      listenable: runner,
      builder: (context, _) => Padding(
        padding: const EdgeInsets.fromLTRB(16, 0, 16, 12),
        child: Container(
          padding: const EdgeInsets.all(16),
          decoration: BoxDecoration(color: cs.secondaryContainer, borderRadius: BorderRadius.circular(Corners.xl)),
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Row(children: [
              ExpressiveLoader(size: 32, color: cs.onSecondaryContainer),
              const SizedBox(width: 12),
              Expanded(
                child: Text(runner.total == 0 ? 'Starting the quality check' : 'Checking ${runner.done} of ${runner.total}',
                    style: tabular(tt.titleSmall!.copyWith(color: cs.onSecondaryContainer))),
              ),
              TextButton(onPressed: runner.cancelled ? null : runner.cancel, child: const Text('Stop')),
            ]),
            const SizedBox(height: 10),
            ProgressBar(value: runner.total == 0 ? 0 : runner.done / runner.total, wavy: true),
            const SizedBox(height: 8),
            Text(
              '${runner.issues} issues found${runner.current.isEmpty ? '' : '. Now: ${runner.current}'}',
              style: tt.bodySmall!.copyWith(color: cs.onSecondaryContainer),
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
            ),
          ]),
        ),
      ),
    );
  }
}

class ValidateScreen extends StatefulWidget {
  final int batchId;
  final List<J> labels;
  const ValidateScreen({super.key, required this.batchId, required this.labels});

  @override
  State<ValidateScreen> createState() => _ValidateScreenState();
}

class _ValidateScreenState extends State<ValidateScreen> {
  double _blur = 50, _pixel = 8, _area = 0.2;
  final Map<int, double> _perClass = {};

  Widget _slider(String title, String help, double v, double min, double max, String Function(double) fmt, void Function(double) set) {
    final tt = Theme.of(context).textTheme;
    return Padding(
      padding: const EdgeInsets.fromLTRB(16, 12, 16, 4),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Row(children: [
          Expanded(child: Text(title, style: tt.titleSmall)),
          Text(fmt(v), style: tabular(emphasized(tt.titleMedium!))),
        ]),
        Text(help, style: tt.bodySmall!.copyWith(color: Theme.of(context).colorScheme.onSurfaceVariant)),
        Slider(value: v, min: min, max: max, onChanged: (x) => setState(() => set(x))),
      ]),
    );
  }

  @override
  Widget build(BuildContext context) {
    final runner = ValidationRunner.of(widget.batchId);
    final running = runner != null && !runner.finished;
    return DrishtiPage(
      title: 'Check quality',
      section: Section.batches,
      subtitle: 'Marks boxes that are blurry, pixelated or too small. Runs one image at a time. You can leave this screen.',
      fab: running
          ? null
          : FloatingActionButton.extended(
              onPressed: () {
                ValidationRunner.start(context, widget.batchId, {
                  'blur_threshold': _blur.round(),
                  'pixelation_threshold': _pixel.round(),
                  'min_area_ratio': _area / 100,
                  if (_perClass.isNotEmpty) 'class_thresholds': {for (final e in _perClass.entries) '${e.key}': e.value / 100},
                });
                AppScope.read(context).showToast('Quality check started');
                setState(() {});
              },
              icon: const Icon(Icons.play_arrow_rounded),
              label: const Text('Start check'),
            ),
      slivers: [
        if (running) SliverToBoxAdapter(child: ValidationCard(runner: runner)),
        SliverToBoxAdapter(
          child: Grouped(children: [
            _slider('Blur limit', 'Lower values mark fewer boxes as blurry.', _blur, 10, 200, (v) => '${v.round()}', (v) => _blur = v),
            _slider('Pixelation limit', 'Smallest box side in pixels before it counts as pixelated.', _pixel, 2, 30, (v) => '${v.round()} px', (v) => _pixel = v),
            _slider('Smallest box', 'Boxes smaller than this share of the image count as too small.', _area, 0.01, 5, (v) => '${v.toStringAsFixed(2)}%', (v) => _area = v),
          ]),
        ),
        if (widget.labels.isNotEmpty) ...[
          const SliverToBoxAdapter(child: SectionTitle('Smallest box per class')),
          SliverToBoxAdapter(
            child: Grouped(children: [
              for (final c in widget.labels)
                _slider(c.s('name'), _perClass.containsKey(c.i('class_id')) ? 'Own limit for this class.' : 'Uses the general limit until you move it.',
                    _perClass[c.i('class_id')] ?? _area, 0.01, 5, (v) => '${v.toStringAsFixed(2)}%', (v) => _perClass[c.i('class_id')] = v),
            ]),
          ),
        ],
      ],
    );
  }
}

// ---------------------------------------------------------------------------
// Export. POST download_to_server, poll server_download_status, open the zip link.
// ---------------------------------------------------------------------------

class ExportScreen extends StatefulWidget {
  final int batchId;
  final String batchName;
  final Map<String, String> filters;
  final List<int> selected;
  const ExportScreen({super.key, required this.batchId, required this.batchName, required this.filters, required this.selected});

  @override
  State<ExportScreen> createState() => _ExportScreenState();
}

class _ExportScreenState extends State<ExportScreen> {
  late final _name = TextEditingController(text: widget.batchName);
  late String _scope = widget.selected.isNotEmpty ? 'selected' : (widget.filters.isNotEmpty ? 'filtered' : 'all');
  bool _serverOnly = false;
  J? _status;
  Timer? _t;
  bool _started = false;

  @override
  void initState() {
    super.initState();
    _poll(once: true);
  }

  @override
  void dispose() {
    _t?.cancel();
    _name.dispose();
    super.dispose();
  }

  Future<void> _poll({bool once = false}) async {
    try {
      final s = J.of(await AppScope.read(context).req((a) => a.get('/batches/${widget.batchId}/server_download_status/')));
      if (!mounted) return;
      setState(() => _status = s);
      final stage = s.s('export_stage');
      if (!once && (stage == 'downloading' || stage == 'zipping')) _t = Timer(const Duration(seconds: 1), _poll);
      if (!once && stage == 'completed' && s.b('export_zip_ready') && !_serverOnly) _openZip();
    } catch (_) {
      if (!once && mounted) _t = Timer(const Duration(seconds: 2), _poll);
    }
  }

  Future<void> _start() async {
    final app = AppScope.read(context);
    setState(() => _started = true);
    final ok = await act(context, () => app.req((a) => a.post('/batches/${widget.batchId}/download_to_server/', {
              'name': _name.text.trim().isEmpty ? widget.batchName : _name.text.trim(),
              'download_locally': !_serverOnly,
              if (_scope == 'selected') 'image_ids': widget.selected,
              if (_scope == 'filtered') 'filters': widget.filters,
              if (_scope == 'annotated' || _scope == 'verified') 'filters': {'status': _scope},
            })), done: 'Export started');
    if (!mounted) return;
    if (ok) {
      _poll();
    } else {
      setState(() => _started = false);
    }
  }

  /// The zip comes from the server with the login token in the link, like the webapp.
  /// It opens in the browser, which downloads it.
  Future<void> _openZip() async {
    final api = AppScope.read(context).api;
    if (api == null) return;
    final url = Uri.parse('${api.base}/batches/${widget.batchId}/download_zip/?token=${Uri.encodeComponent(api.token ?? '')}');
    if (!await launchUrl(url, mode: LaunchMode.externalApplication) && mounted) {
      AppScope.read(context).showToast('No app on this phone can open the download link.', error: true);
    }
  }

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    final tt = Theme.of(context).textTheme;
    final s = _status;
    final stage = s?.s('export_stage') ?? 'idle';
    final running = stage == 'downloading' || stage == 'zipping';
    final scopes = [
      ('all', 'Whole batch'),
      ('annotated', 'Annotated images'),
      ('verified', 'Verified images'),
      if (widget.filters.isNotEmpty) ('filtered', 'Images matching the current filters'),
      if (widget.selected.isNotEmpty) ('selected', '${widget.selected.length} selected images'),
    ];
    return DrishtiPage(
      title: 'Export',
      section: Section.batches,
      subtitle: 'Images and YOLO labels, zipped on the server.',
      fab: running
          ? null
          : (stage == 'completed' && (s?.b('export_zip_ready') ?? false))
              ? FloatingActionButton.extended(onPressed: _openZip, icon: const Icon(Icons.download_rounded), label: const Text('Download zip'))
              : FloatingActionButton.extended(
                  onPressed: _started ? null : _start, icon: const Icon(Icons.archive_rounded), label: const Text('Start export')),
      slivers: [
        if (running || stage == 'completed' || stage == 'failed')
          SliverToBoxAdapter(
            child: Padding(
              padding: const EdgeInsets.fromLTRB(16, 0, 16, 12),
              child: Container(
                padding: const EdgeInsets.all(16),
                decoration: BoxDecoration(
                  color: stage == 'failed' ? cs.errorContainer : (stage == 'completed' ? cs.verified.withValues(alpha: 0.16) : cs.tertiaryContainer),
                  borderRadius: BorderRadius.circular(Corners.xl),
                ),
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Row(children: [
                    if (running) const ExpressiveLoader(size: 30) else Icon(stage == 'failed' ? Icons.error_rounded : Icons.check_circle_rounded),
                    const SizedBox(width: 12),
                    Expanded(
                      child: Text(
                        switch (stage) {
                          'downloading' => 'Collecting ${s!.i('export_current')} of ${s.i('export_total')}',
                          'zipping' => 'Making the zip',
                          'completed' => 'Export ready',
                          _ => 'Export failed',
                        },
                        style: tabular(tt.titleSmall!),
                      ),
                    ),
                  ]),
                  if (running && s!.i('export_total') > 0) ...[
                    const SizedBox(height: 10),
                    ProgressBar(value: s.i('export_current') / s.i('export_total'), wavy: true),
                  ],
                  if (s?.ns('export_folder') != null) ...[
                    const SizedBox(height: 8),
                    Text('Saved on the server in ${s!.s('export_folder')}', style: tt.bodySmall),
                  ],
                  if (stage == 'failed' && s?.ns('export_error_message') != null) Text(s!.s('export_error_message'), style: tt.bodySmall),
                ]),
              ),
            ),
          ),
        SliverToBoxAdapter(
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: 16),
            child: TextField(controller: _name, enabled: !running, decoration: const InputDecoration(labelText: 'Export name', prefixIcon: Icon(Icons.drive_file_rename_outline_rounded))),
          ),
        ),
        const SliverToBoxAdapter(child: SectionTitle('Which images')),
        SliverToBoxAdapter(
          child: RadioGroup<String>(
            groupValue: _scope,
            onChanged: (v) {
              if (!running) setState(() => _scope = v!);
            },
            child: Grouped(children: [
              for (final (k, l) in scopes) RadioListTile<String>(value: k, enabled: !running, title: Text(l)),
            ]),
          ),
        ),
        SliverToBoxAdapter(
          child: Padding(
            padding: const EdgeInsets.fromLTRB(8, 12, 8, 0),
            child: SwitchListTile(
              value: _serverOnly,
              onChanged: running ? null : (v) => setState(() => _serverOnly = v),
              title: const Text('Keep it on the server only'),
              subtitle: const Text('Skips the zip download to this phone.'),
            ),
          ),
        ),
      ],
    );
  }
}
