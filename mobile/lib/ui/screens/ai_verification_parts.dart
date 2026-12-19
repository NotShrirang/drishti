// Parts of the AI Verification screen: the image with coloured boxes, the settings
// sheet (Off, Test run or Live per project and batch, and the labelling rules), and
// the sheet that counts first and then runs: Check again, Undo AI changes, and
// Apply all verified. Port of the web parts in components/aiadmin/.

import 'package:material_ui/material_ui.dart';

import '../../data/api.dart';
import '../../main.dart';
import '../theme.dart';
import '../widgets/page.dart';
import 'ai_sheet.dart';

// ---------------------------------------------------------------------------
// Words and colours
// ---------------------------------------------------------------------------

/// The three modes of the AI admin. The server calls a test run "shadow".
const aiModes = [
  ('off', 'Off', 'The AI admin does not look at these images.'),
  ('shadow', 'Test run', 'It checks images and shows you its results. It changes nothing.'),
  ('live', 'Live', 'It verifies and flags images by itself.'),
];

String aiModeWord(String mode) => switch (mode) {
      'shadow' => 'Test run',
      'live' => 'Live',
      'mixed' => 'Mixed',
      _ => 'Off',
    };

const _purple = Color(0xFFA855F7), _sky = Color(0xFF0EA5E9), _grey = Color(0xFF94A3B8);

/// The words and colour of a decision. A verdict copied from a similar frame has its own look.
(String, Color) aiVerdictLook(String verdict, String source) {
  if (source == 'similarity') {
    return verdict == 'verified' ? ('Verified by similarity', _sky) : ('Flagged by similarity', aiWrong);
  }
  return switch (verdict) {
    'verified' => ('Verified', aiGood),
    'flagged' => ('Flagged', aiWrong),
    'unsure' => ('Recheck', aiUnsure),
    'needs_human' => ('Needs a human', _purple),
    _ => ('Not checked', _grey),
  };
}

/// The words for the tag the AI admin left on an image.
String? aiTagWord(String tag) => switch (tag) {
      'flagged' => 'Flagged by AI',
      'verified' => 'Verified by AI',
      'fixed' => 'Fixed by AI',
      'disputed' => 'Disputed',
      _ => null,
    };

// ---------------------------------------------------------------------------
// The image with its boxes
// ---------------------------------------------------------------------------

/// One box to draw. [corners] are x1, y1, x2, y2 as parts of the image (0 to 1).
/// [state] is good, wrong, unsure, or empty when the AI admin has no result for it.
class AIBox {
  final List<double> corners;
  final String state;
  const AIBox(this.corners, this.state);

  factory AIBox.of(J j) => AIBox(
        (j['corners'] is List ? j['corners'] as List : const []).map((v) => v is num ? v.toDouble() : 0.0).toList(),
        // An ignored result counts as correct, like on the web. A box the judge was not
        // sure about can come with no state, only its verdict: it shows yellow.
        j.b('ignored') ? 'good' : (j.s('state').isEmpty && j.s('verdict') == 'unsure' ? 'unsure' : j.s('state')),
      );
}

/// Draws boxes over an image. [shown] is how far the colours have come in: box i turns
/// from grey to its colour while [shown] goes from i to i + 1.
class AIBoxPainter extends CustomPainter {
  final List<AIBox> boxes;
  final double shown;
  final Size image;
  AIBoxPainter(this.boxes, this.shown, this.image);

  @override
  void paint(Canvas canvas, Size size) {
    for (var i = 0; i < boxes.length; i++) {
      final b = boxes[i];
      if (b.corners.length < 4) continue;
      var c = b.corners;
      // Old rows can hold pixels instead of parts of the image.
      if (c.any((v) => v > 1.5) && image.width > 0 && image.height > 0) {
        c = [c[0] / image.width, c[1] / image.height, c[2] / image.width, c[3] / image.height];
      }
      final rect = Rect.fromLTRB(c[0] * size.width, c[1] * size.height, c[2] * size.width, c[3] * size.height);
      final t = (shown - i).clamp(0.0, 1.0);
      final target = aiStateColor(b.state) ?? aiNone;
      final color = Color.lerp(aiNone, target, t)!;
      // A short bump in width while the colour comes in, so the eye finds the box.
      final bump = b.state.isEmpty ? 0.0 : 4 * t * (1 - t);
      if (t > 0 && b.state.isNotEmpty) {
        canvas.drawRect(rect, Paint()..color = target.withValues(alpha: 0.16 * t));
      }
      canvas.drawRect(
        rect,
        Paint()
          ..style = PaintingStyle.stroke
          ..strokeWidth = 2 + bump * 2
          ..color = color,
      );
    }
  }

