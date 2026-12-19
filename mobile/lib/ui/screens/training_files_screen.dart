// The files of a training run: weights, plots, results and the log. Images open in a
// zoom view and text files (csv, yaml, json, log, txt) open as text, both inside the app.
// The server wants the login token in a header for these files, and a browser link can
// not send one. So other files (like the .pt weights) can not be downloaded here. Use
// Add to Models on the run page, or the web app, for the weights.

import 'dart:convert';

import 'package:http/http.dart' as http;
import 'package:material_ui/material_ui.dart';

import '../../data/api.dart';
import '../../main.dart';
import '../../nav.dart';
import '../theme.dart';
import '../widgets/page.dart';
import '../widgets/training_parts.dart';

const _imageEnds = ['.png', '.jpg', '.jpeg'];
const _textEnds = ['.csv', '.yaml', '.yml', '.json', '.log', '.txt'];

/// The address of one file of a run. Each part of the path is encoded on its own.
String runFileUrl(Api api, int runId, String path) =>
    '${api.base}/training/runs/$runId/files/${path.split('/').map(Uri.encodeComponent).join('/')}';

class TrainingFilesScreen extends StatefulWidget {
  final int runId;
  final bool active;
  const TrainingFilesScreen({super.key, required this.runId, this.active = false});

  @override
  State<TrainingFilesScreen> createState() => _TrainingFilesScreenState();
}

class _TrainingFilesScreenState extends State<TrainingFilesScreen> with Loads {
  @override
  String get path => '/training/runs/${widget.runId}/files/';

  void _open(J f) {
    final p = f.s('path');
    final lower = p.toLowerCase();
    if (_imageEnds.any(lower.endsWith)) {
      push(TrainingImageScreen(runId: widget.runId, path: p));
    } else if (_textEnds.any(lower.endsWith) && f.i('size') < 3 * 1024 * 1024) {
      push(_TextFileScreen(runId: widget.runId, path: p));
    } else {
      AppScope.read(context).showToast('This file can not be opened on the phone. Download it from the web app.');
    }
  }

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    final files = listOf(data);
    return DrishtiPage(
      title: 'Files',
      subtitle: data == null ? null : '${files.length} files. Images and text files open here.',
      onRefresh: load,
      slivers: [
        if (fromCache) const SliverToBoxAdapter(child: OfflineNote()),
        if (loading)
          loadingSliver()
        else if (error != null)
          messageSliver(Message.error(error!, onRetry: load))
        else if (files.isEmpty)
          messageSliver(Message(
            icon: Icons.folder_off_rounded,
            title: 'No files yet',
            body: widget.active ? 'The trainer writes files while the run works.' : null,
          ))
        else
          SliverPadding(
            padding: const EdgeInsets.symmetric(horizontal: 16),
            sliver: SliverList.builder(
              itemCount: files.length,
              itemBuilder: (_, i) {
                final f = files[i];
                final lower = f.s('path').toLowerCase();
                final opens = _imageEnds.any(lower.endsWith) || _textEnds.any(lower.endsWith);
                return Padding(
                  padding: const EdgeInsets.only(bottom: 2),
                  child: Material(
                    color: cs.surfaceContainerLow,
                    borderRadius: groupRadius(i, files.length),
                    clipBehavior: Clip.antiAlias,
                    child: ListTile(
                      leading: Icon(
                        _imageEnds.any(lower.endsWith)
                            ? Icons.image_rounded
                            : lower.endsWith('.pt')
                                ? Icons.psychology_rounded
                                : _textEnds.any(lower.endsWith)
                                    ? Icons.description_rounded
                                    : Icons.insert_drive_file_rounded,
                        color: opens ? cs.primary : cs.onSurfaceVariant,
                      ),
                      title: Text(f.s('path'), maxLines: 2, overflow: TextOverflow.ellipsis),
                      subtitle: Text('${fmtBytes(f.i('size'))}, ${fmtDateTime(f.s('modified_at'))}'),
                      onTap: () => _open(f),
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

/// One image file of a run, loaded with the login header.
class RunFileImage extends StatelessWidget {
  final int runId;
  final String path;
  final int? decodeWidth;
  final BoxFit fit;
  const RunFileImage({super.key, required this.runId, required this.path, this.decodeWidth, this.fit = BoxFit.cover});

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    final api = AppScope.of(context).api;
    if (api == null) return ColoredBox(color: cs.surfaceContainerHighest);
    final dpr = MediaQuery.devicePixelRatioOf(context);
    return Image.network(
      runFileUrl(api, runId, path),
      headers: api.imageHeaders(null),
      fit: fit,
      cacheWidth: decodeWidth == null ? null : (decodeWidth! * dpr).round(),
      loadingBuilder: (_, child, p) => p == null ? child : ColoredBox(color: cs.surfaceContainerHighest, child: child),
      errorBuilder: (_, _, _) => ColoredBox(
        color: cs.surfaceContainerHighest,
        child: Center(child: Icon(Icons.broken_image_rounded, color: cs.onSurfaceVariant)),
      ),
    );
  }
}

/// One plot or image of a run, full width, with pinch to zoom.
class TrainingImageScreen extends StatelessWidget {
  final int runId;
  final String path;
  const TrainingImageScreen({super.key, required this.runId, required this.path});

  @override
  Widget build(BuildContext context) => DrishtiPage(
        title: path.split('/').last,
        subtitle: 'Pinch to zoom.',
        slivers: [
          SliverToBoxAdapter(
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: 16),
              child: ClipRRect(
                borderRadius: BorderRadius.circular(Corners.l),
                child: InteractiveViewer(
                  maxScale: 6,
                  child: RunFileImage(runId: runId, path: path, fit: BoxFit.contain),
                ),
              ),
            ),
          ),
        ],
      );
}

/// A small text file of a run (results.csv, args.yaml and so on).
class _TextFileScreen extends StatefulWidget {
  final int runId;
  final String path;
  const _TextFileScreen({required this.runId, required this.path});

  @override
  State<_TextFileScreen> createState() => _TextFileScreenState();
}

class _TextFileScreenState extends State<_TextFileScreen> {
  String? _text;
  Object? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    final api = AppScope.read(context).api;
    if (api == null) return;
    setState(() => _error = null);
    try {
      final r = await http
          .get(Uri.parse(runFileUrl(api, widget.runId, widget.path)), headers: api.imageHeaders(null))
          .timeout(const Duration(seconds: 30));
      if (r.statusCode >= 400) throw HttpError(r.statusCode, 'the file could not be read');
      if (mounted) setState(() => _text = utf8.decode(r.bodyBytes, allowMalformed: true));
    } catch (e) {
      if (mounted) setState(() => _error = e);
    }
  }

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    final tt = Theme.of(context).textTheme;
    return DrishtiPage(
      title: widget.path.split('/').last,
      onRefresh: _load,
      slivers: [
        if (_error != null)
          messageSliver(Message(icon: Icons.error_outline_rounded, title: 'Could not open this file', body: errText(_error!), onRetry: _load))
        else if (_text == null)
          loadingSliver()
        else
          SliverToBoxAdapter(
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: 16),
              child: Container(
                padding: const EdgeInsets.all(12),
                decoration: BoxDecoration(color: cs.surfaceContainerHighest, borderRadius: BorderRadius.circular(Corners.m)),
                child: SingleChildScrollView(
                  scrollDirection: Axis.horizontal,
                  child: SelectableText(_text!, style: tt.bodySmall!.copyWith(fontFamily: 'monospace', fontSize: 11)),
                ),
              ),
            ),
          ),
      ],
    );
  }
}
