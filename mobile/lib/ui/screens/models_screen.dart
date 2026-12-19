// YOLO models. Port of the webapp Models page: list, upload, turn on or off, rename,
// edit class names, delete. The model endpoints only accept form bodies, so edits are
// sent as form data (the webapp sends JSON there).

import 'package:file_picker/file_picker.dart';
import 'package:material_ui/material_ui.dart';

import '../../data/api.dart';
import '../../main.dart';
import '../theme.dart';
import '../widgets/brand.dart';
import '../widgets/page.dart';

class ModelsScreen extends StatefulWidget {
  const ModelsScreen({super.key});

  @override
  State<ModelsScreen> createState() => _ModelsScreenState();
}

class _ModelsScreenState extends State<ModelsScreen> with Loads {
  @override
  String get path => '/yolo-models/';

  Future<void> _upload() async {
    final ok = await showModalBottomSheet<bool>(
      context: context,
      isScrollControlled: true,
      useSafeArea: true,
      useRootNavigator: true, // covers the bottom bar
      builder: (_) => AppScope(state: AppScope.read(context), child: const GlassSheet(child: _UploadSheet())),
    );
    if (ok == true) load();
  }

  @override
  Widget build(BuildContext context) {
    final app = AppScope.of(context);
    final models = listOf(data);
    final active = models.where((m) => m.b('is_active')).length;
    return DrishtiPage(
      title: 'Models',
      subtitle: data == null ? 'YOLO models that draw the first boxes on new video batches.' : '$active of ${models.length} turned on',
      onRefresh: load,
      maxWidth: 900,
      fab: app.isAdmin
          ? FloatingActionButton.extended(heroTag: null, onPressed: _upload, icon: const Icon(Icons.upload_rounded), label: const Text('Upload model'))
          : null,
      slivers: [
        if (fromCache) const SliverToBoxAdapter(child: OfflineNote()),
        if (loading)
          loadingSliver()
        else if (error != null)
          messageSliver(Message.error(error!, onRetry: load))
        else if (models.isEmpty)
          messageSliver(const Message(icon: Icons.psychology_alt_rounded, title: 'No models yet', body: 'Upload a .pt or .onnx file.'))
        else
          SliverPadding(
            padding: const EdgeInsets.symmetric(horizontal: 16),
            sliver: SliverGrid.builder(
              gridDelegate: const SliverGridDelegateWithMaxCrossAxisExtent(
                  maxCrossAxisExtent: 440, mainAxisSpacing: 10, crossAxisSpacing: 10, mainAxisExtent: 216),
              itemCount: models.length,
              itemBuilder: (_, i) => _ModelCard(m: models[i], onChanged: load),
            ),
          ),
      ],
    );
  }
}

class _ModelCard extends StatelessWidget {
  final J m;
  final VoidCallback onChanged;
  const _ModelCard({required this.m, required this.onChanged});

