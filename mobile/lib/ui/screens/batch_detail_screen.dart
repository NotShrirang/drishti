// Batch Detail. Port of the webapp BatchDetail page:
//   header, processing banner, QA alert, status tiles,
//   tabs: Images (filters, selection, assign, delete), Stats, QA issues, Flagged,
//   admin actions: smart assign, reassign, labels, validate, export, mark completed, delete,
//   add data (with its running jobs), move selected images, AI admin, classification crops.

import 'dart:async';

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
import 'annotate_screen.dart';
import 'batch_actions.dart';
import 'batch_ai_screen.dart';
import 'batch_move_sheet.dart';
import 'batches_screen.dart';
import 'create_batch_screen.dart';
import 'crop_dataset_screen.dart';
import 'projects_screen.dart';

class BatchDetailScreen extends StatefulWidget {
  final int batchId;
  final String name;
  const BatchDetailScreen({super.key, required this.batchId, required this.name});

  @override
  State<BatchDetailScreen> createState() => _BatchDetailScreenState();
}

/// Image grid filters. Same query params as the webapp.
class GridFilters {
  String? status, assignment, count, quality;
  int? assignedTo;
  Set<int> classIds = {};

  Map<String, String> get extra => {
        'assignment': ?assignment,
        if (assignedTo != null) 'assigned_to': '$assignedTo',
        'annotation_count': ?count,
        if (classIds.isNotEmpty) 'class_ids': (classIds.toList()..sort()).join(','),
        'quality': ?quality,
      };

  Map<String, String> get all => {'status': ?status, ...extra};
  int get active => all.length;
  void clear() {
    status = assignment = count = quality = null;
    assignedTo = null;
    classIds = {};
  }
}

class _BatchDetailScreenState extends State<BatchDetailScreen> {
  J? _batch, _stats;
  Object? _error;
  List<J> _annotators = const [];
  String _tab = 'images';

  // Image grid. Pages of 100, the same size annotate uses, so a grid position maps to a page.
  final _f = GridFilters();
  final List<J> _images = [];
  int _page = 0, _total = 0;
  bool _hasNext = true, _loadingMore = false;
  int _gridSeq = 0;

  // Selection mode.
  final Set<int> _selected = {};
  bool get _selecting => _selected.isNotEmpty;

  // Other tabs.
  List<J>? _flagged, _qa, _qaStats;
  String? _qaStatus;
  String _qaSuppressed = 'false';

  Timer? _poll;

  // "Add data" jobs of this batch that still run, or that failed in the last day.
  List<J> _addJobs = const [];
  final Set<int> _hiddenJobs = {};
  Timer? _jobsPoll;
  bool _jobsRunning = false;

  @override
  void initState() {
    super.initState();
    _loadAll();
    ValidationRunner.of(widget.batchId)?.addListener(_onValidation);
  }

  @override
  void dispose() {
    _poll?.cancel();
    _jobsPoll?.cancel();
    ValidationRunner.of(widget.batchId)?.removeListener(_onValidation);
    super.dispose();
  }

  void _onValidation() {
    if (!mounted) return;
    setState(() {});
    if (ValidationRunner.of(widget.batchId)?.finished ?? false) _loadAll();
  }

  Future<void> _loadAll() async {
    final app = AppScope.read(context);
    try {
      final r = await Future.wait([
        app.fetch('/batches/${widget.batchId}/'),
        app.fetch('/batches/${widget.batchId}/stats/'),
      ]);
      if (!mounted) return;
      setState(() {
        _batch = J.of(r[0].$1);
        _stats = J.of(r[1].$1);
        _error = null;
      });
      _schedulePoll();
      if (app.isAdmin) _loadAddJobs();
      if (app.isAdmin && _annotators.isEmpty) {
        app.fetch('/users/', {'role': 'data_annotator'}).then((v) {
          if (mounted) setState(() => _annotators = listOf(v.$1));
        }).catchError((_) {});
      }
    } catch (e) {
      if (mounted) setState(() => _error = _batch == null ? e : null);
    }
    _reloadGrid();
    if (_tab == 'flagged') _loadFlagged();
    if (_tab == 'qa') _loadQa();
    if (_tab == 'stats') _loadQaStats();
  }

  /// While the server is still preparing the batch, check every 2 s like the webapp.
  void _schedulePoll() {
    _poll?.cancel();
    if (!batchBusy(_batch?.s('status') ?? '')) return;
    _poll = Timer(const Duration(seconds: 2), () async {
      try {
        final s = J.of(await AppScope.read(context).req((a) => a.get('/batches/${widget.batchId}/download_status/')));
        if (!mounted) return;
        if (batchBusy(s.s('status'))) {
          setState(() => _batch = J({..._batch!.m, 'status': s.s('status'), 'progress_message': s['progress_message'], '_progress': s['progress']}));
          _schedulePoll();
        } else {
          _loadAll();
        }
      } catch (_) {
        _schedulePoll();
      }
    });
  }

  /// While an add job runs, look again every 5 s like the webapp. When the last one ends,
  /// load the batch again so the new images show up.
  Future<void> _loadAddJobs() async {
    _jobsPoll?.cancel();
    try {
      final d = await AppScope.read(context).req((a) => a.get('/batches/${widget.batchId}/add_data_jobs/'));
      if (!mounted) return;
      final jobs = listOf(d);
      final running = jobs.any((j) => j.s('status') != 'failed');
      final ended = _jobsRunning && !running;
      setState(() {
        _addJobs = jobs;
        _jobsRunning = running;
      });
      if (ended) {
        AppScope.read(context).showToast('The new data is in the batch');
        _loadAll();
      } else if (running) {
        _jobsPoll = Timer(const Duration(seconds: 5), () {
          if (mounted) _loadAddJobs();
        });
      }
    } catch (_) {
      // An older server has no add data. Nothing to show.
    }
  }

