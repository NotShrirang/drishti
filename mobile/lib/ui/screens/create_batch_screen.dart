// New batch. Same four ways as the webapp:
//   annotated frames from Google Drive   POST /batches/                          (JSON)
//   annotated frames from a zip          POST /batches/create_from_file/         (multipart)
//   raw videos from Google Drive         POST /batches/create_from_videos/       (JSON)
//   raw videos from a file               POST /batches/create_from_video_file/   (multipart)

import 'dart:convert';
import 'dart:io';

import 'package:file_picker/file_picker.dart';
import 'package:material_ui/material_ui.dart';

import '../../data/api.dart';
import '../../data/backend.dart';
import '../../main.dart';
import '../../nav.dart';
import '../theme.dart';
import '../widgets/brand.dart';
import '../widgets/nav_bar.dart';
import '../widgets/page.dart';
import 'batches_screen.dart';

/// Default label colours, the same ten the webapp offers.
const labelPalette = [
  Color(0xFFEF4444), Color(0xFFF97316), Color(0xFFEAB308), Color(0xFF22C55E), Color(0xFF14B8A6),
  Color(0xFF3B82F6), Color(0xFF6366F1), Color(0xFFA855F7), Color(0xFFEC4899), Color(0xFF64748B),
];

String hexOf(Color c) => '#${(c.toARGB32() & 0xFFFFFF).toRadixString(16).padLeft(6, '0').toUpperCase()}';

class LabelDraft {
  int classId;
  String name;
  Color color;
  LabelDraft(this.classId, this.name, this.color);
  Map<String, dynamic> toJson() => {'class_id': classId, 'name': name, 'color': hexOf(color)};
}

class CreateBatchScreen extends StatefulWidget {
  const CreateBatchScreen({super.key});

  @override
  State<CreateBatchScreen> createState() => _CreateBatchScreenState();
}

class _CreateBatchScreenState extends State<CreateBatchScreen> {
  final _name = TextEditingController();
  final _link = TextEditingController();
  String _kind = 'annotated'; // annotated | videos
  String _source = 'gdrive'; // gdrive | file
  PlatformFile? _file;
  int _fileSize = 0;
  final List<LabelDraft> _labels = [];
  List<J>? _models;
  int? _modelId;
  double _every = 20;
  bool _busy = false;
  double? _upload;

  @override
  void dispose() {
    _name.dispose();
    _link.dispose();
    super.dispose();
  }

  Future<void> _loadModels() async {
    if (_models != null) return;
    try {
      final d = await AppScope.read(context).req((a) => a.get('/yolo-models/active_models/'));
      final m = listOf(d);
      if (mounted) {
        setState(() {
          _models = m;
          _modelId ??= m.isEmpty ? null : m.first.i('id');
        });
      }
    } catch (e) {
      if (mounted) setState(() => _models = const []);
    }
  }

  Future<void> _pick() async {
    final exts = _kind == 'videos' ? ['zip', 'mp4', 'avi', 'mov', 'mkv', 'webm'] : ['zip'];
    final r = await FilePicker.pickFiles(type: FileType.custom, allowedExtensions: exts);
    if (r.isEmpty) return;
    final f = r.first;
    if (f.path == null) {
      if (mounted) AppScope.read(context).showToast('This file cannot be read. Copy it to the phone storage and try again.', error: true);
      return;
    }
    final size = await File(f.path!).length();
    setState(() {
      _file = f;
      _fileSize = size;
      if (_name.text.trim().isEmpty) _name.text = f.name.replaceAll(RegExp(r'\.[^.]+$'), '');
    });
  }

  String? get _problem {
    if (_name.text.trim().isEmpty) return 'Give the batch a name.';
    if (_source == 'gdrive' && !(_link.text.trim().startsWith('http'))) return 'Paste a Google Drive link.';
    if (_source == 'file' && _file?.path == null) return 'Choose a file.';
    if (_kind == 'videos' && _modelId == null) return 'Choose a model to find boxes in the frames.';
    return null;
  }