  @override
  bool shouldRepaint(AIBoxPainter o) => o.shown != shown || o.boxes != boxes;
}

/// An image from the server with its boxes on top, at the image's own shape.
class AIBoxesImage extends StatelessWidget {
  final int imageId;
  final String? url;
  final double width, height;
  final List<AIBox> boxes;
  final double shown;
  const AIBoxesImage({
    super.key,
    required this.imageId,
    required this.url,
    required this.width,
    required this.height,
    required this.boxes,
    required this.shown,
  });

  @override
  Widget build(BuildContext context) {
    final ratio = width > 0 && height > 0 ? width / height : 16 / 9;
    return AspectRatio(
      aspectRatio: ratio,
      child: Stack(fit: StackFit.expand, children: [
        NetImage(imageId: imageId, presigned: url, decodeWidth: 720, fit: BoxFit.fill),
        CustomPaint(painter: AIBoxPainter(boxes, shown, Size(width, height))),
      ]),
    );
  }
}

/// A small dot with a number, for the box counts of a result.
class AITally extends StatelessWidget {
  final int good, wrong, unsure;
  const AITally({super.key, required this.good, required this.wrong, required this.unsure});

  @override
  Widget build(BuildContext context) {
    final tt = Theme.of(context).textTheme;
    Widget one(int n, Color c, String what) => Semantics(
          label: '$n $what',
          excludeSemantics: true,
          child: Row(mainAxisSize: MainAxisSize.min, children: [
            Container(width: 10, height: 10, decoration: BoxDecoration(color: c, borderRadius: BorderRadius.circular(3))),
            const SizedBox(width: 4),
            Text('$n', style: tabular(tt.labelMedium!)),
          ]),
        );
    return Wrap(spacing: 10, children: [
      one(good, aiGood, 'correct'),
      one(wrong, aiWrong, 'wrong'),
      one(unsure, aiUnsure, 'not sure'),
    ]);
  }
}

// ---------------------------------------------------------------------------
// Settings: modes and rules
// ---------------------------------------------------------------------------

/// Open the settings sheet. [onStatus] gets the new status after every change.
Future<void> showAISettings(BuildContext context, J status, ValueChanged<J> onStatus) {
  final app = AppScope.read(context);
  return showModalBottomSheet<void>(
    context: context,
    isScrollControlled: true,
    useSafeArea: true,
    useRootNavigator: true, // covers the bottom bar
    builder: (_) => AppScope(state: app, child: GlassSheet(child: _SettingsSheet(status: status, onStatus: onStatus))),
  );
}

class _SettingsSheet extends StatefulWidget {
  final J status;
  final ValueChanged<J> onStatus;
  const _SettingsSheet({required this.status, required this.onStatus});

  @override
  State<_SettingsSheet> createState() => _SettingsSheetState();
}

class _SettingsSheetState extends State<_SettingsSheet> {
  late J _status = widget.status;

  /// The project or batch being saved, as "p12" or "b40". Its buttons wait.
  String? _busy;

  Future<void> _save(String key, String path, Map<String, Object?> body, {String? done}) async {
    final app = AppScope.read(context);
    setState(() => _busy = key);
    try {
      await app.req((a) => a.patch(path, body));
      final fresh = J.of(await app.req((a) => a.get('/ai-admin/status/')));
      if (!mounted) return;
      setState(() => _status = fresh);
      widget.onStatus(fresh);
      if (done != null) app.showToast(done);
    } catch (e) {
      app.showToast(errText(e), error: true);
    } finally {
      if (mounted) setState(() => _busy = null);
    }
  }

