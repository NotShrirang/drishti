// Batches: the batches of one project, with a preview, status and progress. Opened from a
// project card (projects_screen.dart). Port of the webapp Batches page.
// Also holds the live processing view (download, frame split, model run) for a new batch.

import 'dart:async';

import 'package:material_ui/material_ui.dart';

import '../../data/api.dart';
import '../../main.dart';
import '../../nav.dart';
import '../theme.dart';
import '../widgets/brand.dart';
import '../widgets/nav_bar.dart';
import '../widgets/page.dart';
import '../widgets/stream_progress.dart';
import 'batch_detail_screen.dart';
import 'create_batch_screen.dart';
import 'crop_dataset_screen.dart';
import 'projects_screen.dart';

class BatchesScreen extends StatefulWidget {
  /// The project to show. Null shows every batch (a server from before projects).
  final int? projectId;
  final String projectName;
  const BatchesScreen({super.key, this.projectId, this.projectName = 'Batches'});

  @override
  State<BatchesScreen> createState() => _BatchesScreenState();
}

class _BatchesScreenState extends State<BatchesScreen> with Loads {
  @override
  String get path => '/batches/';

  Timer? _poll;

  @override
  Future<void> load() async {
    await super.load();
    // While any batch is still being prepared on the server, refresh every few seconds.
    _poll?.cancel();
    if (listOf(data).any((b) => batchBusy(b.s('status')))) {
      _poll = Timer(const Duration(seconds: 4), () {
        if (mounted) load();
      });
    }
  }

  @override
  void dispose() {
    _poll?.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final app = AppScope.of(context);
    // One saved list serves every project, so this also works offline. Batches from a
    // server before projects carry no project and are all shown.
    final pid = widget.projectId;
    final batches = listOf(data).where((b) => pid == null || !b.has('project') || b.i('project') == pid).toList();
    return DrishtiPage(
      title: widget.projectName,
      section: Section.batches,
      subtitle: data == null ? null : '${batches.length} ${batches.length == 1 ? 'batch' : 'batches'}',
      onRefresh: load,
      maxWidth: 900,
      actions: [
        // Detection projects only, like the webapp: cut the boxes out as classification data.
        if (app.isAdmin && batches.isNotEmpty && !batches.any((b) => b.ns('task_type') == 'classification'))
          IconButton(
            tooltip: 'Make classification data',
            icon: const Icon(Icons.content_cut_rounded),
            onPressed: () => push(CropDatasetScreen(
              projectId: pid,
              projectName: widget.projectName,
              batchIds: [for (final b in batches) b.i('id')],
            )),
          ),
      ],
      fab: app.isAdmin
          ? FloatingActionButton.extended(
              heroTag: null,
              onPressed: () async {
                await push(CreateBatchScreen(
                  projectId: pid,
                  taskType: batches.any((b) => b.ns('task_type') == 'classification') ? 'classification' : null,
                ));
                load();
              },
              icon: const Icon(Icons.add_rounded),
              label: const Text('New batch'),
            )
          : null,
      slivers: [
        if (fromCache) const SliverToBoxAdapter(child: OfflineNote()),
        if (loading)
          loadingSliver()
        else if (error != null)
          messageSliver(Message.error(error!, onRetry: load))
        else if (batches.isEmpty)
          messageSliver(Message(
            icon: Icons.folder_off_rounded,
            title: 'No batches in this project',
            body: app.isAdmin
                ? 'Create one with the New batch button, or move a batch here from another project.'
                : 'Batches show up here once images are assigned to you.',
          ))
        else
          SliverPadding(
            padding: const EdgeInsets.symmetric(horizontal: 16),
            sliver: SliverGrid.builder(
              gridDelegate: const SliverGridDelegateWithMaxCrossAxisExtent(
                maxCrossAxisExtent: 440,
                mainAxisSpacing: 10,
                crossAxisSpacing: 10,
                mainAxisExtent: 272,
              ),
              itemCount: batches.length,
              itemBuilder: (_, i) => BatchCard(b: batches[i], onChanged: load),
            ),
          ),
      ],
    );
  }
}

class BatchCard extends StatelessWidget {
  final J b;
  final VoidCallback onChanged;
  const BatchCard({super.key, required this.b, required this.onChanged});