  Future<void> _create() async {
    final app = AppScope.read(context);
    final problem = _problem;
    if (problem != null) {
      app.showToast(problem, error: true);
      return;
    }
    setState(() {
      _busy = true;
      _upload = _source == 'file' ? 0 : null;
    });
    final labels = _labels.map((l) => l.toJson()).toList();
    try {
      final dynamic r;
      if (_source == 'gdrive') {
        r = await app.req((a) => a.post(_kind == 'videos' ? '/batches/create_from_videos/' : '/batches/', {
              'name': _name.text.trim(),
              'gdrive_link': _link.text.trim(),
              'class_labels': labels,
              if (_kind == 'videos') 'yolo_model_id': _modelId,
              if (_kind == 'videos') 'extract_every_n_frames': _every.round(),
            }));
      } else {
        r = await app.req((a) => a.upload(
              _kind == 'videos' ? '/batches/create_from_video_file/' : '/batches/create_from_file/',
              fields: {
                'name': _name.text.trim(),
                'class_labels': jsonEncode(labels),
                if (_kind == 'videos') 'yolo_model_id': '$_modelId',
                if (_kind == 'videos') 'extract_every_n_frames': '${_every.round()}',
              },
              fileField: 'file',
              filePath: _file!.path!,
              onProgress: (p) {
                if (mounted) setState(() => _upload = p);
              },
            ));
      }
      final b = J.of(r);
      app.showToast('Batch created. The server is preparing it.');
      if (!mounted) return;
      Navigator.of(context).pushReplacement(SpringRoute(builder: (_) => BatchProgressScreen(batchId: b.i('id'), name: b.s('name'))));
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _busy = false;
        _upload = null;
      });
      app.showToast(errText(e), error: true);
    }
  }

  Future<void> _addLabel() async {
    final next = _labels.isEmpty ? 0 : _labels.map((l) => l.classId).reduce((a, b) => a > b ? a : b) + 1;
    final r = await showDialog<LabelDraft>(context: context, builder: (_) => LabelDialog(draft: LabelDraft(next, '', labelPalette[next % 10])));
    if (r != null) {
      setState(() {
        _labels.removeWhere((l) => l.classId == r.classId);
        _labels.add(r);
        _labels.sort((a, b) => a.classId.compareTo(b.classId));
      });
    }
  }

  Future<void> _pasteLabels() async {
    final t = await promptText(context,
        title: 'Paste class names', label: 'One class per line', body: 'Line 1 becomes class 0, line 2 class 1, and so on.', maxLines: 8, action: 'Use these');
    if (t == null) return;
    final names = t.split('\n').map((s) => s.trim()).where((s) => s.isNotEmpty).toList();
    setState(() {
      _labels
        ..clear()
        ..addAll([for (var i = 0; i < names.length; i++) LabelDraft(i, names[i], labelPalette[i % 10])]);
    });
  }

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    final tt = Theme.of(context).textTheme;
    if (_kind == 'videos') _loadModels();
    final f = _file;
    return DrishtiPage(
      title: 'New batch',
      section: Section.batches,
      subtitle: 'Images or videos for the team to annotate.',
      fab: FloatingActionButton.extended(
        onPressed: _busy ? null : _create,
        icon: _busy ? ExpressiveLoader(size: 28, color: cs.onPrimaryContainer) : const Icon(Icons.check_rounded),
        label: Text(_busy ? (_upload != null ? 'Uploading ${(_upload! * 100).toStringAsFixed(0)}%' : 'Creating') : 'Create batch'),
      ),
      slivers: [
        SliverToBoxAdapter(
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: 16),
            child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
              TextField(
                controller: _name,
                enabled: !_busy,
                onChanged: (_) => setState(() {}),
                decoration: const InputDecoration(labelText: 'Batch name', prefixIcon: Icon(Icons.badge_rounded)),
              ),
              const SizedBox(height: 20),
              Text('What are you adding?', style: tt.titleSmall),
              const SizedBox(height: 8),
              SegmentedButton<String>(
                segments: const [
                  ButtonSegment(value: 'annotated', label: Text('Frames'), icon: Icon(Icons.photo_library_rounded)),
                  ButtonSegment(value: 'videos', label: Text('Videos'), icon: Icon(Icons.movie_rounded)),
                ],
                selected: {_kind},
                onSelectionChanged: _busy ? null : (s) => setState(() {
                      _kind = s.first;
                      _file = null;
                    }),
              ),
              const SizedBox(height: 6),
              Text(
                _kind == 'videos'
                    ? 'Videos are split into frames and a model draws the first boxes.'
                    : 'Images, with or without YOLO label files next to them.',
                style: tt.bodySmall!.copyWith(color: cs.onSurfaceVariant),
              ),
              const SizedBox(height: 20),
              Text('From where?', style: tt.titleSmall),
              const SizedBox(height: 8),
              SegmentedButton<String>(
                segments: const [
                  ButtonSegment(value: 'gdrive', label: Text('Google Drive'), icon: Icon(Icons.add_to_drive_rounded)),
                  ButtonSegment(value: 'file', label: Text('This phone'), icon: Icon(Icons.smartphone_rounded)),
                ],
                selected: {_source},
                onSelectionChanged: _busy ? null : (s) => setState(() => _source = s.first),
              ),
              const SizedBox(height: 16),
              AnimatedSwitcher(
                duration: motion(context, Motion.spatialMs),
                switchInCurve: Motion.spatial,
                transitionBuilder: (c, a) => FadeTransition(opacity: a, child: SizeTransition(sizeFactor: a, child: c)),
                child: _source == 'gdrive'
                    ? TextField(
                        key: const ValueKey('link'),
                        controller: _link,
                        enabled: !_busy,
                        keyboardType: TextInputType.url,
                        decoration: const InputDecoration(
                          labelText: 'Google Drive link',
                          hintText: 'Folder or file shared with the server',
                          prefixIcon: Icon(Icons.link_rounded),
                        ),
                      )
                    : Material(
                        key: const ValueKey('file'),
                        color: cs.surfaceContainerHigh,
                        borderRadius: BorderRadius.circular(Corners.l),
                        child: ListTile(
                          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(Corners.l)),
                          leading: Icon(f == null ? Icons.upload_file_rounded : Icons.description_rounded),
                          title: Text(f == null ? (_kind == 'videos' ? 'Choose a video or a zip of videos' : 'Choose a zip file') : f.name),
                          subtitle: Text(f == null
                              ? (_kind == 'videos' ? 'mp4, mov, avi, mkv, webm or zip' : 'zip with images and label files')
                              : formatBytes(_fileSize)),
                          trailing: const Icon(Icons.folder_open_rounded),
                          onTap: _busy ? null : _pick,
                        ),
                      ),
              ),
              if (_upload != null) ...[
                const SizedBox(height: 16),
                ProgressBar(value: _upload!, wavy: true),
                const SizedBox(height: 6),
                Text('Uploading ${(_upload! * 100).toStringAsFixed(0)}%. Keep the app open.', style: tt.bodySmall),
              ],
              if (_kind == 'videos') ...[
                const SizedBox(height: 24),
                Text('Model for the first boxes', style: tt.titleSmall),
                const SizedBox(height: 8),
                if (_models == null)
                  const Center(child: ExpressiveLoader(size: 36))
                else if (_models!.isEmpty)
                  Container(
                    padding: const EdgeInsets.all(14),
                    decoration: BoxDecoration(color: cs.errorContainer, borderRadius: BorderRadius.circular(Corners.l)),
                    child: Text('No active model. Upload or turn one on in Models first.', style: tt.bodyMedium!.copyWith(color: cs.onErrorContainer)),
                  )
                else
                  DropdownMenu<int>(
                    expandedInsets: EdgeInsets.zero,
                    initialSelection: _modelId,
                    leadingIcon: const Icon(Icons.psychology_rounded),
                    onSelected: (v) => setState(() => _modelId = v),
                    dropdownMenuEntries: [
                      for (final m in _models!)
                        DropdownMenuEntry(value: m.i('id'), label: '${m.s('name')} v${m.s('version')} (.${m.s('model_type')})'),
                    ],
                  ),
                const SizedBox(height: 24),
                Row(children: [
                  Expanded(child: Text('Keep 1 frame in every', style: tt.titleSmall)),
                  Text('${_every.round()}', style: tabular(emphasized(tt.titleLarge!))),
                ]),
                Slider(
                  value: _every.clamp(1, 60),
                  min: 1,
                  max: 60,
                  divisions: 59,
                  label: '${_every.round()}',
                  onChanged: _busy ? null : (v) => setState(() => _every = v),
                ),
                Text('For 30 fps video, 30 keeps one frame per second.', style: tt.bodySmall!.copyWith(color: cs.onSurfaceVariant)),
              ],
              if (_kind == 'annotated') ...[
                const SizedBox(height: 24),
                Row(children: [
                  Expanded(child: Text('Class names', style: tt.titleSmall)),
                  TextButton.icon(onPressed: _busy ? null : _pasteLabels, icon: const Icon(Icons.content_paste_rounded), label: const Text('Paste list')),
                ]),
                Text('Optional. Classes found in the label files get these names and colours.',
                    style: tt.bodySmall!.copyWith(color: cs.onSurfaceVariant)),
                const SizedBox(height: 10),
                Wrap(spacing: 8, runSpacing: 8, children: [
                  for (final l in _labels)
                    InputChip(
                      avatar: CircleAvatar(backgroundColor: l.color, radius: 8),
                      label: Text('${l.classId}: ${l.name}'),
                      onPressed: _busy
                          ? null
                          : () async {
                              final r = await showDialog<LabelDraft>(context: context, builder: (_) => LabelDialog(draft: LabelDraft(l.classId, l.name, l.color)));
                              if (r != null) setState(() => l..name = r.name..color = r.color);
                            },
                      onDeleted: _busy ? null : () => setState(() => _labels.remove(l)),
                    ),
                  ActionChip(avatar: const Icon(Icons.add_rounded), label: const Text('Add class'), onPressed: _busy ? null : _addLabel),
                ]),
              ],
            ]),
          ),
        ),
      ],
    );
  }
}