  Future<void> _pickMode(String key, String path, String name, String mode, {required bool whole}) async {
    if (mode == 'live') {
      final ok = await confirm(
        context,
        'Go live on $name?',
        'The AI admin will verify and flag the annotated images of ${whole ? 'every batch of this project' : 'this batch'} by itself. '
            'Annotators get its flags like flags from a person. Do a test run first and look at the results. '
            'You can undo its changes later with "Undo AI changes".',
        'Go live',
      );
      if (!ok) return;
    }
    await _save(key, path, {'mode': mode}, done: '$name: ${aiModeWord(mode)}');
  }

  Future<void> _editRules(String key, String path, String name, String saved, String hint) async {
    final text = await promptText(
      context,
      title: 'Rules for $name',
      label: 'Labelling rules',
      initial: saved,
      body: '$hint The judge reads up to 3000 characters.',
      maxLines: 10,
      allowEmpty: true,
    );
    if (text == null || text == saved.trim()) return;
    await _save(key, path, {'rules': text.length > 3000 ? text.substring(0, 3000) : text}, done: 'Rules saved');
  }

  @override
  Widget build(BuildContext context) {
    final tt = Theme.of(context).textTheme;
    final cs = Theme.of(context).colorScheme;
    final projects = _status.l('projects');
    return ConstrainedBox(
      constraints: BoxConstraints(maxHeight: MediaQuery.sizeOf(context).height * 0.88),
      child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(24, 0, 24, 4),
          child: Text('Projects and batches', style: tt.headlineSmall),
        ),
        Padding(
          padding: const EdgeInsets.fromLTRB(24, 0, 24, 12),
          child: Text(
            'Choose where the AI admin works. Test run only shows results. Live verifies and flags by itself.',
            style: tt.bodyMedium!.copyWith(color: cs.onSurfaceVariant),
          ),
        ),
        if (projects.isEmpty)
          const Padding(padding: EdgeInsets.all(24), child: Text('There is no detection project yet.'))
        else
          Flexible(
            child: ListView(shrinkWrap: true, padding: const EdgeInsets.fromLTRB(16, 0, 16, 24), children: [
              for (var i = 0; i < projects.length; i++)
                Padding(
                  padding: const EdgeInsets.only(bottom: 2),
                  child: Material(
                    color: cs.surfaceContainerHigh,
                    borderRadius: groupRadius(i, projects.length),
                    clipBehavior: Clip.antiAlias,
                    child: _project(projects[i]),
                  ),
                ),
            ]),
          ),
      ]),
    );
  }

  Widget _project(J p) {
    final cs = Theme.of(context).colorScheme;
    final tt = Theme.of(context).textTheme;
    final batches = p.l('batches');
    final on = batches.where((b) => b.s('mode') != 'off').length;
    final key = 'p${p.i('id')}';
    final path = '/ai-admin/projects/${p.i('id')}/';
    var does = 'Off in every batch.';
    if (batches.isEmpty) {
      does = 'No batch yet.';
    } else if (on > 0) {
      does = 'On in $on of ${batches.length} ${batches.length == 1 ? 'batch' : 'batches'}.';
      if (p.has('waiting')) does += ' ${p.i('waiting')} images wait.';
    }
    return ExpansionTile(
      initiallyExpanded: on > 0,
      shape: const Border(),
      collapsedShape: const Border(),
      title: Text(p.s('name'), style: tt.titleMedium),
      subtitle: Text(does),
      childrenPadding: const EdgeInsets.fromLTRB(16, 0, 16, 12),
      expandedCrossAxisAlignment: CrossAxisAlignment.start,
      children: [
        if (p.s('paused').isNotEmpty)
          Container(
            margin: const EdgeInsets.only(bottom: 10),
            padding: const EdgeInsets.fromLTRB(14, 8, 8, 8),
            decoration: BoxDecoration(color: cs.errorContainer, borderRadius: BorderRadius.circular(Corners.l)),
            child: Row(children: [
              Icon(Icons.pause_circle_rounded, color: cs.onErrorContainer),
              const SizedBox(width: 10),
              Expanded(child: Text(p.s('paused'), style: tt.bodyMedium!.copyWith(color: cs.onErrorContainer))),
              TextButton(onPressed: _busy == key ? null : () => _save(key, path, {'resume': true}, done: 'Resumed'), child: const Text('Resume')),
            ]),
          ),
        if (batches.length > 1) ...[
          Text('All batches', style: tt.labelLarge!.copyWith(color: cs.onSurfaceVariant)),
          const SizedBox(height: 6),
          _ModeButtons(
            value: p.s('mode'),
            busy: _busy == key,
            onPick: (m) => _pickMode(key, path, p.s('name'), m, whole: true),
          ),
          const SizedBox(height: 4),
        ],
        TextButton.icon(
          onPressed: _busy == key
              ? null
              : () => _editRules(key, path, p.s('name'), p.s('rules'),
                  'Used for every batch of this project that has no rules of its own. You can leave it empty.'),
          icon: const Icon(Icons.rule_rounded),
          label: Text(p.s('rules').isEmpty ? 'Add rules for batches without own rules' : 'Rules for batches without own rules'),
        ),
        for (final b in batches) _batch(b, hasProjectRules: p.s('rules').isNotEmpty),
      ],
    );
  }

  Widget _batch(J b, {required bool hasProjectRules}) {
    final cs = Theme.of(context).colorScheme;
    final tt = Theme.of(context).textTheme;
    final key = 'b${b.i('id')}';
    final path = '/ai-admin/batches/${b.i('id')}/';
    final info = [
      '${b.i('images')} images',
      if (b.s('mode') != 'off' && b.has('waiting')) '${b.i('waiting')} wait',
      if (b.s('rules').isNotEmpty) 'own rules',
    ].join(', ');
    return Container(
      margin: const EdgeInsets.only(top: 8),
      padding: const EdgeInsets.fromLTRB(14, 10, 8, 8),
      decoration: BoxDecoration(color: cs.surfaceContainerLow, borderRadius: BorderRadius.circular(Corners.l)),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Row(children: [
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(b.s('name'), style: tt.titleSmall, maxLines: 2, overflow: TextOverflow.ellipsis),
              Text(info, style: tt.bodySmall!.copyWith(color: cs.onSurfaceVariant)),
            ]),
          ),
          IconButton(
            tooltip: 'Rules of this batch',
            onPressed: _busy == key
                ? null
                : () => _editRules(
                    key,
                    path,
                    b.s('name'),
                    b.s('rules'),
                    hasProjectRules
                        ? 'The labelling rules of this batch. Leave it empty to use the rules of the project.'
                        : 'The labelling rules of this batch: its classes and how they are labelled. Plain text.'),
            icon: Icon(b.s('rules').isEmpty ? Icons.note_add_outlined : Icons.sticky_note_2_rounded),
          ),
        ]),
        const SizedBox(height: 6),
        _ModeButtons(
          value: b.s('mode'),
          busy: _busy == key,
          onPick: (m) => _pickMode(key, path, b.s('name'), m, whole: false),
        ),
      ]),
    );
  }
}

