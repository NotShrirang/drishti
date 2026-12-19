// AI admin settings of one batch: what it does (Off, Test run, Live) and the labelling
// rules it reads. Port of the batch row of the webapp's AI admin settings
// (frontend/src/components/aiadmin/ProjectSettings.jsx).
//   GET   /ai-admin/status/          every detection project with its batches, mode and rules
//   PATCH /ai-admin/batches/{id}/    {mode, rules}, both optional
//   PATCH /ai-admin/projects/{id}/   {resume: true} after the guardrail paused the project

import 'package:material_ui/material_ui.dart';

import '../../data/api.dart';
import '../../main.dart';
import '../theme.dart';
import '../widgets/brand.dart';
import '../widgets/nav_bar.dart';
import '../widgets/page.dart';

/// The judge reads this many characters of the rules. The server saves no more.
const _rulesMax = 3000;

const _modes = [
  ('off', 'Off', 'The AI admin does not look at these images.', Icons.power_settings_new_rounded),
  ('shadow', 'Test run', 'It checks images and shows you its results. It changes nothing.', Icons.science_rounded),
  ('live', 'Live', 'It verifies and flags images by itself.', Icons.bolt_rounded),
];

class BatchAIScreen extends StatefulWidget {
  final int batchId;
  final String batchName;

  /// The class names of the batch, for "one line per class" in the rules.
  final List<String> classNames;
  const BatchAIScreen({super.key, required this.batchId, required this.batchName, this.classNames = const []});

  @override
  State<BatchAIScreen> createState() => _BatchAIScreenState();
}