  void _reloadGrid() {
    _gridSeq++;
    _images.clear();
    _page = 0;
    _hasNext = true;
    _selected.clear();
    _loadMore();
  }

  Future<void> _loadMore() async {
    if (_loadingMore || !_hasNext) return;
    _loadingMore = true;
    final seq = _gridSeq;
    try {
      final (d, _) = await AppScope.read(context).fetch('/batches/${widget.batchId}/images/', {
        'page': _page + 1,
        'page_size': 100,
        ..._f.all,
      });
      if (!mounted || seq != _gridSeq) return;
      final j = J.of(d);
      setState(() {
        _images.addAll(j.l('results'));
        _page++;
        _total = j.i('total_count');
        _hasNext = j.b('has_next');
      });
    } catch (e) {
      if (mounted && seq == _gridSeq) AppScope.read(context).showToast(errText(e), error: true);
    } finally {
      if (seq == _gridSeq) _loadingMore = false;
    }
  }

  Future<void> _loadFlagged() async {
    try {
      final (d, _) = await AppScope.read(context).fetch('/batches/${widget.batchId}/flagged_images/');
      if (mounted) setState(() => _flagged = J.of(d).l('images'));
    } catch (e) {
      if (mounted) setState(() => _flagged = const []);
    }
  }

  Future<void> _loadQa() async {
    setState(() => _qa = null);
    try {
      final (d, _) = await AppScope.read(context).fetch('/batches/${widget.batchId}/quality_issues/', {
        'status': _qaStatus,
        'suppressed': _qaSuppressed == 'all' ? null : _qaSuppressed,
      });
      if (mounted) setState(() => _qa = J.of(d).l('annotations'));
    } catch (e) {
      if (mounted) setState(() => _qa = const []);
    }
  }

  Future<void> _loadQaStats() async {
    if ((_stats?.o('quality_stats').i('total_issues') ?? 0) == 0) return;
    try {
      final (d, _) = await AppScope.read(context).fetch('/batches/${widget.batchId}/annotator_qa_stats/');
      if (mounted) setState(() => _qaStats = J.of(d).l('annotator_stats'));
    } catch (_) {}
  }

  List<ClassLabel> get _classes =>
      _batch?.l('class_labels').map((c) => ClassLabel.fromJson(c.m)).toList() ?? const [];

  /// Open annotate at grid position [pos] with the grid's filters. [imageId] is the image
  /// at that position. The annotate list has no skipped images, so its positions can
  /// differ from the grid, and the id is what finds the image.
  Future<void> _openAt(int pos, {String? status, Map<String, String>? extra, int? imageId, bool skipped = false}) async {
    final b = _batch;
    if (b == null) return;
    final app = AppScope.read(context);
    app.openFromDetail(
      batch: BatchSummary.fromJson(b.m),
      classes: _classes,
      // A skipped image opens in the list of skipped images. It is in no other list.
      status: skipped ? 'skipped' : status ?? _f.status,
      extra: skipped ? const {} : extra ?? _f.extra,
      position: pos,
      imageId: imageId,
    );
    // root: annotate covers the bottom bar.
    await push(const AnnotateScreen(), theme: Themes.of(context).dark, root: true);
    if (mounted) _loadAll();
  }

  /// Open one image by id, with no filters (from the QA and Flagged tabs).
  Future<void> _openImage(int imageId) async {
    try {
      final d = J.of(await AppScope.read(context).req((a) => a.get('/batches/${widget.batchId}/all_image_ids/')));
      final ids = d['image_ids'] is List ? (d['image_ids'] as List).map((e) => (e as num).toInt()).toList() : <int>[];
      final pos = ids.indexOf(imageId);
      if (pos < 0) throw const HttpError(404, 'This image is no longer in the batch.');
      await _openAt(pos, status: null, extra: const {}, imageId: imageId);
    } catch (e) {
      if (mounted) AppScope.read(context).showToast(errText(e), error: true);
    }
  }

  void _startAnnotating() {
    var i = _images.indexWhere((im) => !isDone(im.s('status')));
    if (i < 0) i = 0;
    _openAt(i, imageId: i < _images.length ? _images[i].i('id') : null);
  }

  Future<void> _selectAll() async {
    try {
      final d = J.of(await AppScope.read(context).req((a) => a.get('/batches/${widget.batchId}/all_image_ids/', _f.all)));
      final ids = (d['image_ids'] as List? ?? const []).map((e) => (e as num).toInt());
      setState(() => _selected.addAll(ids));
    } catch (_) {
      setState(() => _selected.addAll(_images.map((i) => i.i('id'))));
    }
  }

  Future<void> _deleteSelected() async {
    final n = _selected.length;
    if (!await confirm(context, 'Delete $n ${n == 1 ? 'image' : 'images'}?', 'They move to Trash. An admin can restore them.', 'Delete',
        danger: true)) {
      return;
    }
    if (!mounted) return;
    final app = AppScope.read(context);
    if (await act(context, () => app.req((a) => a.post('/images/bulk_delete/', {'image_ids': _selected.toList()})),
        done: '$n ${n == 1 ? 'image' : 'images'} moved to Trash')) {
      _loadAll();
    }
  }

  Future<void> _assignSelected() async {
    final ids = _selected.toList();
    final ok = await showAssignSheet(context, batchId: widget.batchId, imageIds: ids, annotators: _annotators);
    if (ok == true) _loadAll();
  }

  Future<void> _moveSelected() async {
    final b = _batch;
    if (b == null) return;
    final r = await showMoveImagesSheet(context,
        batchId: widget.batchId, batchName: b.s('name'), projectName: b.ns('project_name'), imageIds: _selected.toList());
    if (r == null || !mounted) return;
    final target = r.o('target');
    AppScope.read(context).showToast(
      moveNote(r),
      actionLabel: 'Open',
      onAction: () => push(BatchDetailScreen(batchId: target.i('id'), name: target.s('name'))),
    );
    // Skipped images stay here, so load the page again instead of guessing.
    _loadAll();
  }