/// Off, Test run, Live. A "mixed" value lights no button.
class _ModeButtons extends StatelessWidget {
  final String value;
  final bool busy;
  final ValueChanged<String> onPick;
  const _ModeButtons({required this.value, required this.busy, required this.onPick});

  @override
  Widget build(BuildContext context) => SizedBox(
        width: double.infinity,
        child: SegmentedButton<String>(
          segments: [
            for (final (v, label, does) in aiModes) ButtonSegment(value: v, label: Text(label), tooltip: does),
          ],
          selected: {if (aiModes.any((m) => m.$1 == value)) value},
          emptySelectionAllowed: true,
          showSelectedIcon: false,
          onSelectionChanged: busy
              ? null
              : (s) {
                  if (s.isNotEmpty && s.first != value) onPick(s.first);
                },
        ),
      );
}

// ---------------------------------------------------------------------------
// Count first, then run: Check again, Undo AI changes, Apply all verified
// ---------------------------------------------------------------------------

enum AIJob { recheck, undo, applyVerified }

/// Open the sheet for [job]. [onDone] runs after the real run (not after the count).
Future<void> showAIJob(BuildContext context, AIJob job, List<J> projects, VoidCallback onDone) {
  final app = AppScope.read(context);
  return showModalBottomSheet<void>(
    context: context,
    isScrollControlled: true,
    useSafeArea: true,
    useRootNavigator: true,
    builder: (_) => AppScope(state: app, child: GlassSheet(child: _JobSheet(job: job, projects: projects, onDone: onDone))),
  );
}

