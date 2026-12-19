// Move the selected images of a batch to another batch, or to a new one.
// Port of the webapp MoveImagesModal.
//   GET  /batches/{id}/move_targets/   batches of the same kind (boxes or classification)
//   POST /images/bulk_move/            {image_ids, target_batch_id} or {image_ids, new_batch_name}

import 'package:material_ui/material_ui.dart';

import '../../data/api.dart';
import '../../main.dart';
import '../theme.dart';
import '../widgets/brand.dart';
import '../widgets/page.dart';

/// Returns the server's answer: {moved, skipped, created, target: {id, name}}, or null.
Future<J?> showMoveImagesSheet(BuildContext context, {required int batchId, required String batchName, String? projectName, required List<int> imageIds}) {
  return showModalBottomSheet<J>(
    context: context,
    isScrollControlled: true,
    useSafeArea: true,
    useRootNavigator: true, // covers the bottom bar
    builder: (_) => AppScope(
      state: AppScope.read(context),
      child: GlassSheet(child: _MoveSheet(batchId: batchId, batchName: batchName, projectName: projectName, imageIds: imageIds)),
    ),
  );
}

class _MoveSheet extends StatefulWidget {
  final int batchId;
  final String batchName;
  final String? projectName;
  final List<int> imageIds;
  const _MoveSheet({required this.batchId, required this.batchName, this.projectName, required this.imageIds});

  @override
  State<_MoveSheet> createState() => _MoveSheetState();
}

class _MoveSheetState extends State<_MoveSheet> {
  List<J>? _targets;
  String? _loadError;
  String _mode = 'existing'; // existing | new
  final _query = TextEditingController();
  late final _newName = TextEditingController(text: '${widget.batchName} part 2');
  int? _targetId;
  bool _busy = false;

  @override
  void initState() {
    super.initState();
    AppScope.read(context).req((a) => a.get('/batches/${widget.batchId}/move_targets/')).then((d) {
      if (mounted) setState(() => _targets = listOf(d));
    }).catchError((Object e) {
      if (mounted) {
        setState(() {
          _targets = const [];
          _loadError = errText(e);
        });
      }
    });
  }

  @override
  void dispose() {
    _query.dispose();
    _newName.dispose();
    super.dispose();
  }

  /// Batches of this project first, then the other projects by name.
  List<(String, bool, List<J>)> get _groups {
    final text = _query.text.trim().toLowerCase();
    final by = <int, (String, bool, List<J>)>{};
    for (final t in _targets ?? const <J>[]) {
      if (text.isNotEmpty && !'${t.s('name')} ${t.s('project_name')}'.toLowerCase().contains(text)) continue;
      final key = t.ni('project') ?? 0;
      by.putIfAbsent(key, () => (t.s('project_name').isEmpty ? 'No project' : t.s('project_name'), t.b('same_project'), <J>[])).$3.add(t);
    }
    final list = by.values.toList()
      ..sort((a, b) => a.$2 != b.$2 ? (a.$2 ? -1 : 1) : a.$1.toLowerCase().compareTo(b.$1.toLowerCase()));
    return list;
  }