  @override
  Widget build(BuildContext context) {
    final app = AppScope.of(context);
    final cs = Theme.of(context).colorScheme;
    final tt = Theme.of(context).textTheme;
    final on = m.b('is_active');
    final names = m.strs('class_names');
    final id = m.i('id');
    return AnimatedOpacity(
      opacity: on ? 1 : 0.72,
      duration: motion(context, Motion.effectsMs),
      child: Card(
        child: InkWell(
          onTap: app.isAdmin ? () => _details(context) : null,
          child: Padding(
            padding: const EdgeInsets.fromLTRB(16, 14, 8, 14),
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Row(children: [
                SizedBox.square(
                  dimension: 44,
                  child: CustomPaint(
                    painter: ShapeFill(on ? MaterialShapes.sunny : MaterialShapes.circle, on ? cs.primaryContainer : cs.surfaceContainerHighest),
                    child: Icon(Icons.psychology_rounded, color: on ? cs.onPrimaryContainer : cs.onSurfaceVariant),
                  ),
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    Text(m.s('name'), style: tt.titleMedium, maxLines: 1, overflow: TextOverflow.ellipsis),
                    Text('v${m.s('version')}, .${m.s('model_type')}, ${m.s('file_size_display')}',
                        style: tt.bodySmall!.copyWith(color: cs.onSurfaceVariant)),
                  ]),
                ),
                if (app.isAdmin)
                  Switch(
                    value: on,
                    onChanged: (_) async {
                      if (await act(context, () => app.req((a) => a.post('/yolo-models/$id/toggle_active/')),
                          done: on ? '${m.s('name')} turned off' : '${m.s('name')} turned on')) {
                        onChanged();
                      }
                    },
                  ),
              ]),
              const SizedBox(height: 12),
              Row(children: [
                Expanded(child: Text('${names.length} classes', style: tt.labelLarge)),
                // A classifier names one class per image and draws no boxes. It is used
                // for classification batches only.
                if (m.s('task') == 'classify')
                  StatusChip('Classifier', color: cs.tertiary)
                else
                  StatusChip('Detection', color: cs.primary),
              ]),
              const SizedBox(height: 6),
              Wrap(spacing: 6, runSpacing: 6, children: [
                for (final n in names.take(5)) StatusChip(n, color: cs.secondary),
                if (names.length > 5) StatusChip('+${names.length - 5} more', color: cs.outline),
              ]),
              const Spacer(),
              Row(children: [
                Expanded(
                  child: Text(
                    [if (m.ns('uploaded_by_name') != null) 'by ${m.s('uploaded_by_name')}', shortDate(m.s('created_at'))].join(', '),
                    style: tt.bodySmall!.copyWith(color: cs.onSurfaceVariant),
                  ),
                ),
                if (app.isAdmin)
                  PopupMenuButton<String>(
                    icon: const Icon(Icons.more_horiz_rounded),
                    onSelected: (v) => switch (v) {
                      'rename' => _rename(context),
                      'classes' => _details(context),
                      _ => _delete(context),
                    },
                    itemBuilder: (_) => [
                      const PopupMenuItem(value: 'rename', child: ListTile(leading: Icon(Icons.edit_rounded), title: Text('Rename'))),
                      const PopupMenuItem(value: 'classes', child: ListTile(leading: Icon(Icons.label_rounded), title: Text('Class names'))),
                      PopupMenuItem(
                        value: 'delete',
                        child: ListTile(leading: Icon(Icons.delete_rounded, color: cs.error), title: Text('Delete', style: TextStyle(color: cs.error))),
                      ),
                    ],
                  ),
              ]),
            ]),
          ),
        ),
      ),
    );
  }

  Future<void> _rename(BuildContext context) async {
    final app = AppScope.read(context);
    final n = await promptText(context, title: 'Rename model', label: 'Name', initial: m.s('name'));
    if (n == null || n == m.s('name') || !context.mounted) return;
    if (await act(context, () => app.req((a) => a.form('PATCH', '/yolo-models/${m.i('id')}/', {'name': n})), done: 'Model renamed')) onChanged();
  }

  Future<void> _details(BuildContext context) async {
    final app = AppScope.read(context);
    final t = await promptText(context,
        title: 'Class names',
        label: 'One per line, in class id order',
        initial: m.strs('class_names').join('\n'),
        body: '${m.s('description').isEmpty ? '' : '${m.s('description')}\n\n'}Line 1 is class 0. New video batches use these names.',
        maxLines: 10,
        allowEmpty: true);
    if (t == null || !context.mounted) return;
    if (await act(context, () => app.req((a) => a.form('POST', '/yolo-models/${m.i('id')}/update_class_names/', {'class_names': t})),
        done: 'Class names saved')) {
      onChanged();
    }
  }

  Future<void> _delete(BuildContext context) async {
    final app = AppScope.read(context);
    if (!await confirm(context, 'Delete ${m.s('name')} v${m.s('version')}?', 'The model file is removed from the server. Batches already made keep their boxes.',
        'Delete', danger: true)) {
      return;
    }
    if (!context.mounted) return;
    if (await act(context, () => app.req((a) => a.delete('/yolo-models/${m.i('id')}/')), done: 'Model deleted')) onChanged();
  }
}