class _JobSheet extends StatefulWidget {
  final AIJob job;
  final List<J> projects;
  final VoidCallback onDone;
  const _JobSheet({required this.job, required this.projects, required this.onDone});

  @override
  State<_JobSheet> createState() => _JobSheetState();
}

class _JobSheetState extends State<_JobSheet> {
  late int? _project = widget.projects.length == 1 ? widget.projects.first.i('id') : null;
  int? _batch;
  DateTimeRange? _range;
  int? _count;
  J? _result;
  bool _busy = false;

  String get _path => switch (widget.job) {
        AIJob.recheck => '/ai-admin/recheck/',
        AIJob.undo => '/ai-admin/undo/',
        AIJob.applyVerified => '/ai-admin/apply-verified/',
      };

  String get _title => switch (widget.job) {
        AIJob.recheck => 'Check images again',
        AIJob.undo => 'Undo AI changes',
        AIJob.applyVerified => 'Apply all verified results',
      };

  String get _intro => switch (widget.job) {
        AIJob.recheck => 'The AI admin forgets its results for these images and checks them again from the start. '
            'If it verified or flagged images while live, those images are put back first. '
            'Images that a person reviewed are left alone.',
        AIJob.undo => 'Every image the AI admin verified or flagged goes back to how it was before. '
            'Images that a person changed since are left alone. It keeps working on other images, '
            'so set the batch to Off or Test run first if it should stop.',
        AIJob.applyVerified => 'Every image the AI admin called verified in a test run gets verified, under the name AI Admin. '
            'Images that a person reviewed or changed since are left alone. You can take this back with "Undo AI changes".',
      };

  String _images(int n) => '$n ${n == 1 ? 'image' : 'images'}';

  String get _runLabel => switch (widget.job) {
        AIJob.recheck => 'Check ${_images(_count!)} again',
        AIJob.undo => 'Undo ${_images(_count!)}',
        AIJob.applyVerified => 'Verify ${_images(_count!)}',
      };

  String get _countText => _count == 0
      ? switch (widget.job) {
          AIJob.recheck => 'The AI admin has no result here that can be checked again.',
          AIJob.undo => 'The AI admin changed no image here. Test runs change nothing, so there is nothing to undo for them.',
          AIJob.applyVerified => 'There is no verified result to apply here.',
        }
      : switch (widget.job) {
          AIJob.recheck => '${_images(_count!)} will be checked again.',
          AIJob.undo => 'The AI admin changed ${_images(_count!)} here.',
          AIJob.applyVerified => '${_images(_count!)} will be verified.',
        };

  String get _doneText {
    final r = _result!;
    final skipped = r.i('skipped');
    return switch (widget.job) {
      AIJob.recheck => 'Done. ${_images(r.i('images'))} wait to be checked again'
          '${skipped > 0 ? '. $skipped left alone because a person changed them' : ''}. '
          '${r.s('mode') == 'off' ? 'The AI admin is Off here. Set the batch to Test run or Live to start.' : 'The AI admin starts by itself when the judge model is on.'}',
      AIJob.undo => 'Done. ${_images(r.i('undone'))} put back'
          '${skipped > 0 ? ', $skipped skipped because a person changed them since' : ''}.',
      AIJob.applyVerified => 'Done. ${_images(r.i('images'))} verified'
          '${skipped > 0 ? ', $skipped left alone because they changed' : ''}.',
    };
  }

  Map<String, Object?> _body(bool dryRun) => {
        'project': _project,
        if (_batch != null) 'batch': _batch,
        if (widget.job == AIJob.undo && _range != null) ...{
          'from': _range!.start.toUtc().toIso8601String(),
          'to': DateTime(_range!.end.year, _range!.end.month, _range!.end.day, 23, 59, 59).toUtc().toIso8601String(),
        },
        'dry_run': dryRun,
      };