  Future<void> _filters() async {
    final changed = await showFilterSheet(context, f: _f, classes: _classes, annotators: _annotators, admin: AppScope.read(context).isAdmin);
    if (changed == true) setState(_reloadGrid);
  }

  Future<void> _adminAction(String a) async {
    final b = _batch;
    if (b == null) return;
    final app = AppScope.read(context);
    switch (a) {
      case 'smart':
        if (await push<bool>(SmartAssignScreen(batchId: widget.batchId, annotators: _annotators)) == true) _loadAll();
      case 'reassign':
        if (await push<bool>(ReassignScreen(batchId: widget.batchId, annotators: _annotators)) == true) _loadAll();
      case 'labels':
        if (await push<bool>(LabelsScreen(batchId: widget.batchId, labels: b.l('class_labels'))) == true) _loadAll();
      case 'validate':
        await push(ValidateScreen(batchId: widget.batchId, labels: b.l('class_labels')));
        if (mounted) setState(() {});
        ValidationRunner.of(widget.batchId)?.removeListener(_onValidation);
        ValidationRunner.of(widget.batchId)?.addListener(_onValidation);
      case 'export':
        await push(ExportScreen(batchId: widget.batchId, batchName: b.s('name'), filters: _f.all, selected: _selected.toList()));
      case 'add':
        await push(CreateBatchScreen(
          projectId: b.ni('project'),
          addToId: widget.batchId,
          addToName: b.s('name'),
          taskType: b.ns('task_type'),
        ));
        if (mounted) _loadAddJobs();
      case 'ai':
        await push(BatchAIScreen(
          batchId: widget.batchId,
          batchName: b.s('name'),
          classNames: [for (final c in _classes) c.name],
        ));
      case 'crops':
        await push(CropDatasetScreen(
          projectId: b.ni('project'),
          projectName: b.ns('project_name') ?? b.s('name'),
          batchIds: [widget.batchId],
        ));
      case 'complete':
        if (await confirm(context, 'Mark as completed?', 'The batch is shown as finished to the whole team.', 'Mark completed') && mounted) {
          if (await act(context, () => app.req((a) => a.post('/batches/${widget.batchId}/mark_completed/')), done: 'Batch marked as completed')) {
            _loadAll();
          }
        }
      case 'move':
        if (await moveBatchToProject(context, batchId: widget.batchId, batchName: b.s('name'), current: b.ni('project')) && mounted) {
          _loadAll();
        }
      case 'delete':
        if (await confirm(context, 'Delete this batch?', 'All its images move to Trash. An admin can restore them from there.', 'Delete',
                danger: true) &&
            mounted) {
          if (await act(context, () => app.req((a) => a.delete('/batches/${widget.batchId}/')), done: 'Batch moved to Trash') &&
              mounted) {
            Navigator.of(context).pop();
          }
        }
    }
  }