  @override
  Widget build(BuildContext context) {
    final app = AppScope.of(context);
    final cs = Theme.of(context).colorScheme;
    final tt = Theme.of(context).textTheme;
    final status = b.s('status');
    final (label, color, icon) = batchStatus(cs, status);
    final busy = batchBusy(status);
    final total = b.i('total_images'), done = b.i('annotated_images');
    final canRename = app.isAdmin;
    final canDelete = app.role == 'ml_engineer' || app.role == 'super_admin';

    return Card(
      child: InkWell(
        onTap: () async {
          await push(BatchDetailScreen(batchId: b.i('id'), name: b.s('name')));
          onChanged();
        },
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          SizedBox(height: 108, child: _Collage(batchId: b.i('id'), show: total > 0 && !busy)),
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 12, 4, 0),
            child: Row(children: [
              Expanded(
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text(b.s('name'), style: tt.titleMedium, maxLines: 1, overflow: TextOverflow.ellipsis),
                  Text(
                    [
                      if (b.ns('task_type') == 'classification') 'Classification',
                      if (b.ns('downloaded_by_name') != null) 'by ${b.s('downloaded_by_name')}',
                      if (b.ns('yolo_model_name') != null) b.s('yolo_model_name'),
                    ].join(', '),
                    style: tt.bodySmall!.copyWith(color: cs.onSurfaceVariant),
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                  ),
                ]),
              ),
              StatusChip(label, color: color, icon: icon),
              if (canRename || canDelete)
                PopupMenuButton<String>(
                  tooltip: 'More',
                  icon: const Icon(Icons.more_vert_rounded),
                  onSelected: (v) => switch (v) {
                    'rename' => _rename(context),
                    'move' => _move(context),
                    'add' => _addData(),
                    _ => _delete(context),
                  },
                  itemBuilder: (_) => [
                    if (canRename) const PopupMenuItem(value: 'rename', child: ListTile(leading: Icon(Icons.edit_rounded), title: Text('Rename'))),
                    if (canRename && !busy && status != 'failed')
                      const PopupMenuItem(value: 'add', child: ListTile(leading: Icon(Icons.add_photo_alternate_rounded), title: Text('Add data'))),
                    if (canRename && b.has('project'))
                      const PopupMenuItem(value: 'move', child: ListTile(leading: Icon(Icons.drive_file_move_rounded), title: Text('Move to project'))),
                    if (canDelete)
                      PopupMenuItem(
                        value: 'delete',
                        child: ListTile(leading: Icon(Icons.delete_rounded, color: cs.error), title: Text('Delete', style: TextStyle(color: cs.error))),
                      ),
                  ],
                ),
            ]),
          ),
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 10, 16, 16),
            child: busy
                ? _BusyLine(b: b)
                : status == 'failed'
                    ? Container(
                        padding: const EdgeInsets.all(12),
                        decoration: BoxDecoration(color: cs.errorContainer, borderRadius: BorderRadius.circular(Corners.m)),
                        child: Text(b.ns('error_message') ?? 'Processing failed.',
                            style: tt.bodySmall!.copyWith(color: cs.onErrorContainer), maxLines: 3, overflow: TextOverflow.ellipsis),
                      )
                    : Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                        Row(children: [
                          _Num(groupDigits(total), 'images'),
                          _Num(groupDigits(done), 'done'),
                          _Num(groupDigits((total - done).clamp(0, total)), 'pending'),
                          if (b.i('qa_issues') > 0) _Num(groupDigits(b.i('qa_issues')), 'QA issues', color: cs.inProgress),
                        ]),
                        const SizedBox(height: 12),
                        ProgressBar(value: b.d('progress_percentage') / 100, color: b.d('progress_percentage') >= 100 ? cs.verified : cs.primary),
                      ]),
          ),
        ]),
      ),
    );
  }

  Future<void> _rename(BuildContext context) async {
    final app = AppScope.read(context);
    final name = await promptText(context, title: 'Rename batch', label: 'Batch name', initial: b.s('name'));
    if (name == null || name == b.s('name')) return;
    if (!context.mounted) return;
    if (await act(context, () => app.req((a) => a.patch('/batches/${b.i('id')}/', {'name': name})), done: 'Batch renamed')) onChanged();
  }

  Future<void> _addData() async {
    await push(CreateBatchScreen(
      projectId: b.ni('project'),
      addToId: b.i('id'),
      addToName: b.s('name'),
      taskType: b.ns('task_type'),
    ));
    onChanged();
  }

  Future<void> _move(BuildContext context) async {
    if (await moveBatchToProject(context, batchId: b.i('id'), batchName: b.s('name'), current: b.ni('project'))) onChanged();
  }

  Future<void> _delete(BuildContext context) async {
    final app = AppScope.read(context);
    if (!await confirm(context, 'Delete "${b.s('name')}"?', 'Its images move to Trash. An admin can restore them from there.', 'Delete',
        danger: true)) {
      return;
    }
    if (!context.mounted) return;
    if (await act(context, () => app.req((a) => a.delete('/batches/${b.i('id')}/')), done: 'Batch moved to Trash')) onChanged();
  }
}