/// Edit one class: id, name, colour from the palette.
class LabelDialog extends StatefulWidget {
  final LabelDraft draft;
  final bool idLocked;
  const LabelDialog({super.key, required this.draft, this.idLocked = false});

  @override
  State<LabelDialog> createState() => _LabelDialogState();
}

class _LabelDialogState extends State<LabelDialog> {
  late final _id = TextEditingController(text: '${widget.draft.classId}');
  late final _nm = TextEditingController(text: widget.draft.name);
  late Color _color = widget.draft.color;

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    final ok = _nm.text.trim().isNotEmpty && int.tryParse(_id.text) != null;
    return AlertDialog(
      title: Text(widget.idLocked ? 'Edit class' : 'Class'),
      content: Column(mainAxisSize: MainAxisSize.min, children: [
        Row(children: [
          SizedBox(
            width: 88,
            child: TextField(
              controller: _id,
              enabled: !widget.idLocked,
              keyboardType: TextInputType.number,
              onChanged: (_) => setState(() {}),
              decoration: const InputDecoration(labelText: 'ID'),
            ),
          ),
          const SizedBox(width: 10),
          Expanded(
            child: TextField(
              controller: _nm,
              autofocus: true,
              onChanged: (_) => setState(() {}),
              decoration: const InputDecoration(labelText: 'Name'),
            ),
          ),
        ]),
        const SizedBox(height: 16),
        Wrap(spacing: 10, runSpacing: 10, children: [
          for (final c in {...labelPalette, _color})
            GestureDetector(
              onTap: () => setState(() => _color = c),
              child: AnimatedContainer(
                duration: motion(context, Motion.fastMs),
                curve: Motion.spatialFast,
                width: 36,
                height: 36,
                decoration: BoxDecoration(
                  color: c,
                  borderRadius: BorderRadius.circular(c == _color ? 18 : 10),
                  border: Border.all(color: c == _color ? cs.onSurface : Colors.transparent, width: 2.5),
                ),
                child: c == _color ? Icon(Icons.check_rounded, color: onColor(c), size: 20) : null,
              ),
            ),
        ]),
      ]),
      actions: [
        TextButton(onPressed: () => Navigator.pop(context), child: const Text('Cancel')),
        FilledButton(
          style: FilledButton.styleFrom(minimumSize: const Size(64, 44)),
          onPressed: ok ? () => Navigator.pop(context, LabelDraft(int.parse(_id.text), _nm.text.trim(), _color)) : null,
          child: const Text('Save'),
        ),
      ],
    );
  }
}
