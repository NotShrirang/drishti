// New batch, or more data for a batch that exists. Same ways as the webapp:
//   annotated frames from Google Drive   POST /batches/                          (JSON)
//   images, label files or zips          POST /batches/create_from_file/         (form, upload_ids)
//   raw videos from Google Drive         POST /batches/create_from_videos/       (JSON)
//   videos or zips of videos             POST /batches/create_from_video_file/   (form, upload_ids)
// Files from the phone go up in pieces first (upload_pieces.dart), so big videos work.
// The batch call then only names the finished uploads.
// and one more:
//   import from a Cloudflare R2 bucket   POST /batches/import-r2/browse/ and /batches/import-r2/start/
//   The bucket keys are typed in each time. They live only in this screen's text fields,
//   go only in POST bodies, and are never saved on the phone or the server.
// Add data: the same calls with "append_to" (and "skip_duplicates"). The server imports
// into a job of the batch and merges it when it is ready (backend/core/add_data.py).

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
import 'upload_pieces.dart';

const _imageTypes = ['jpg', 'jpeg', 'png', 'bmp', 'webp'];
const _videoTypes = ['mp4', 'avi', 'mov', 'mkv', 'flv', 'wmv', 'webm'];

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
  /// Which source to start on: 'annotated', 'videos' or 'r2'.
  final String kind;

  /// The project the new batch goes into. Null lets the server use the default project.
  final int? projectId;

  /// Add data to this batch in place of making a new one.
  final int? addToId;
  final String? addToName;

  /// 'classification' allows image zips only, like the webapp.
  final String? taskType;
  const CreateBatchScreen({super.key, this.kind = 'annotated', this.projectId, this.addToId, this.addToName, this.taskType});

  @override
  State<CreateBatchScreen> createState() => _CreateBatchScreenState();
}

class _CreateBatchScreenState extends State<CreateBatchScreen> {
  final _name = TextEditingController();
  final _link = TextEditingController();
  late String _kind = _classification ? 'annotated' : widget.kind; // annotated | videos | r2
  String _source = 'gdrive'; // gdrive | file
  final List<PlatformFile> _files = [];
  final Map<String, int> _sizes = {}; // path -> bytes
  int get _filesSize => _files.fold(0, (s, f) => s + (_sizes[f.path] ?? 0));
  final List<LabelDraft> _labels = [];
  List<J>? _models;
  int? _modelId;
  double _every = 20;
  bool _busy = false;
  // Inference can be switched off: frames then come in with no boxes. The import is faster.
  bool _runModel = true;
  // Add data: leave out images whose file name is already in the batch.
  bool _skipDuplicates = true;
  UploadProgress? _upload;
  PieceUploader? _uploader;

  bool get _adding => widget.addToId != null;
  bool get _classification => widget.taskType == 'classification';
  bool get _needsModel => _usesModel && _runModel;

  // Cloudflare R2 import. Keys stay in these fields only.
  final _endpoint = TextEditingController();
  final _keyId = TextEditingController();
  final _secret = TextEditingController();
  final _bucket = TextEditingController();
  bool _showSecret = false;
  J? _listing; // null until connected
  bool _browsing = false;
  final List<String> _picked = [];
  String _autoName = '';

  bool get _usesModel => _kind == 'videos' || _kind == 'r2';

  Map<String, String> get _creds => {
        'endpoint': _endpoint.text.trim(),
        'access_key_id': _keyId.text.trim(),
        'secret_access_key': _secret.text.trim(),
        'bucket': _bucket.text.trim(),
      };

  @override
  void dispose() {
    // Leaving the screen stops a running upload and removes its part on the server.
    if (_upload != null) _uploader?.cancel();
    _name.dispose();
    _link.dispose();
    for (final c in [_endpoint, _keyId, _secret, _bucket]) {
      c.clear();
      c.dispose();
    }
    super.dispose();
  }