class _Num extends StatelessWidget {
  final String value, label;
  final Color? color;
  const _Num(this.value, this.label, {this.color});

  @override
  Widget build(BuildContext context) {
    final tt = Theme.of(context).textTheme;
    return Expanded(
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Text(value, style: tabular(emphasized(tt.titleLarge!)).copyWith(color: color)),
        Text(label, style: tt.labelMedium!.copyWith(color: Theme.of(context).colorScheme.onSurfaceVariant)),
      ]),
    );
  }
}

class _BusyLine extends StatelessWidget {
  final J b;
  const _BusyLine({required this.b});

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    final tt = Theme.of(context).textTheme;
    return Material(
      color: cs.tertiaryContainer,
      borderRadius: BorderRadius.circular(Corners.l),
      child: InkWell(
        borderRadius: BorderRadius.circular(Corners.l),
        onTap: () => push(BatchProgressScreen(batchId: b.i('id'), name: b.s('name'))),
        child: Padding(
          padding: const EdgeInsets.fromLTRB(12, 10, 8, 10),
          child: Row(children: [
            ExpressiveLoader(size: 32, color: cs.onTertiaryContainer),
            const SizedBox(width: 12),
            Expanded(
              child: Text(b.ns('progress_message') ?? 'Preparing images on the server',
                  style: tt.bodyMedium!.copyWith(color: cs.onTertiaryContainer), maxLines: 2, overflow: TextOverflow.ellipsis),
            ),
            Icon(Icons.chevron_right_rounded, color: cs.onTertiaryContainer),
          ]),
        ),
      ),
    );
  }
}

/// Three images from the batch, side by side. Fetched once per batch per app run.
class _Collage extends StatefulWidget {
  final int batchId;
  final bool show;
  const _Collage({required this.batchId, required this.show});

  static final Map<int, List<J>> _cache = {};

  @override
  State<_Collage> createState() => _CollageState();
}

class _CollageState extends State<_Collage> {
  List<J>? _imgs;

  @override
  void initState() {
    super.initState();
    _imgs = _Collage._cache[widget.batchId];
    if (_imgs == null && widget.show) _fetch();
  }

  Future<void> _fetch() async {
    try {
      final d = await AppScope.read(context).req((a) => a.get('/batches/${widget.batchId}/images/', {'page': 1, 'page_size': 3}));
      final list = J.of(d).l('results');
      _Collage._cache[widget.batchId] = list;
      if (mounted) setState(() => _imgs = list);
    } catch (_) {
      if (mounted) setState(() => _imgs = const []);
    }
  }

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    final imgs = _imgs ?? const [];
    if (!widget.show || imgs.isEmpty) {
      return ColoredBox(
        color: cs.surfaceContainerHighest,
        child: Center(
          child: SizedBox.square(
            dimension: 56,
            child: CustomPaint(
              painter: ShapeFill(MaterialShapes.cookie7Sided, cs.secondaryContainer),
              child: Icon(Icons.photo_library_rounded, color: cs.onSecondaryContainer),
            ),
          ),
        ),
      );
    }
    return Row(children: [
      for (var i = 0; i < imgs.length; i++) ...[
        if (i > 0) const SizedBox(width: 2),
        Expanded(child: NetImage(imageId: imgs[i].i('id'), presigned: imgs[i].ns('image_url'), decodeWidth: 200)),
      ],
    ]);
  }
}

// ---------------------------------------------------------------------------
// Live progress of a batch being prepared on the server.
// ---------------------------------------------------------------------------