class _UploadSheet extends StatefulWidget {
  const _UploadSheet();

  @override
  State<_UploadSheet> createState() => _UploadSheetState();
}

class _UploadSheetState extends State<_UploadSheet> {
  final _name = TextEditingController(), _version = TextEditingController(text: '1.0'), _desc = TextEditingController();
  final _classes = TextEditingController();
  String? _path, _file;
  double? _progress;

  Future<void> _pick() async {
    final r = await FilePicker.pickFiles(type: FileType.custom, allowedExtensions: ['pt', 'onnx']);
    if (r.isEmpty || r.first.path == null) return;
    setState(() {
      _path = r.first.path;
      _file = r.first.name;
      if (_name.text.isEmpty) _name.text = r.first.name.replaceAll(RegExp(r'\.(pt|onnx)$'), '');
    });
  }

  Future<void> _go() async {
    final app = AppScope.read(context);
    setState(() => _progress = 0);
    try {
      await app.req((a) => a.upload('/yolo-models/',
          fields: {
            'name': _name.text.trim(),
            'version': _version.text.trim().isEmpty ? '1.0' : _version.text.trim(),
            'description': _desc.text.trim(),
            'class_names': _classes.text,
          },
          fileField: 'file',
          filePath: _path!,
          onProgress: (p) {
            if (mounted) setState(() => _progress = p);
          }));
      app.showToast('Model uploaded');
      if (mounted) Navigator.pop(context, true);
    } catch (e) {
      app.showToast(errText(e), error: true);
      if (mounted) setState(() => _progress = null);
    }
  }

  @override
  Widget build(BuildContext context) {
    final tt = Theme.of(context).textTheme;
    final cs = Theme.of(context).colorScheme;
    final busy = _progress != null;
    return Padding(
      padding: EdgeInsets.only(bottom: MediaQuery.viewInsetsOf(context).bottom),
      child: SingleChildScrollView(
        padding: const EdgeInsets.fromLTRB(24, 0, 24, 24),
        child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Text('Upload model', style: tt.headlineSmall),
          const SizedBox(height: 16),
          Material(
            color: cs.surfaceContainerHigh,
            borderRadius: BorderRadius.circular(Corners.l),
            child: ListTile(
              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(Corners.l)),
              leading: const Icon(Icons.upload_file_rounded),
              title: Text(_file ?? 'Choose a .pt or .onnx file'),
              onTap: busy ? null : _pick,
            ),
          ),
          const SizedBox(height: 12),
          Row(children: [
            Expanded(flex: 3, child: TextField(controller: _name, enabled: !busy, onChanged: (_) => setState(() {}), decoration: const InputDecoration(labelText: 'Name'))),
            const SizedBox(width: 10),
            Expanded(child: TextField(controller: _version, enabled: !busy, decoration: const InputDecoration(labelText: 'Version'))),
          ]),
          const SizedBox(height: 12),
          TextField(controller: _desc, enabled: !busy, decoration: const InputDecoration(labelText: 'Description (optional)')),
          const SizedBox(height: 12),
          TextField(
            controller: _classes,
            enabled: !busy,
            minLines: 3,
            maxLines: 8,
            decoration: const InputDecoration(labelText: 'Class names, one per line', alignLabelWithHint: true),
          ),
          const SizedBox(height: 16),
          if (busy) ...[
            ProgressBar(value: _progress!, wavy: true),
            const SizedBox(height: 6),
            Text('Uploading ${(_progress! * 100).toStringAsFixed(0)}%', style: tt.bodySmall),
            const SizedBox(height: 12),
          ],
          FilledButton(
            onPressed: busy || _path == null || _name.text.trim().isEmpty ? null : _go,
            child: const Text('Upload'),
          ),
        ]),
      ),
    );
  }
}