  @override
  Widget build(BuildContext context) {
    final app = AppScope.of(context);
    final cs = Theme.of(context).colorScheme;
    final tt = Theme.of(context).textTheme;
    final b = _batch, st = _stats;
    final admin = app.isAdmin;
    final canDelete = app.role == 'ml_engineer' || app.role == 'super_admin';
    final q = st?.o('quality_stats') ?? J({});
    final dist = st?.o('status_distribution') ?? J({});
    final issues = q.i('total_issues');
    final runner = ValidationRunner.of(widget.batchId);
    final classification = b?.ns('task_type') == 'classification';
    final canAdd = b != null && !batchBusy(b.s('status')) && b.s('status') != 'failed';

    final tabs = <(String, String, IconData)>[
      ('images', 'Images', Icons.grid_view_rounded),
      ('stats', 'Stats', Icons.bar_chart_rounded),
      if (issues > 0) ('qa', 'QA issues', Icons.report_rounded),
      ('flagged', 'Flagged', Icons.flag_rounded),
    ];

    return DrishtiPage(
      title: b?.s('name') ?? widget.name,
      section: Section.batches,
      subtitle: b == null
          ? null
          : [
              if (b.ns('downloaded_by_name') != null) 'by ${b.s('downloaded_by_name')}',
              if (b.ns('downloaded_at') != null) shortDate(b.s('downloaded_at')),
            ].join(', '),
      maxWidth: 1000,
      onRefresh: _loadAll,
      actions: [
        if (admin && b != null)
          PopupMenuButton<String>(
            tooltip: 'Batch actions',
            icon: const Icon(Icons.more_vert_rounded),
            onSelected: _adminAction,
            itemBuilder: (_) => [
              const PopupMenuItem(value: 'smart', child: ListTile(leading: Icon(Icons.auto_awesome_rounded), title: Text('Assign images'))),
              const PopupMenuItem(value: 'reassign', child: ListTile(leading: Icon(Icons.swap_horiz_rounded), title: Text('Move images between people'))),
              const PopupMenuItem(value: 'labels', child: ListTile(leading: Icon(Icons.label_rounded), title: Text('Edit classes'))),
              const PopupMenuItem(value: 'validate', child: ListTile(leading: Icon(Icons.fact_check_rounded), title: Text('Check quality'))),
              const PopupMenuItem(value: 'export', child: ListTile(leading: Icon(Icons.archive_rounded), title: Text('Export'))),
              if (canAdd)
                const PopupMenuItem(value: 'add', child: ListTile(leading: Icon(Icons.add_photo_alternate_rounded), title: Text('Add data'))),
              if (!classification) ...[
                const PopupMenuItem(value: 'ai', child: ListTile(leading: Icon(Icons.smart_toy_rounded), title: Text('AI admin'))),
                const PopupMenuItem(value: 'crops', child: ListTile(leading: Icon(Icons.content_cut_rounded), title: Text('Make classification data'))),
              ],
              if (b.has('project'))
                const PopupMenuItem(value: 'move', child: ListTile(leading: Icon(Icons.drive_file_move_rounded), title: Text('Move to project'))),
              if (b.s('status') != 'completed')
                const PopupMenuItem(value: 'complete', child: ListTile(leading: Icon(Icons.task_alt_rounded), title: Text('Mark completed'))),
              if (canDelete)
                PopupMenuItem(
                  value: 'delete',
                  child: ListTile(leading: Icon(Icons.delete_rounded, color: cs.error), title: Text('Delete batch', style: TextStyle(color: cs.error))),
                ),
            ],
          ),
      ],
      fab: _selecting || b == null || _tab != 'images'
          ? null
          : FloatingActionButton.extended(onPressed: _startAnnotating, icon: const Icon(Icons.draw_rounded), label: const Text('Start annotating')),
      bottomBar: _selecting ? _SelectionBar(
        count: _selected.length,
        total: _total,
        admin: admin,
        onAll: _selectAll,
        onClear: () => setState(_selected.clear),
        onAssign: _assignSelected,
        onMove: _moveSelected,
        onDelete: _deleteSelected,
      ) : null,
      slivers: [
        if (b == null && _error != null)
          messageSliver(Message.error(_error!, onRetry: _loadAll))
        else if (b == null)
          loadingSliver()
        else ...[
          // ----- admin quick actions -----
          if (admin)
            SliverToBoxAdapter(
              child: SizedBox(
                height: 52,
                child: ListView(
                  scrollDirection: Axis.horizontal,
                  padding: const EdgeInsets.fromLTRB(16, 0, 16, 12),
                  children: [
                    for (final (k, l, i) in [
                      ('smart', 'Assign', Icons.auto_awesome_rounded),
                      ('reassign', 'Reassign', Icons.swap_horiz_rounded),
                      if (canAdd) ('add', 'Add data', Icons.add_photo_alternate_rounded),
                      ('labels', 'Classes', Icons.label_rounded),
                      ('validate', 'Check quality', Icons.fact_check_rounded),
                      if (!classification) ('ai', 'AI admin', Icons.smart_toy_rounded),
                      ('export', 'Export', Icons.archive_rounded),
                    ])
                      Padding(
                        padding: const EdgeInsets.only(right: 8),
                        child: FilledButton.tonalIcon(
                          style: FilledButton.styleFrom(minimumSize: const Size(0, 40), padding: const EdgeInsets.symmetric(horizontal: 16)),
                          onPressed: () => _adminAction(k),
                          icon: Icon(i, size: 18),
                          label: Text(l),
                        ),
                      ),
                  ],
                ),
              ),
            ),
          if (batchBusy(b.s('status'))) SliverToBoxAdapter(child: _ProcessingBanner(b: b)),
          for (final j in _addJobs.where((j) => !_hiddenJobs.contains(j.i('id'))))
            SliverToBoxAdapter(
              child: _AddJobBanner(
                job: j,
                onOpen: () async {
                  await push(BatchProgressScreen(batchId: j.i('id'), name: b.s('name'), addTo: widget.batchId));
                  if (mounted) _loadAddJobs();
                },
                onHide: () => setState(() => _hiddenJobs.add(j.i('id'))),
              ),
            ),
          if (runner != null && !runner.finished) SliverToBoxAdapter(child: ValidationCard(runner: runner)),
          if (issues > 0)
            SliverToBoxAdapter(
              child: Padding(
                padding: const EdgeInsets.fromLTRB(16, 0, 16, 12),
                child: Material(
                  color: cs.inProgress.withValues(alpha: 0.16),
                  borderRadius: BorderRadius.circular(Corners.xl),
                  child: InkWell(
                    borderRadius: BorderRadius.circular(Corners.xl),
                    onTap: () {
                      setState(() => _tab = 'qa');
                      _loadQa();
                    },
                    child: Padding(
                      padding: const EdgeInsets.all(16),
                      child: Row(children: [
                        Icon(Icons.warning_amber_rounded, color: cs.inProgress),
                        const SizedBox(width: 12),
                        Expanded(
                          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                            Text('${groupDigits(issues)} quality issues, ${q.d('issue_rate').toStringAsFixed(1)}% of boxes', style: tt.titleSmall),
                            Text('${q.i('blurry')} blurry, ${q.i('pixelated')} pixelated, ${q.i('small_object')} too small',
                                style: tt.bodySmall!.copyWith(color: cs.onSurfaceVariant)),
                          ]),
                        ),
                        const Icon(Icons.chevron_right_rounded),
                      ]),
                    ),
                  ),
                ),
              ),
            ),
          SliverToBoxAdapter(
            child: StatGrid(tiles: [
              StatTile(label: admin ? 'Total' : 'Assigned to you', value: st?.o('user_counts').i('total_images') ?? b.i('total_images'), icon: Icons.photo_library_rounded, tone: cs.secondary),
              StatTile(label: 'Not started', value: dist.i('inferred'), icon: Icons.radio_button_unchecked_rounded, tone: cs.outline),
              StatTile(label: 'In progress', value: dist.i('being_annotated'), icon: Icons.edit_rounded, tone: cs.inProgress),
              StatTile(label: 'Annotated', value: dist.i('annotated'), icon: Icons.check_circle_rounded, tone: cs.primary),
              StatTile(label: 'Verified', value: dist.i('verified'), icon: Icons.verified_rounded, tone: cs.verified),
              if (dist.i('skipped') > 0)
                StatTile(label: 'Skipped', value: dist.i('skipped'), icon: Icons.skip_next_rounded, tone: cs.tertiary),
            ]),
          ),
          // ----- tabs -----
          SliverToBoxAdapter(
            child: Padding(
              padding: const EdgeInsets.fromLTRB(16, 20, 16, 12),
              child: SingleChildScrollView(
                scrollDirection: Axis.horizontal,
                child: SegmentedButton<String>(
                  showSelectedIcon: false,
                  // Labels only: four tabs with icons do not fit a phone's width.
                  segments: [for (final (k, l, _) in tabs) ButtonSegment(value: k, label: Text(l))],
                  selected: {tabs.any((t) => t.$1 == _tab) ? _tab : 'images'},
                  onSelectionChanged: (s) {
                    setState(() => _tab = s.first);
                    if (_tab == 'flagged') _loadFlagged();
                    if (_tab == 'qa') _loadQa();
                    if (_tab == 'stats') _loadQaStats();
                  },
                ),
              ),
            ),
          ),
          ...switch (_tab) {
            'stats' => _statsTab(context, st),
            'qa' => _qaTab(context),
            'flagged' => _flaggedTab(context),
            _ => _imagesTab(context),
          },
        ],
      ],
    );
  }

  // ---------------------------------------------------------------------------
  // Images tab
  // ---------------------------------------------------------------------------

  List<Widget> _imagesTab(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    final tt = Theme.of(context).textTheme;
    return [
      SliverToBoxAdapter(
        child: Padding(
          padding: const EdgeInsets.fromLTRB(16, 0, 16, 10),
          child: Row(children: [
            FilterChip(
              avatar: const Icon(Icons.tune_rounded, size: 18),
              label: Text(_f.active == 0 ? 'Filters' : 'Filters (${_f.active})'),
              selected: _f.active > 0,
              showCheckmark: false,
              onSelected: (_) => _filters(),
            ),
            if (_f.active > 0) ...[
              const SizedBox(width: 6),
              TextButton(onPressed: () => setState(() {
                    _f.clear();
                    _reloadGrid();
                  }), child: const Text('Clear')),
            ],
            const Spacer(),
            Text('${groupDigits(_total)} images', style: tabular(tt.labelLarge!.copyWith(color: cs.onSurfaceVariant))),
          ]),
        ),
      ),
      if (_images.isEmpty && _loadingMore)
        const SliverToBoxAdapter(child: Padding(padding: EdgeInsets.all(40), child: Center(child: ExpressiveLoader(size: 56, contained: true))))
      else if (_images.isEmpty)
        SliverToBoxAdapter(
          child: Message(
            icon: _f.active > 0 ? Icons.filter_alt_off_rounded : Icons.image_not_supported_rounded,
            title: _f.active > 0 ? 'No images match these filters' : 'No images yet',
            onRetry: _f.active > 0 ? () => setState(() {
                  _f.clear();
                  _reloadGrid();
                }) : null,
            retryLabel: 'Clear filters',
          ),
        )
      else
        SliverPadding(
          padding: const EdgeInsets.symmetric(horizontal: 16),
          sliver: SliverGrid.builder(
            gridDelegate: const SliverGridDelegateWithMaxCrossAxisExtent(maxCrossAxisExtent: 170, mainAxisSpacing: 6, crossAxisSpacing: 6),
            itemCount: _images.length,
            itemBuilder: (_, i) {
              // Infinite scroll: ask for the next page a little before the end.
              if (i >= _images.length - 12) _loadMore();
              final im = _images[i];
              return _Tile(
                im: im,
                className: _batch?.ns('task_type') == 'classification'
                    ? (_classes.where((c) => c.classId == im.ni('class_id')).firstOrNull?.name ?? 'No class')
                    : null,
                selected: _selected.contains(im.i('id')),
                selecting: _selecting,
                onTap: () {
                  if (_selecting) {
                    setState(() => _selected.contains(im.i('id')) ? _selected.remove(im.i('id')) : _selected.add(im.i('id')));
                  } else {
                    _openAt(i, imageId: im.i('id'), skipped: im.s('status') == 'skipped');
                  }
                },
                onLongPress: () => setState(() => _selected.add(im.i('id'))),
              );
            },
          ),
        ),
      if (_hasNext && _images.isNotEmpty)
        const SliverToBoxAdapter(child: Padding(padding: EdgeInsets.all(20), child: Center(child: ExpressiveLoader(size: 36)))),
    ];
  }

  // ---------------------------------------------------------------------------
  // Stats tab
  // ---------------------------------------------------------------------------

  List<Widget> _statsTab(BuildContext context, J? st) {
    final cs = Theme.of(context).colorScheme;
    final tt = Theme.of(context).textTheme;
    final classes = (st?.l('class_distribution') ?? const <J>[]).toList()
      ..sort((a, b) => b.i('instance_count').compareTo(a.i('instance_count')));
    final people = st?.l('annotator_progress') ?? const <J>[];
    final qa = _qaStats ?? const <J>[];
    return [
      SliverToBoxAdapter(
        child: ChartCard(
          title: 'Boxes per class',
          sub: '${groupDigits(classes.fold(0, (s, c) => s + c.i('instance_count')))} boxes in total',
          child: classes.isEmpty
              ? Text('No boxes yet.', style: tt.bodyMedium)
              : HBars(items: [
                  for (final c in classes)
                    BarItem(c.s('class_name'), c.d('instance_count'), parseColor(c.s('color'), c.i('class_id')),
                        valueText: groupDigits(c.i('instance_count'))),
                ]),
        ),
      ),
      if (people.isNotEmpty) ...[
        const SliverToBoxAdapter(child: SectionTitle('Annotator progress')),
        SliverPadding(
          padding: const EdgeInsets.symmetric(horizontal: 16),
          sliver: SliverList.builder(
            itemCount: people.length,
            itemBuilder: (_, i) {
              final p = people[i];
              final sp = p.o('speed');
              final total = p.i('total');
              final name = p.s('assigned_to__first_name').isNotEmpty ? p.s('assigned_to__first_name') : p.s('assigned_to__username');
              return Padding(
                padding: const EdgeInsets.only(bottom: 2),
                child: Material(
                  color: cs.surfaceContainerLow,
                  borderRadius: groupRadius(i, people.length),
                  child: Padding(
                    padding: const EdgeInsets.all(16),
                    child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                      Row(children: [
                        CircleAvatar(radius: 16, backgroundColor: cs.secondaryContainer, child: Text(name.isEmpty ? '?' : name[0].toUpperCase())),
                        const SizedBox(width: 12),
                        Expanded(child: Text(name, style: tt.titleSmall)),
                        Text('${p.i('completed')} / $total', style: tabular(tt.labelLarge!)),
                      ]),
                      const SizedBox(height: 10),
                      ProgressBar(value: total == 0 ? 0 : p.i('completed') / total),
                      const SizedBox(height: 8),
                      Text(
                        '${p.i('annotated')} annotated, ${p.i('verified')} verified, ${p.i('pending')} pending. '
                        '${duration(sp.d('avg_seconds_per_frame'))} per image, ${duration(sp.d('avg_seconds_per_box'))} per box.',
                        style: tt.bodySmall!.copyWith(color: cs.onSurfaceVariant),
                      ),
                    ]),
                  ),
                ),
              );
            },
          ),
        ),
      ],
      if (qa.isNotEmpty) ...[
        const SliverToBoxAdapter(child: SectionTitle('Quality by annotator')),
        SliverToBoxAdapter(
          child: ChartCard(
            title: 'Error rate',
            sub: 'Share of checked boxes with a quality issue',
            child: HBars(items: [
              for (final a in qa)
                BarItem(a.s('annotator_name'), a.d('error_rate'),
                    a.d('error_rate') < 5 ? cs.verified : (a.d('error_rate') < 15 ? cs.inProgress : cs.error),
                    valueText: '${a.d('error_rate').toStringAsFixed(1)}%'),
            ]),
          ),
        ),
      ],
    ];
  }

  // ---------------------------------------------------------------------------
  // QA issues tab
  // ---------------------------------------------------------------------------

  List<Widget> _qaTab(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    final tt = Theme.of(context).textTheme;
    final admin = AppScope.of(context).isAdmin;
    final qa = _qa;
    return [
      SliverToBoxAdapter(
        child: SingleChildScrollView(
          scrollDirection: Axis.horizontal,
          padding: const EdgeInsets.fromLTRB(16, 0, 16, 10),
          child: Row(children: [
            for (final (v, l) in [(null, 'All issues'), ('blurry', 'Blurry'), ('pixelated', 'Pixelated'), ('small_object', 'Too small')])
              Padding(
                padding: const EdgeInsets.only(right: 6),
                child: ChoiceChip(label: Text(l), selected: _qaStatus == v, onSelected: (_) {
                  _qaStatus = v;
                  _loadQa();
                }),
              ),
            const SizedBox(width: 10),
            for (final (v, l) in [('false', 'Open'), ('true', 'Ignored'), ('all', 'Both')])
              Padding(
                padding: const EdgeInsets.only(right: 6),
                child: ChoiceChip(label: Text(l), selected: _qaSuppressed == v, onSelected: (_) {
                  _qaSuppressed = v;
                  _loadQa();
                }),
              ),
          ]),
        ),
      ),
      if (qa == null)
        const SliverToBoxAdapter(child: Padding(padding: EdgeInsets.all(40), child: Center(child: ExpressiveLoader(size: 56, contained: true))))
      else if (qa.isEmpty)
        const SliverToBoxAdapter(child: Message(icon: Icons.verified_rounded, title: 'No issues here'))
      else
        SliverPadding(
          padding: const EdgeInsets.symmetric(horizontal: 16),
          sliver: SliverList.builder(
            itemCount: qa.length,
            itemBuilder: (_, i) {
              final a = qa[i];
              final suppressed = a.b('quality_issue_suppressed');
              final color = parseColor(a.s('class_color'), a.i('class_id'));
              return Padding(
                padding: const EdgeInsets.only(bottom: 2),
                child: Material(
                  color: cs.surfaceContainerLow,
                  borderRadius: groupRadius(i, qa.length),
                  clipBehavior: Clip.antiAlias,
                  child: InkWell(
                    onTap: () => _openImage(a.i('image')),
                    child: Padding(
                      padding: const EdgeInsets.fromLTRB(12, 12, 4, 12),
                      child: Row(children: [
                        ClipRRect(
                          borderRadius: BorderRadius.circular(Corners.m),
                          child: SizedBox.square(dimension: 56, child: NetImage(imageId: a.i('image'), decodeWidth: 120)),
                        ),
                        const SizedBox(width: 12),
                        Expanded(
                          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                            Row(children: [
                              StatusChip(_issueText(a.s('quality_status')), color: cs.inProgress),
                              const SizedBox(width: 6),
                              StatusChip(a.s('class_name'), color: color),
                            ]),
                            const SizedBox(height: 4),
                            Text(a.s('image_filename'), style: tt.bodyMedium, maxLines: 1, overflow: TextOverflow.ellipsis),
                            Text(
                              suppressed
                                  ? 'Ignored by ${a.s('quality_suppressed_by_name')}${a.ns('quality_suppression_note') != null ? ': ${a.s('quality_suppression_note')}' : ''}'
                                  : 'Score ${a.d('quality_score').toStringAsFixed(1)}, box ${(a.d('width') * a.d('height') * 100).toStringAsFixed(2)}% of image',
                              style: tt.bodySmall!.copyWith(color: cs.onSurfaceVariant),
                              maxLines: 2,
                              overflow: TextOverflow.ellipsis,
                            ),
                          ]),
                        ),
                        if (admin)
                          IconButton(
                            tooltip: suppressed ? 'Show this issue again' : 'Ignore this issue',
                            icon: Icon(suppressed ? Icons.visibility_rounded : Icons.visibility_off_rounded),
                            onPressed: () => _suppress(a, !suppressed),
                          ),
                      ]),
                    ),
                  ),
                ),
              );
            },
          ),
        ),
    ];
  }

  Future<void> _suppress(J a, bool suppress) async {
    String note = '';
    if (suppress) {
      final n = await promptText(context,
          title: 'Ignore this issue?', label: 'Note (optional)', body: 'The box stays as it is and is not counted as an issue.', action: 'Ignore', allowEmpty: true);
      if (n == null) return;
      note = n;
    }
    if (!mounted) return;
    final app = AppScope.read(context);
    if (await act(context, () => app.req((x) => x.post('/annotations/${a.i('id')}/suppress_issue/', {'suppress': suppress, 'note': note})),
        done: suppress ? 'Issue ignored' : 'Issue shown again')) {
      _loadQa();
      _loadAll();
    }
  }

  // ---------------------------------------------------------------------------
  // Flagged tab
  // ---------------------------------------------------------------------------

  List<Widget> _flaggedTab(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    final tt = Theme.of(context).textTheme;
    final f = _flagged;
    if (f == null) {
      return [const SliverToBoxAdapter(child: Padding(padding: EdgeInsets.all(40), child: Center(child: ExpressiveLoader(size: 56, contained: true))))];
    }
    if (f.isEmpty) return [const SliverToBoxAdapter(child: Message(icon: Icons.outlined_flag_rounded, title: 'Nothing is flagged'))];
    return [
      SliverPadding(
        padding: const EdgeInsets.symmetric(horizontal: 16),
        sliver: SliverList.builder(
          itemCount: f.length,
          itemBuilder: (_, i) {
            final im = f[i];
            final rectified = im.s('verification_status') == 'rectified';
            return Padding(
              padding: const EdgeInsets.only(bottom: 2),
              child: Material(
                color: cs.surfaceContainerLow,
                borderRadius: groupRadius(i, f.length),
                clipBehavior: Clip.antiAlias,
                child: InkWell(
                  onTap: () => _openImage(im.i('id')),
                  child: Padding(
                    padding: const EdgeInsets.all(12),
                    child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                      ClipRRect(
                        borderRadius: BorderRadius.circular(Corners.m),
                        child: SizedBox(width: 88, height: 66, child: NetImage(imageId: im.i('id'), presigned: im.ns('image_url'), decodeWidth: 180)),
                      ),
                      const SizedBox(width: 12),
                      Expanded(
                        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                          Row(children: [
                            StatusChip(rectified ? 'Fixed' : 'Flagged', color: rectified ? cs.verified : cs.error,
                                icon: rectified ? Icons.build_circle_rounded : Icons.flag_rounded),
                            const Spacer(),
                            if (im.ns('assigned_to_name') != null) Text(im.s('assigned_to_name'), style: tt.labelMedium),
                          ]),
                          const SizedBox(height: 4),
                          Text(im.s('filename'), style: tt.bodyMedium, maxLines: 1, overflow: TextOverflow.ellipsis),
                          if (im.ns('flag_reason') != null)
                            Text('"${im.s('flag_reason')}"${im.ns('flagged_by_name') != null ? ', ${im.s('flagged_by_name')}' : ''}',
                                style: tt.bodySmall!.copyWith(color: cs.onSurfaceVariant), maxLines: 2, overflow: TextOverflow.ellipsis),
                        ]),
                      ),
                    ]),
                  ),
                ),
              ),
            );
          },
        ),
      ),
    ];
  }
}