  Future<void> _run(bool dryRun) async {
    final app = AppScope.read(context);
    setState(() => _busy = true);
    try {
      final d = J.of(await app.req((a) => a.post(_path, _body(dryRun))));
      if (!mounted) return;
      setState(() {
        if (dryRun) {
          _count = widget.job == AIJob.undo ? d.i('would_undo') : d.i('images');
        } else {
          _result = d;
        }
      });
      if (!dryRun) widget.onDone();
    } catch (e) {
      app.showToast(errText(e), error: true);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _pickRange() async {
    final now = DateTime.now();
    final r = await showDateRangePicker(
      context: context,
      firstDate: DateTime(now.year - 2),
      lastDate: now,
      initialDateRange: _range,
    );
    if (r != null) {
      setState(() {
        _range = r;
        _count = null;
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final tt = Theme.of(context).textTheme;
    final cs = Theme.of(context).colorScheme;
    final project = widget.projects.where((p) => p.i('id') == _project).firstOrNull;
    final batches = project?.l('batches') ?? const <J>[];
    final locked = _busy || _result != null;
    String day(DateTime t) => shortDate(t.toIso8601String());
    return Padding(
      padding: EdgeInsets.only(bottom: MediaQuery.viewInsetsOf(context).bottom),
      child: SingleChildScrollView(
        padding: const EdgeInsets.fromLTRB(24, 0, 24, 24),
        child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Text(_title, style: tt.headlineSmall),
          const SizedBox(height: 8),
          Text(_intro, style: tt.bodyMedium!.copyWith(color: cs.onSurfaceVariant)),
          const SizedBox(height: 16),
          DropdownMenu<int>(
            expandedInsets: EdgeInsets.zero,
            enabled: !locked,
            label: const Text('Project'),
            initialSelection: _project,
            leadingIcon: const Icon(Icons.folder_rounded),
            onSelected: (v) => setState(() {
              _project = v;
              _batch = null;
              _count = null;
            }),
            dropdownMenuEntries: [
              for (final p in widget.projects) DropdownMenuEntry(value: p.i('id'), label: p.s('name')),
            ],
          ),
          const SizedBox(height: 12),
          DropdownMenu<int>(
            key: ValueKey('batches$_project'),
            expandedInsets: EdgeInsets.zero,
            enabled: !locked && project != null,
            label: const Text('Batch'),
            initialSelection: _batch ?? 0,
            leadingIcon: const Icon(Icons.inventory_2_rounded),
            onSelected: (v) => setState(() {
              _batch = v == 0 ? null : v;
              _count = null;
            }),
            dropdownMenuEntries: [
              const DropdownMenuEntry(value: 0, label: 'All batches'),
              for (final b in batches) DropdownMenuEntry(value: b.i('id'), label: b.s('name')),
            ],
          ),
          if (widget.job == AIJob.undo) ...[
            const SizedBox(height: 12),
            OutlinedButton.icon(
              onPressed: locked ? null : _pickRange,
              icon: const Icon(Icons.date_range_rounded),
              label: Text(_range == null ? 'Any time' : '${day(_range!.start)} to ${day(_range!.end)}'),
            ),
            if (_range != null)
              TextButton(
                onPressed: locked ? null : () => setState(() {
                  _range = null;
                  _count = null;
                }),
                child: const Text('Any time'),
              ),
          ],
          const SizedBox(height: 16),
          if (_result != null)
            Text(_doneText, style: tt.bodyLarge)
          else if (_count != null)
            Text(_countText, style: tt.bodyLarge),
          const SizedBox(height: 16),
          if (_result != null)
            FilledButton.tonal(onPressed: () => Navigator.pop(context), child: const Text('Close'))
          else if (_count == null)
            FilledButton(
              onPressed: _busy || _project == null ? null : () => _run(true),
              child: Text(_busy ? 'Counting...' : 'Count'),
            )
          else
            FilledButton(
              style: widget.job == AIJob.undo ? FilledButton.styleFrom(backgroundColor: cs.error, foregroundColor: cs.onError) : null,
              onPressed: _busy || _count == 0 ? null : () => _run(false),
              child: Text(_runLabel),
            ),
        ]),
      ),
    );
  }
}