  Future<void> _move() async {
    final app = AppScope.read(context);
    setState(() => _busy = true);
    try {
      final r = J.of(await app.req((a) => a.post('/images/bulk_move/', {
            'image_ids': widget.imageIds,
            if (_mode == 'new') 'new_batch_name': _newName.text.trim(),
            if (_mode == 'existing') 'target_batch_id': _targetId,
          })));
      if (mounted) Navigator.pop(context, r);
    } catch (e) {
      app.showToast(errText(e), error: true);
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    final tt = Theme.of(context).textTheme;
    final n = widget.imageIds.length;
    final target = (_targets ?? const <J>[]).where((t) => t.i('id') == _targetId).firstOrNull;
    final canMove = !_busy && (_mode == 'new' ? _newName.text.trim().isNotEmpty : target != null);
    final groups = _groups;
    return ConstrainedBox(
      constraints: BoxConstraints(maxHeight: MediaQuery.sizeOf(context).height * 0.88),
      child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(24, 0, 24, 4),
          child: Text('Move ${groupDigits(n)} ${n == 1 ? 'image' : 'images'}', style: tt.headlineSmall),
        ),
        Padding(
          padding: const EdgeInsets.fromLTRB(24, 0, 24, 12),
          child: Text('From ${widget.batchName}', style: tt.bodyMedium!.copyWith(color: cs.onSurfaceVariant), maxLines: 1, overflow: TextOverflow.ellipsis),
        ),
        Padding(
          padding: const EdgeInsets.symmetric(horizontal: 24),
          child: SegmentedButton<String>(
            segments: const [
              ButtonSegment(value: 'existing', label: Text('Existing batch')),
              ButtonSegment(value: 'new', label: Text('New batch')),
            ],
            selected: {_mode},
            onSelectionChanged: _busy ? null : (s) => setState(() => _mode = s.first),
          ),
        ),
        const SizedBox(height: 12),
        if (_mode == 'new')
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 24),
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              TextField(
                controller: _newName,
                autofocus: true,
                maxLength: 255,
                onChanged: (_) => setState(() {}),
                decoration: const InputDecoration(labelText: 'Name of the new batch', prefixIcon: Icon(Icons.badge_rounded)),
              ),
              Text(
                'The batch is made in the project${widget.projectName != null ? ' "${widget.projectName}"' : ' of this batch'}, '
                'with the class list of this batch.',
                style: tt.bodySmall!.copyWith(color: cs.onSurfaceVariant),
              ),
            ]),
          )
        else ...[
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 24),
            child: TextField(
              controller: _query,
              onChanged: (_) => setState(() {}),
              decoration: const InputDecoration(labelText: 'Search by batch or project name', prefixIcon: Icon(Icons.search_rounded)),
            ),
          ),
          const SizedBox(height: 8),
          Flexible(
            child: _targets == null
                ? const Padding(padding: EdgeInsets.all(24), child: Center(child: ExpressiveLoader(size: 40)))
                : groups.isEmpty
                    ? Padding(
                        padding: const EdgeInsets.all(24),
                        child: Text(
                          _loadError ??
                              ((_targets!.isEmpty)
                                  ? 'There is no other batch of this kind. Make one first, or move the images to a new batch.'
                                  : 'No batch matches this search.'),
                          style: tt.bodyMedium,
                        ),
                      )
                    : RadioGroup<int>(
                        groupValue: _targetId,
                        onChanged: (v) => setState(() => _targetId = v),
                        child: ListView(shrinkWrap: true, padding: const EdgeInsets.only(bottom: 8), children: [
                          for (final (name, same, items) in groups) ...[
                            Padding(
                              padding: const EdgeInsets.fromLTRB(24, 12, 24, 6),
                              child: Text(same ? '$name (this project)' : name, style: tt.labelLarge!.copyWith(color: cs.primary)),
                            ),
                            Grouped(color: cs.surfaceContainerHigh, children: [
                              for (final t in items)
                                RadioListTile<int>(
                                  value: t.i('id'),
                                  enabled: !_busy,
                                  title: Text(t.s('name'), maxLines: 1, overflow: TextOverflow.ellipsis),
                                  subtitle: Text('${groupDigits(t.i('total_images'))} images'),
                                ),
                            ]),
                          ],
                        ]),
                      ),
          ),
        ],
        Padding(
          padding: const EdgeInsets.fromLTRB(24, 8, 24, 0),
          child: Text(
            _mode == 'new'
                ? 'Boxes, status and the assigned annotator move with each image.'
                : 'Boxes, status and the assigned annotator move with each image. Classes are matched by name. '
                    'An image whose file name is already in the other batch stays here.',
            style: tt.bodySmall!.copyWith(color: cs.onSurfaceVariant),
          ),
        ),
        SafeArea(
          top: false,
          child: Padding(
            padding: const EdgeInsets.fromLTRB(24, 12, 24, 16),
            child: FilledButton.icon(
              onPressed: canMove ? _move : null,
              icon: _busy ? ExpressiveLoader(size: 22, color: cs.onPrimary) : const Icon(Icons.drive_file_move_rounded),
              label: Text(
                _mode == 'new' ? 'Make batch and move' : (target != null ? 'Move to ${target.s('name')}' : 'Move images'),
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
              ),
            ),
          ),
        ),
      ]),
    );
  }
}

/// The note after a move, for a snackbar.
String moveNote(J r) {
  final moved = r.i('moved'), skipped = r.i('skipped');
  final target = r.o('target').s('name');
  var s = 'Moved ${groupDigits(moved)} ${moved == 1 ? 'image' : 'images'} to ${r.b('created') ? 'the new batch ' : ''}$target.';
  if (skipped > 0) {
    s += ' ${groupDigits(skipped)} stayed here, because the other batch has ${skipped == 1 ? 'an image' : 'images'} with the same file name.';
  }
  return s;
}