String _issueText(String s) => switch (s) {
      'blurry' => 'Blurry',
      'pixelated' => 'Pixelated',
      'small_object' => 'Too small',
      _ => s,
    };

/// One image in the grid: picture, status, box count, QA count and assignee.
class _Tile extends StatelessWidget {
  final J im;
  final bool selected, selecting;
  final VoidCallback onTap, onLongPress;

  /// Classification batches: the class name to show in place of the box count.
  final String? className;
  const _Tile(
      {required this.im, required this.selected, required this.selecting, required this.onTap, required this.onLongPress, this.className});

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    final tt = Theme.of(context).textTheme;
    final flagged = im.s('verification_status') == 'flagged';
    final color = flagged ? cs.error : cs.status(im.s('status'));
    final assignee = im.ns('assigned_to_name');
    return AnimatedScale(
      scale: selected ? 0.9 : 1,
      duration: motion(context, Motion.fastMs),
      curve: Motion.spatialFast,
      child: Material(
        color: cs.surfaceContainerHighest,
        // Selected tiles round off further: the Expressive shape change for "picked".
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(selected ? Corners.xl : Corners.m),
          side: selected ? BorderSide(color: cs.primary, width: 3) : BorderSide.none,
        ),
        clipBehavior: Clip.antiAlias,
        child: InkWell(
          onTap: onTap,
          onLongPress: onLongPress,
          child: Stack(fit: StackFit.expand, children: [
            NetImage(imageId: im.i('id'), presigned: im.ns('image_url'), decodeWidth: 200),
            // Bottom scrim so the badges read on any photo.
            const DecoratedBox(
              decoration: BoxDecoration(
                gradient: LinearGradient(begin: Alignment.center, end: Alignment.bottomCenter, colors: [Colors.transparent, Colors.black54]),
              ),
            ),
            Positioned(
              top: 6,
              left: 6,
              child: Container(width: 12, height: 12, decoration: BoxDecoration(color: color, shape: BoxShape.circle, border: Border.all(color: Colors.white, width: 2))),
            ),
            if (selecting)
              Positioned(
                top: 4,
                right: 4,
                child: Icon(selected ? Icons.check_circle_rounded : Icons.radio_button_unchecked_rounded, color: selected ? cs.primary : Colors.white),
              ),
            Positioned(
              left: 6,
              right: 6,
              bottom: 5,
              child: Row(children: [
                if (className != null)
                  Flexible(
                    child: Text(className!,
                        style: tt.labelSmall!.copyWith(color: Colors.white), maxLines: 1, overflow: TextOverflow.ellipsis),
                  )
                else ...[
                  Icon(Icons.crop_free_rounded, size: 13, color: Colors.white),
                  const SizedBox(width: 2),
                  Text('${im.i('annotation_count')}', style: tt.labelSmall!.copyWith(color: Colors.white)),
                ],
                if (im.i('quality_issues') > 0) ...[
                  const SizedBox(width: 6),
                  Icon(Icons.warning_amber_rounded, size: 13, color: cs.inProgress),
                  Text('${im.i('quality_issues')}', style: tt.labelSmall!.copyWith(color: cs.inProgress)),
                ],
                const Spacer(),
                if (assignee != null)
                  Flexible(child: Text(assignee, style: tt.labelSmall!.copyWith(color: Colors.white), maxLines: 1, overflow: TextOverflow.ellipsis)),
              ]),
            ),
          ]),
        ),
      ),
    );
  }
}