class BatchProgressScreen extends StatefulWidget {
  /// The batch, or with [addTo] the "add data" job.
  final int batchId;
  final String name;

  /// Set for an "add data" job: the batch that gets the data. Progress then comes from
  /// GET /batches/{addTo}/add_data_status/?job={batchId}, in the same shape.
  final int? addTo;
  const BatchProgressScreen({super.key, required this.batchId, required this.name, this.addTo});

  @override
  State<BatchProgressScreen> createState() => _BatchProgressScreenState();
}

class _BatchProgressScreenState extends State<BatchProgressScreen> {
  J? _s;
  Object? _error;
  Timer? _t;

  @override
  void initState() {
    super.initState();
    _tick();
  }

  @override
  void dispose() {
    _t?.cancel();
    super.dispose();
  }

  Future<void> _tick() async {
    try {
      final add = widget.addTo;
      final d = J.of(await AppScope.read(context).req((a) => add == null
          ? a.get('/batches/${widget.batchId}/download_status/')
          : a.get('/batches/$add/add_data_status/', {'job': widget.batchId})));
      if (!mounted) return;
      setState(() {
        _s = d;
        _error = null;
      });
      // The webapp polls every 0.5 s. Once a second is enough on a phone and saves battery.
      if (batchBusy(d.s('status'))) _t = Timer(const Duration(seconds: 1), _tick);
    } catch (e) {
      if (!mounted) return;
      setState(() => _error = e);
      _t = Timer(const Duration(seconds: 3), _tick);
    }
  }

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    final tt = Theme.of(context).textTheme;
    final s = _s;
    final status = s?.s('status') ?? 'pending';
    final video = s?.s('batch_type') == 'raw_videos';
    final p = s?.o('progress') ?? J({});
    final steps = video
        ? const [('downloading', 'Download'), ('splitting_frames', 'Split videos into frames'), ('inferencing', 'Run the model'), ('processing', 'Save images'), ('ready', 'Ready')]
        : const [('downloading', 'Download'), ('extracting', 'Unpack the zip'), ('processing', 'Save images'), ('ready', 'Ready')];
    final done = status == 'ready' || status == 'in_progress' || status == 'completed';
    final failed = status == 'failed';
    var current = steps.indexWhere((e) => e.$1 == status);
    if (done) current = steps.length - 1;
    if (current < 0) current = 0;

    double? stepProgress(String key) => switch (key) {
          'splitting_frames' when p.i('total_frames_to_extract') > 0 => p.i('total_frames_extracted') / p.i('total_frames_to_extract'),
          'inferencing' when p.i('inference_total') > 0 => p.i('inference_done') / p.i('inference_total'),
          _ => null,
        };