class _BatchAIScreenState extends State<BatchAIScreen> {
  J? _batch, _project, _status;
  Object? _error;
  bool _loaded = false;
  final _rules = TextEditingController();
  String _savedRules = '';
  bool _busy = false;

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _rules.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    try {
      final s = J.of(await AppScope.read(context).req((a) => a.get('/ai-admin/status/')));
      J? batch, project;
      for (final p in s.l('projects')) {
        for (final b in p.l('batches')) {
          if (b.i('id') == widget.batchId) {
            batch = b;
            project = p;
          }
        }
      }
      if (!mounted) return;
      setState(() {
        _status = s;
        _batch = batch;
        _project = project;
        _error = null;
        _loaded = true;
        // Keep what the user is typing. Only fill the box when nothing was changed.
        if (_rules.text == _savedRules) _rules.text = batch?.s('rules') ?? '';
        _savedRules = batch?.s('rules') ?? '';
      });
    } catch (e) {
      if (mounted) {
        setState(() {
          _error = e;
          _loaded = true;
        });
      }
    }
  }

  Future<void> _send(Map<String, dynamic> body, String done) async {
    final app = AppScope.read(context);
    setState(() => _busy = true);
    final ok = await act(context, () => app.req((a) => a.patch('/ai-admin/batches/${widget.batchId}/', body)), done: done);
    if (!mounted) return;
    setState(() => _busy = false);
    if (ok) await _load();
  }

  Future<void> _pickMode(String mode) async {
    if (mode == _batch?.s('mode')) return;
    if (mode == 'live' &&
        !await confirm(
          context,
          'Go live on ${widget.batchName}?',
          'The AI admin will verify and flag the annotated images of this batch by itself. Annotators get its flags like '
              'flags from a person. Do a test run first and look at the results. You can revert its changes later on the web.',
          'Go live',
        )) {
      return;
    }
    if (!mounted) return;
    final label = _modes.firstWhere((m) => m.$1 == mode).$2;
    await _send({'mode': mode}, 'AI admin: $label');
  }

  Future<void> _resume() async {
    final app = AppScope.read(context);
    final id = _project?.i('id');
    if (id == null) return;
    setState(() => _busy = true);
    final ok = await act(context, () => app.req((a) => a.patch('/ai-admin/projects/$id/', {'resume': true})), done: 'AI admin resumed');
    if (!mounted) return;
    setState(() => _busy = false);
    if (ok) await _load();
  }

  /// Add one line per class that is not in the rules yet, so each class gets its own rule.
  void _addClassLines() {
    final text = _rules.text;
    final lower = text.toLowerCase();
    final missing = widget.classNames.where((c) => !lower.contains('${c.toLowerCase()}:')).toList();
    if (missing.isEmpty) {
      AppScope.read(context).showToast('Every class has a line already.');
      return;
    }
    final add = missing.map((c) => '$c: ').join('\n');
    setState(() => _rules.text = text.trim().isEmpty ? add : '${text.trimRight()}\n$add');
  }

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    final tt = Theme.of(context).textTheme;
    final b = _batch, p = _project;
    final mode = b?.s('mode') ?? 'off';
    final changed = _rules.text != _savedRules;
    final projectRules = (p?.s('rules') ?? '').trim().isNotEmpty;
    final worker = _status?.o('worker');

    return DrishtiPage(
      title: 'AI admin',
      section: Section.batches,
      subtitle: 'What the AI admin does in ${widget.batchName}.',
      onRefresh: _load,
      fab: b == null
          ? null
          : FloatingActionButton.extended(
              heroTag: null,
              onPressed: _busy || !changed ? null : () => _send({'rules': _rules.text}, 'Rules saved'),
              icon: _busy ? const ExpressiveLoader(size: 28) : const Icon(Icons.save_rounded),
              label: const Text('Save rules'),
            ),
      slivers: [
        if (!_loaded)
          loadingSliver()
        else if (_error != null)
          messageSliver(Message.error(_error!, onRetry: _load))
        else if (b == null)
          messageSliver(const Message(
            icon: Icons.smart_toy_outlined,
            title: 'Not for this batch',
            body: 'The AI admin checks detection batches only.',
          ))
        else ...[
          if (worker != null && !worker.b('alive'))
            SliverToBoxAdapter(child: _Note(color: cs.errorContainer, onColor: cs.onErrorContainer, icon: Icons.error_rounded,
                text: 'The AI admin worker is not running. Nothing is checked until it runs again.')),
          if ((p?.s('paused') ?? '').isNotEmpty)
            SliverToBoxAdapter(
              child: _Note(
                color: cs.errorContainer,
                onColor: cs.onErrorContainer,
                icon: Icons.pause_circle_rounded,
                text: 'Paused for the whole project: ${p!.s('paused')}',
                action: TextButton(onPressed: _busy ? null : _resume, child: const Text('Resume')),
              ),
            ),
          SliverToBoxAdapter(
            child: RadioGroup<String>(
              groupValue: mode,
              onChanged: (v) {
                if (!_busy && v != null) _pickMode(v);
              },
              child: Grouped(children: [
                for (final (k, l, d, i) in _modes)
                  RadioListTile<String>(
                    value: k,
                    enabled: !_busy,
                    secondary: Icon(i, color: k == mode ? (k == 'live' ? cs.verified : cs.primary) : cs.onSurfaceVariant),
                    title: Text(l),
                    subtitle: Text(d),
                  ),
              ]),
            ),
          ),
          SliverToBoxAdapter(
            child: Padding(
              padding: const EdgeInsets.fromLTRB(24, 10, 24, 0),
              child: Text(
                [
                  '${groupDigits(b.i('images'))} images in this batch',
                  if (mode != 'off' && b.has('waiting')) '${groupDigits(b.i('waiting'))} wait to be checked',
                ].join(', '),
                style: tabular(tt.bodySmall!.copyWith(color: cs.onSurfaceVariant)),
              ),
            ),
          ),
          SliverToBoxAdapter(
            child: SectionTitle(
              'Labelling rules',
              trailing: widget.classNames.isEmpty
                  ? null
                  : TextButton.icon(onPressed: _addClassLines, icon: const Icon(Icons.playlist_add_rounded), label: const Text('A line per class')),
            ),
          ),
          SliverToBoxAdapter(
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: 16),
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text(
                  projectRules
                      ? 'The rules of this batch. Leave it empty to use the rules of the project.'
                      : 'The rules of this batch: its classes and how they are labelled. Plain text. Write one line per class.',
                  style: tt.bodySmall!.copyWith(color: cs.onSurfaceVariant),
                ),
                const SizedBox(height: 10),
                TextField(
                  controller: _rules,
                  enabled: !_busy,
                  minLines: 6,
                  maxLines: 16,
                  maxLength: _rulesMax,
                  onChanged: (_) => setState(() {}),
                  style: tt.bodyMedium!.copyWith(fontFamily: 'monospace'),
                  decoration: const InputDecoration(
                    hintText: 'pothole: a hole with a clear edge and depth. Not: a flat dark stain.',
                    alignLabelWithHint: true,
                  ),
                ),
                if (projectRules) ...[
                  const SizedBox(height: 12),
                  Text('Rules of the project', style: tt.titleSmall),
                  const SizedBox(height: 4),
                  Container(
                    width: double.infinity,
                    padding: const EdgeInsets.all(12),
                    decoration: BoxDecoration(color: cs.surfaceContainerHigh, borderRadius: BorderRadius.circular(Corners.m)),
                    child: Text(p!.s('rules'), style: tt.bodySmall!.copyWith(fontFamily: 'monospace')),
                  ),
                ],
              ]),
            ),
          ),
        ],
      ],
    );
  }
}

class _Note extends StatelessWidget {
  final Color color, onColor;
  final IconData icon;
  final String text;
  final Widget? action;
  const _Note({required this.color, required this.onColor, required this.icon, required this.text, this.action});

  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.fromLTRB(16, 0, 16, 12),
        child: Container(
          padding: const EdgeInsets.fromLTRB(16, 12, 8, 12),
          decoration: BoxDecoration(color: color, borderRadius: BorderRadius.circular(Corners.l)),
          child: Row(children: [
            Icon(icon, color: onColor),
            const SizedBox(width: 12),
            Expanded(child: Text(text, style: Theme.of(context).textTheme.bodyMedium!.copyWith(color: onColor))),
            ?action,
          ]),
        ),
      );
}