class _SelectionBar extends StatelessWidget {
  final int count, total;
  final bool admin;
  final VoidCallback onAll, onClear, onAssign, onMove, onDelete;
  const _SelectionBar({
    required this.count,
    required this.total,
    required this.admin,
    required this.onAll,
    required this.onClear,
    required this.onAssign,
    required this.onMove,
    required this.onDelete,
  });

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    return BottomAppBar(
      color: cs.surfaceContainer,
      child: Row(children: [
        IconButton(tooltip: 'Clear selection', onPressed: onClear, icon: const Icon(Icons.close_rounded)),
        Expanded(child: Text('$count selected', style: tabular(Theme.of(context).textTheme.titleMedium!))),
        if (count < total) TextButton(onPressed: onAll, child: Text('All $total')),
        if (admin) IconButton(tooltip: 'Assign to someone', onPressed: onAssign, icon: const Icon(Icons.person_add_rounded)),
        if (admin) IconButton(tooltip: 'Move to another batch', onPressed: onMove, icon: const Icon(Icons.drive_file_move_rounded)),
        IconButton(tooltip: 'Delete', onPressed: onDelete, icon: Icon(Icons.delete_rounded, color: cs.error)),
      ]),
    );
  }
}

/// One "add data" job: running (tap to watch it) or failed (can be hidden).
class _AddJobBanner extends StatelessWidget {
  final J job;
  final VoidCallback onOpen, onHide;
  const _AddJobBanner({required this.job, required this.onOpen, required this.onHide});

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    final tt = Theme.of(context).textTheme;
    final failed = job.s('status') == 'failed';
    final bg = failed ? cs.errorContainer : cs.tertiaryContainer;
    final fg = failed ? cs.onErrorContainer : cs.onTertiaryContainer;
    return Padding(
      padding: const EdgeInsets.fromLTRB(16, 0, 16, 12),
      child: Material(
        color: bg,
        borderRadius: BorderRadius.circular(Corners.xl),
        clipBehavior: Clip.antiAlias,
        child: InkWell(
          onTap: failed ? null : onOpen,
          child: Padding(
            padding: const EdgeInsets.fromLTRB(16, 12, 8, 12),
            child: Row(children: [
              if (failed) Icon(Icons.error_rounded, color: fg) else ExpressiveLoader(size: 30, color: fg),
              const SizedBox(width: 12),
              Expanded(
                child: Text(
                  failed
                      ? 'Adding data failed: ${job.ns('error_message') ?? 'unknown error'}'
                      : 'Adding data: ${job.ns('progress_message') ?? 'working'}',
                  style: tt.bodyMedium!.copyWith(color: fg),
                  maxLines: 3,
                  overflow: TextOverflow.ellipsis,
                ),
              ),
              if (failed)
                IconButton(tooltip: 'Hide this message', onPressed: onHide, icon: Icon(Icons.close_rounded, color: fg))
              else
                Icon(Icons.chevron_right_rounded, color: fg),
            ]),
          ),
        ),
      ),
    );
  }
}