    // The batch to open: the real one for an "add data" job.
    final openId = widget.addTo ?? widget.batchId;
    final adding = widget.addTo != null;
    return DrishtiPage(
      title: adding ? 'Adding data to ${widget.name}' : widget.name,
      section: Section.batches,
      subtitle: failed
          ? (adding ? 'Adding the data failed' : 'Processing failed')
          : done
              ? (adding
                  ? [
                      '${groupDigits(s?.i('added') ?? 0)} images added',
                      if ((s?.i('skipped') ?? 0) > 0) '${groupDigits(s!.i('skipped'))} skipped because the batch has them already',
                    ].join(', ')
                  : 'Ready to annotate')
              : (p.s('pipeline') == 'stream' ? 'Importing from Cloudflare R2' : 'Preparing on the server'),
      fab: done
          ? FloatingActionButton.extended(
              heroTag: null,
              onPressed: () => adding
                  ? Navigator.of(context).pop()
                  : Navigator.of(context).pushReplacement(
                      SpringRoute(builder: (_) => BatchDetailScreen(batchId: openId, name: widget.name)),
                    ),
              icon: Icon(adding ? Icons.arrow_back_rounded : Icons.arrow_forward_rounded),
              label: Text(adding ? 'Back to the batch' : 'Open batch'),
            )
          : null,
      slivers: [
        if (s == null && _error == null)
          loadingSliver()
        else if (s == null)
          messageSliver(Message.error(_error!, onRetry: _tick))
        else if (p.s('pipeline') == 'stream')
          SliverToBoxAdapter(
            child: StreamImportProgress(
              p: p,
              done: done,
              failed: failed,
              error: s.ns('error_message'),
              // The images of a job join the batch only at the end, so it shows the batch.
              onViewSoFar: () => push(BatchDetailScreen(batchId: openId, name: widget.name)),
            ),
          )
        else ...[
          SliverToBoxAdapter(
            child: Grouped(children: [
              for (var i = 0; i < steps.length; i++)
                _StepRow(
                  title: steps[i].$2,
                  state: failed && i == current ? 2 : (i < current || done ? 1 : (i == current ? 0 : -1)),
                  progress: i == current && !done ? stepProgress(steps[i].$1) : null,
                  detail: i == current && !done ? s.ns('progress_message') : null,
                ),
            ]),
          ),
          if (failed)
            SliverToBoxAdapter(
              child: Padding(
                padding: const EdgeInsets.fromLTRB(16, 12, 16, 0),
                child: Container(
                  padding: const EdgeInsets.all(16),
                  decoration: BoxDecoration(color: cs.errorContainer, borderRadius: BorderRadius.circular(Corners.xl)),
                  child: Text(s.ns('error_message') ?? 'The server could not prepare this batch.',
                      style: tt.bodyMedium!.copyWith(color: cs.onErrorContainer)),
                ),
              ),
            ),
          const SliverToBoxAdapter(child: SizedBox(height: 12)),
          SliverToBoxAdapter(
            child: StatGrid(tiles: [
              StatTile(label: 'Images ready', value: s.i('total_images'), icon: Icons.photo_library_rounded),
              if (video) StatTile(label: 'Videos done', value: s.i('processed_videos'), icon: Icons.movie_rounded, sub: 'of ${s.i('total_videos')}'),
              if (p.i('total_detections') > 0) StatTile(label: 'Boxes found', value: p.i('total_detections'), icon: Icons.crop_free_rounded, tone: cs.tertiary),
              if (p.d('elapsed_seconds') > 0)
                StatTile(label: 'Elapsed', value: p.d('elapsed_seconds').round(), icon: Icons.timer_rounded, tone: cs.secondary, sub: duration(p.d('elapsed_seconds'))),
            ]),
          ),
          if (!done && !failed && !adding && p.i('images_ready') > 0)
            SliverToBoxAdapter(
              child: Padding(
                padding: const EdgeInsets.all(16),
                child: FilledButton.tonalIcon(
                  onPressed: () => push(BatchDetailScreen(batchId: widget.batchId, name: widget.name)),
                  icon: const Icon(Icons.visibility_rounded),
                  label: Text('View ${groupDigits(p.i('images_ready'))} images ready so far'),
                ),
              ),
            ),
        ],
      ],
    );
  }
}

/// One step: [state] -1 not started, 0 running, 1 done, 2 failed.
class _StepRow extends StatelessWidget {
  final String title;
  final int state;
  final double? progress;
  final String? detail;
  const _StepRow({required this.title, required this.state, this.progress, this.detail});

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    final tt = Theme.of(context).textTheme;
    final Widget lead = switch (state) {
      1 => Icon(Icons.check_circle_rounded, color: cs.verified, size: 28),
      2 => Icon(Icons.error_rounded, color: cs.error, size: 28),
      0 => const ExpressiveLoader(size: 30),
      _ => Icon(Icons.radio_button_unchecked_rounded, color: cs.outline, size: 28),
    };
    return Padding(
      padding: const EdgeInsets.fromLTRB(16, 14, 16, 14),
      child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
        SizedBox(width: 32, child: Center(child: AnimatedSwitcher(duration: motion(context, Motion.fastMs), child: KeyedSubtree(key: ValueKey(state), child: lead)))),
        const SizedBox(width: 14),
        Expanded(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(title, style: tt.titleSmall!.copyWith(color: state == -1 ? cs.onSurfaceVariant : cs.onSurface)),
            if (detail != null) ...[
              const SizedBox(height: 2),
              Text(detail!, style: tt.bodySmall!.copyWith(color: cs.onSurfaceVariant)),
            ],
            if (progress != null) ...[
              const SizedBox(height: 10),
              ProgressBar(value: progress!, wavy: true),
              const SizedBox(height: 4),
              Text('${(progress! * 100).toStringAsFixed(0)}%', style: tabular(tt.labelMedium!)),
            ],
          ]),
        ),
      ]),
    );
  }
}