  Future<void> _browse(String prefix) async {
    final app = AppScope.read(context);
    if (_creds.values.any((v) => v.isEmpty)) {
      app.showToast('Fill in the endpoint, both keys and the bucket name.', error: true);
      return;
    }
    FocusScope.of(context).unfocus();
    setState(() => _browsing = true);
    try {
      final d = await app.req((a) => a.post('/batches/import-r2/browse/', {..._creds, 'prefix': prefix}));
      if (mounted) setState(() => _listing = J.of(d));
    } catch (e) {
      if (mounted) app.showToast(errText(e), error: true);
    } finally {
      if (mounted) setState(() => _browsing = false);
    }
  }

  /// New keys or bucket means a different place: forget what was browsed.
  void _credsChanged(String _) {
    if (_listing == null && _picked.isEmpty) return;
    setState(() {
      _listing = null;
      _picked.clear();
      _syncName();
    });
  }

  void _togglePick(String prefix) {
    setState(() {
      _picked.contains(prefix) ? _picked.remove(prefix) : _picked.add(prefix);
      _syncName();
    });
  }

  /// Name the batch after the chosen folders, unless the user typed a name.
  void _syncName() {
    final cur = _name.text.trim();
    if (cur.isNotEmpty && cur != _autoName) return;
    String last(String p) => p.split('/').where((s) => s.isNotEmpty).lastOrNull ?? '';
    _autoName = _picked.isEmpty ? '' : last(_picked.first) + (_picked.length > 1 ? ' + ${_picked.length - 1} more' : '');
    _name.text = _autoName;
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

  List<String> get _allowed => _kind == 'videos' ? ['zip', ..._videoTypes] : ['zip', ..._imageTypes, if (!_classification) 'txt'];

  Future<void> _pick() async {
    final r = await FilePicker.pickFiles(type: FileType.custom, allowedExtensions: _allowed);
    if (r.isEmpty || !mounted) return;
    final unreadable = r.where((f) => f.path == null).length;
    final ok = r.where((f) => f.path != null && _allowed.contains(f.name.split('.').last.toLowerCase())).toList();
    if (unreadable > 0) {
      AppScope.read(context).showToast('Some files cannot be read. Copy them to the phone storage and try again.', error: true);
    }
    for (final f in ok) {
      _sizes[f.path!] = await File(f.path!).length();
    }
    if (!mounted) return;
    setState(() {
      for (final f in ok) {
        if (!_files.any((g) => g.path == f.path)) _files.add(f);
      }
      if (_name.text.trim().isEmpty && _files.isNotEmpty) _name.text = _files.first.name.replaceAll(RegExp(r'\.[^.]+$'), '');
    });
  }

  void _removeFile(PlatformFile f) => setState(() => _files.remove(f));

  String? get _problem {
    if (!_adding && _name.text.trim().isEmpty) return 'Give the batch a name.';
    if (_kind == 'r2') {
      if (_picked.isEmpty) return 'Connect to the bucket and tick at least one folder.';
      if (_needsModel && _modelId == null) return 'Choose a model to find boxes in the frames.';
      return null;
    }
    if (_source == 'gdrive' && !(_link.text.trim().startsWith('http'))) return 'Paste a Google Drive link.';
    if (_source == 'file' && _files.isEmpty) return 'Choose at least one file.';
    if (_needsModel && _modelId == null) return 'Choose a model to find boxes in the frames.';
    return null;
  }

  Future<void> _create() async {
    final app = AppScope.read(context);
    final problem = _problem;
    if (problem != null) {
      app.showToast(problem, error: true);
      return;
    }
    setState(() => _busy = true);
    final labels = _labels.map((l) => l.toJson()).toList();
    final name = _adding ? (widget.addToName ?? '') : _name.text.trim();
    final modelId = _needsModel ? _modelId : null;
    final append = <String, Object>{
      if (_adding) 'append_to': widget.addToId!,
      if (_adding) 'skip_duplicates': _skipDuplicates,
    };
    List<String>? uploaded;
    final uploader = PieceUploader(app, onProgress: (p) {
      if (mounted) setState(() => _upload = p);
    });
    try {
      final dynamic r;
      if (_kind == 'r2') {
        r = await app.req((a) => a.post('/batches/import-r2/start/', {
              ..._creds,
              'prefixes': List<String>.of(_picked),
              'name': name,
              'yolo_model_id': modelId,
              'extract_every_n_frames': _every.round(),
              'class_labels': modelId != null ? const [] : labels,
              if (widget.projectId != null) 'project': widget.projectId,
              ...append,
            }));
      } else if (_source == 'gdrive') {
        r = await app.req((a) => a.post(_kind == 'videos' ? '/batches/create_from_videos/' : '/batches/', {
              'name': name,
              'gdrive_link': _link.text.trim(),
              'class_labels': labels,
              if (widget.projectId != null) 'project': widget.projectId,
              if (_kind == 'videos') 'yolo_model_id': modelId,
              if (_kind == 'videos') 'extract_every_n_frames': _every.round(),
              ...append,
            }));
      } else {
        // The files go up in pieces first. The batch call then only names the uploads.
        setState(() {
          _uploader = uploader;
          _upload = UploadProgress(0, _filesSize, 0, _files.length, 0, false);
        });
        uploaded = await uploader.uploadAll([for (final f in _files) f.path!]);
        if (mounted) setState(() => _upload = null);
        final ids = uploaded;
        r = await postForm(app, _kind == 'videos' ? '/batches/create_from_video_file/' : '/batches/create_from_file/', {
              'name': name,
              'upload_ids': jsonEncode(ids),
              'class_labels': jsonEncode(labels),
              if (widget.projectId != null) 'project': '${widget.projectId}',
              // Left out when the model is off: the server then saves frames with no boxes.
              if (_kind == 'videos' && modelId != null) 'yolo_model_id': '$modelId',
              if (_kind == 'videos') 'extract_every_n_frames': '${_every.round()}',
              for (final e in append.entries) e.key: '${e.value}',
            });
      }
      final b = J.of(r);
      app.showToast(_adding ? 'Adding the data. The server is preparing it.' : 'Batch created. The server is preparing it.');
      if (!mounted) return;
      Navigator.of(context).pushReplacement(SpringRoute(
        builder: (_) => _adding
            ? BatchProgressScreen(batchId: b.i('id'), name: widget.addToName ?? '', addTo: widget.addToId)
            : BatchProgressScreen(batchId: b.i('id'), name: b.s('name')),
      ));
    } catch (e) {
      // The files went up but the batch call failed: do not leave them on the server.
      if (uploaded != null) uploader.discard(uploaded);
      if (!mounted) return;
      setState(() {
        _busy = false;
        _upload = null;
        _uploader = null;
      });
      if (e is! UploadCancelled) app.showToast(errText(e), error: true);
    }
  }

  void _stopUpload() {
    _uploader?.cancel();
    AppScope.read(context).showToast('Upload stopped');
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

  /// A key field. No suggestions and no keyboard learning, so the keyboard app does not keep the key.
  Widget _keyField(TextEditingController c, String label, IconData icon, {bool secret = false, String? hint}) => Padding(
        padding: const EdgeInsets.only(bottom: 12),
        child: TextField(
          controller: c,
          enabled: !_busy,
          obscureText: secret && !_showSecret,
          autocorrect: false,
          enableSuggestions: false,
          enableIMEPersonalizedLearning: false,
          keyboardType: TextInputType.visiblePassword,
          onChanged: _credsChanged,
          decoration: InputDecoration(
            labelText: label,
            hintText: hint,
            prefixIcon: Icon(icon),
            suffixIcon: secret
                ? IconButton(
                    tooltip: _showSecret ? 'Hide' : 'Show',
                    icon: Icon(_showSecret ? Icons.visibility_off_rounded : Icons.visibility_rounded),
                    onPressed: () => setState(() => _showSecret = !_showSecret),
                  )
                : null,
          ),
        ),
      );

  List<Widget> _r2Section(ColorScheme cs, TextTheme tt) {
    final l = _listing;
    final prefix = l?.s('prefix') ?? '';
    final crumbs = prefix.split('/').where((s) => s.isNotEmpty).toList();
    final folders = l?.l('folders') ?? const <J>[];
    final videos = l?.l('videos') ?? const <J>[];
    return [
      Text('Bucket', style: tt.titleSmall),
      const SizedBox(height: 8),
      _keyField(_endpoint, 'Endpoint', Icons.dns_rounded, hint: 'https://<account_id>.r2.cloudflarestorage.com'),
      _keyField(_keyId, 'Access key ID', Icons.key_rounded),
      _keyField(_secret, 'Secret access key', Icons.lock_rounded, secret: true),
      _keyField(_bucket, 'Bucket name', Icons.inventory_2_rounded),
      Row(children: [
        Icon(Icons.shield_rounded, size: 16, color: cs.onSurfaceVariant),
        const SizedBox(width: 6),
        Expanded(
          child: Text('The keys are used only for this import and are not saved anywhere.',
              style: tt.bodySmall!.copyWith(color: cs.onSurfaceVariant)),
        ),
      ]),
      const SizedBox(height: 12),
      if (l == null)
        FilledButton.tonalIcon(
          onPressed: _busy || _browsing ? null : () => _browse(''),
          icon: _browsing ? ExpressiveLoader(size: 22, color: cs.onSecondaryContainer) : const Icon(Icons.cloud_sync_rounded),
          label: const Text('Connect and show folders'),
        )
      else ...[
        Text('Folders', style: tt.titleSmall),
        const SizedBox(height: 4),
        Text('Tick the folders to import. Open a folder to see inside. Sub-folders are always included.',
            style: tt.bodySmall!.copyWith(color: cs.onSurfaceVariant)),
        const SizedBox(height: 8),
        Material(
          color: cs.surfaceContainerHigh,
          borderRadius: BorderRadius.circular(Corners.l),
          clipBehavior: Clip.antiAlias,
          child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            // Breadcrumb
            SingleChildScrollView(
              scrollDirection: Axis.horizontal,
              padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
              child: Row(children: [
                TextButton.icon(
                  onPressed: _browsing ? null : () => _browse(''),
                  icon: const Icon(Icons.cloud_rounded, size: 18),
                  label: Text(_bucket.text.trim()),
                ),
                for (var i = 0; i < crumbs.length; i++) ...[
                  Icon(Icons.chevron_right_rounded, size: 18, color: cs.onSurfaceVariant),
                  TextButton(
                    onPressed: _browsing ? null : () => _browse('${crumbs.sublist(0, i + 1).join('/')}/'),
                    child: Text(crumbs[i]),
                  ),
                ],
                if (_browsing) ...[const SizedBox(width: 8), const ExpressiveLoader(size: 22)],
              ]),
            ),
            const Divider(height: 1),
            if (folders.isEmpty && videos.isEmpty)
              Padding(padding: const EdgeInsets.all(16), child: Text('This folder is empty.', style: tt.bodyMedium)),
            for (final f in folders)
              ListTile(
                leading: Checkbox(
                  value: _picked.contains(f.s('prefix')),
                  onChanged: _busy ? null : (_) => _togglePick(f.s('prefix')),
                ),
                title: Text(f.s('name'), overflow: TextOverflow.ellipsis),
                trailing: const Icon(Icons.chevron_right_rounded),
                onTap: _browsing ? null : () => _browse(f.s('prefix')),
              ),
            if (videos.isNotEmpty) ...[
              if (prefix.isNotEmpty)
                CheckboxListTile(
                  value: _picked.contains(prefix),
                  onChanged: _busy ? null : (_) => _togglePick(prefix),
                  controlAffinity: ListTileControlAffinity.leading,
                  title: const Text('Use this whole folder'),
                  subtitle: Text('${videos.length} video${videos.length == 1 ? '' : 's'} here, plus sub-folders'),
                ),
              for (final v in videos.take(50))
                ListTile(
                  dense: true,
                  leading: const Padding(padding: EdgeInsets.only(left: 12), child: Icon(Icons.movie_rounded, size: 20)),
                  title: Text(v.s('name'), overflow: TextOverflow.ellipsis),
                  trailing: Text(formatBytes(v.i('size')), style: tt.bodySmall),
                ),
              if (videos.length > 50)
                Padding(
                  padding: const EdgeInsets.fromLTRB(16, 4, 16, 12),
                  child: Text('and ${videos.length - 50} more videos', style: tt.bodySmall),
                ),
            ],
          ]),
        ),
        if (_picked.isNotEmpty) ...[
          const SizedBox(height: 12),
          Text('${_picked.length} folder${_picked.length == 1 ? '' : 's'} chosen. Every video in them goes into one batch.',
              style: tt.bodyMedium),
          const SizedBox(height: 8),
          Wrap(spacing: 8, runSpacing: 8, children: [
            for (final p in _picked)
              InputChip(
                avatar: const Icon(Icons.folder_rounded),
                label: Text(p),
                onDeleted: _busy ? null : () => _togglePick(p),
              ),
          ]),
        ],
      ],
    ];
  }

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    final tt = Theme.of(context).textTheme;
    if (_needsModel) _loadModels();
    final up = _upload;
    return DrishtiPage(
      title: _adding ? 'Add data' : 'New batch',
      section: Section.batches,
      subtitle: _adding ? 'More images or videos for ${widget.addToName ?? 'this batch'}.' : 'Images or videos for the team to annotate.',
      fab: FloatingActionButton.extended(
        heroTag: null,
        onPressed: _busy ? null : _create,
        icon: _busy ? ExpressiveLoader(size: 28, color: cs.onPrimaryContainer) : Icon(_adding ? Icons.add_rounded : Icons.check_rounded),
        label: Text(_busy
            ? (up != null ? 'Uploading ${(up.part * 100).toStringAsFixed(0)}%' : (_adding ? 'Starting' : 'Creating'))
            : (_adding ? 'Add data' : 'Create batch')),
      ),
      slivers: [
        SliverToBoxAdapter(
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: 16),
            child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
              if (_adding)
                Container(
                  padding: const EdgeInsets.fromLTRB(16, 14, 8, 6),
                  decoration: BoxDecoration(color: cs.surfaceContainerHigh, borderRadius: BorderRadius.circular(Corners.l)),
                  child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    Text(
                      'The new images arrive unassigned and not started. Work that is already done is not changed.'
                      '${_classification ? '' : ' A class the batch does not have yet is added to its class list.'}',
                      style: tt.bodyMedium,
                    ),
                    SwitchListTile(
                      contentPadding: EdgeInsets.zero,
                      value: _skipDuplicates,
                      onChanged: _busy ? null : (v) => setState(() => _skipDuplicates = v),
                      title: const Text('Skip images whose file name is already in this batch'),
                    ),
                  ]),
                )
              else
                TextField(
                  controller: _name,
                  enabled: !_busy,
                  onChanged: (_) => setState(() {}),
                  decoration: const InputDecoration(labelText: 'Batch name', prefixIcon: Icon(Icons.badge_rounded)),
                ),
              const SizedBox(height: 20),
              if (_classification)
                Text('Upload a zip of images. If the zip has one folder per class, the folder names become the classes '
                    'and each image gets the class of its folder.',
                    style: tt.bodySmall!.copyWith(color: cs.onSurfaceVariant))
              else ...[
                Text('What are you adding?', style: tt.titleSmall),
                const SizedBox(height: 8),
                SegmentedButton<String>(
                  segments: const [
                    ButtonSegment(value: 'annotated', label: Text('Frames'), icon: Icon(Icons.photo_library_rounded)),
                    ButtonSegment(value: 'videos', label: Text('Videos'), icon: Icon(Icons.movie_rounded)),
                    ButtonSegment(value: 'r2', label: Text('R2 bucket'), icon: Icon(Icons.cloud_download_rounded)),
                  ],
                  selected: {_kind},
                  onSelectionChanged: _busy
                      ? null
                      : (s) => setState(() {
                            _kind = s.first;
                            // The chosen files belong to one kind, so a change clears them.
                            _files.clear();
                          }),
                ),
                const SizedBox(height: 6),
                Text(
                  switch (_kind) {
                    'videos' => _runModel
                        ? 'Videos are split into frames and a model draws the first boxes.'
                        : 'Videos are split into frames. No model runs.',
                    'r2' => 'Import data from a Cloudflare R2 bucket. The server downloads every video in the folders you pick '
                        'and splits them into frames.',
                    _ => 'Images, with or without YOLO label files next to them. Loose images, label files and zips all work.',
                  },
                  style: tt.bodySmall!.copyWith(color: cs.onSurfaceVariant),
                ),
              ],
              const SizedBox(height: 20),
              if (_kind == 'r2') ..._r2Section(cs, tt),
              if (_kind != 'r2') ...[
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
                        clipBehavior: Clip.antiAlias,
                        child: Column(children: [
                          for (final f in _files)
                            ListTile(
                              dense: true,
                              leading: Icon(_videoTypes.contains(f.name.split('.').last.toLowerCase())
                                  ? Icons.movie_rounded
                                  : f.name.toLowerCase().endsWith('.zip')
                                      ? Icons.folder_zip_rounded
                                      : Icons.description_rounded),
                              title: Text(f.name, maxLines: 1, overflow: TextOverflow.ellipsis),
                              subtitle: Text(formatBytes(_sizes[f.path] ?? 0)),
                              trailing: IconButton(
                                tooltip: 'Remove',
                                icon: const Icon(Icons.close_rounded),
                                onPressed: _busy ? null : () => _removeFile(f),
                              ),
                            ),
                          ListTile(
                            leading: const Icon(Icons.upload_file_rounded),
                            title: Text(_files.isEmpty
                                ? (_kind == 'videos' ? 'Choose videos or zips of videos' : 'Choose images, label files or zips')
                                : 'Add more files'),
                            subtitle: Text(_files.isEmpty
                                ? (_kind == 'videos' ? 'mp4, mov, avi, mkv, webm or zip. Any size.' : 'jpg, png, txt or zip. Any size.')
                                : '${_files.length} ${_files.length == 1 ? 'file' : 'files'}, ${formatBytes(_filesSize)} in all'),
                            trailing: const Icon(Icons.folder_open_rounded),
                            onTap: _busy ? null : _pick,
                          ),
                        ]),
                      ),
              ),
              if (up != null) ...[
                const SizedBox(height: 16),
                ProgressBar(value: up.part, wavy: true),
                const SizedBox(height: 6),
                Row(children: [
                  Expanded(
                    child: Text(
                      [
                        up.retrying ? 'Connection lost. Trying again' : '${formatBytes(up.sent)} of ${formatBytes(up.total)}',
                        if (up.filesTotal > 1) 'file ${(up.filesDone + 1).clamp(1, up.filesTotal)} of ${up.filesTotal}',
                        if (!up.retrying && timeLeft(up).isNotEmpty) timeLeft(up),
                      ].join(', '),
                      style: tabular(tt.bodySmall!),
                    ),
                  ),
                  TextButton(onPressed: _stopUpload, child: const Text('Stop')),
                ]),
                Text('Keep the app open until the upload is done.', style: tt.bodySmall!.copyWith(color: cs.onSurfaceVariant)),
              ],
              ],
              if (_usesModel) ...[
                const SizedBox(height: 16),
                SwitchListTile(
                  contentPadding: EdgeInsets.zero,
                  value: _runModel,
                  onChanged: _busy ? null : (v) => setState(() => _runModel = v),
                  title: const Text('Run a model on the frames'),
                  subtitle: Text(_runModel
                      ? 'The model draws the first boxes. Annotators correct them.'
                      : 'No model runs. Frames come in with no boxes, and annotators draw every box. The import is faster.'),
                ),
              ],
              if (_needsModel) ...[
                const SizedBox(height: 16),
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
              ],
              if (_usesModel) ...[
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
              // Not when adding data: the batch has its class list already.
              if ((_kind == 'annotated' || !_needsModel) && !_adding) ...[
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