class _ProcessingBanner extends StatelessWidget {
  final J b;
  const _ProcessingBanner({required this.b});

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    final tt = Theme.of(context).textTheme;
    final p = b.o('_progress');
    final status = b.s('status');
    final double? v = status == 'splitting_frames' && p.i('total_frames_to_extract') > 0
        ? p.i('total_frames_extracted') / p.i('total_frames_to_extract')
        : status == 'inferencing' && p.i('inference_total') > 0
            ? p.i('inference_done') / p.i('inference_total')
            : null;
    final (label, _, _) = batchStatus(cs, status);
    return Padding(
      padding: const EdgeInsets.fromLTRB(16, 0, 16, 12),
      child: Container(
        padding: const EdgeInsets.all(16),
        decoration: BoxDecoration(color: cs.tertiaryContainer, borderRadius: BorderRadius.circular(Corners.xl)),
        child: Row(children: [
          ExpressiveLoader(size: 36, color: cs.onTertiaryContainer),
          const SizedBox(width: 14),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(label, style: tt.titleSmall!.copyWith(color: cs.onTertiaryContainer)),
              if (b.ns('progress_message') != null)
                Text(b.s('progress_message'), style: tt.bodySmall!.copyWith(color: cs.onTertiaryContainer)),
              if (v != null) ...[
                const SizedBox(height: 8),
                ProgressBar(value: v, wavy: true, color: cs.onTertiaryContainer, track: cs.onTertiaryContainer.withValues(alpha: 0.2)),
              ],
            ]),
          ),
        ]),
      ),
    );
  }
}
