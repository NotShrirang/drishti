// Small pieces shared by the Training screens: run status words and colours, number
// and time formats, a polling helper, a run row and a label and value row.

import 'dart:async';

import 'package:flutter/foundation.dart' show ValueListenable;
import 'package:material_ui/material_ui.dart';

import '../../data/api.dart';
import '../theme.dart';
import 'page.dart';

/// A run that still waits or works. The server refuses some actions on these.
const activeRunStatuses = {'queued', 'running', 'stopping'};

bool runIsActive(J run) => activeRunStatuses.contains(run.s('status'));

/// The run states in the order the filter shows them.
const runStatusOrder = ['queued', 'running', 'stopping', 'succeeded', 'failed', 'stopped'];

/// Word, colour and icon of a run or step state.
(String, Color, IconData) runStatus(ColorScheme cs, String s) => switch (s) {
  'queued' => ('Queued', cs.outline, Icons.schedule_rounded),
  'running' => ('Running', cs.primary, Icons.play_circle_rounded),
  'stopping' => ('Stopping', cs.inProgress, Icons.pause_circle_rounded),
  'succeeded' => ('Succeeded', cs.verified, Icons.check_circle_rounded),
  'failed' => ('Failed', cs.error, Icons.error_rounded),
  'stopped' => ('Stopped', cs.onSurfaceVariant, Icons.stop_circle_rounded),
  'pending' => ('Waiting', cs.outlineVariant, Icons.radio_button_unchecked_rounded),
  _ => (s, cs.outline, Icons.circle_outlined),
};

/// The key of the number that says how good a run is, and its name.
/// A box model uses mAP50-95. A classifier uses top-1 accuracy.
(String, String) fitnessOf(String task) =>
    task == 'classify' ? ('metrics/accuracy_top1', 'top-1 accuracy') : ('metrics/mAP50-95(B)', 'mAP50-95');

/// "boxes" for a box model. For a classifier each image is one example.
String unitOf(String task) => task == 'classify' ? 'images' : 'boxes';

/// 0.51234 as "0.512". Empty text for no number.
String fmtMetric(Object? v) {
  if (v is! num) return '';
  final a = v.abs();
  if (a != 0 && a < 0.001) return v.toStringAsExponential(2);
  return v.toStringAsFixed(a >= 100 ? 1 : 3);
}

/// 3725 as "1 h 2 min", 65 as "1 min 5 s".
String fmtDuration(num? seconds) {
  if (seconds == null) return '';
  final s = seconds.floor().clamp(0, 1 << 40);
  final h = s ~/ 3600, m = (s % 3600) ~/ 60;
  if (h > 0) return '$h h $m min';
  if (m > 0) return '$m min ${s % 60} s';
  return '$s s';
}

String fmtBytes(num b) {
  if (b < 1024) return '$b B';
  if (b < 1024 * 1024) return '${(b / 1024).toStringAsFixed(1)} KB';
  if (b < 1024 * 1024 * 1024) return '${(b / 1024 / 1024).toStringAsFixed(1)} MB';
  return '${(b / 1024 / 1024 / 1024).toStringAsFixed(2)} GB';
}

/// "12 Mar, 14:05" for an ISO time.
String fmtDateTime(String iso) {
  final t = DateTime.tryParse(iso)?.toLocal();
  if (t == null) return '';
  const m = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  String two(int n) => n.toString().padLeft(2, '0');
  return '${t.day} ${m[t.month - 1]}, ${two(t.hour)}:${two(t.minute)}';
}

/// Seconds from [from] to [to], or to now when [to] is missing.
double? secondsBetween(String? from, String? to) {
  final a = from == null ? null : DateTime.tryParse(from);
  if (a == null) return null;
  final b = (to == null ? null : DateTime.tryParse(to)) ?? DateTime.now();
  final s = b.difference(a).inMilliseconds / 1000;
  return s < 0 ? 0 : s;
}

/// "model:3", "run:12", "tv:resnet50" or "yolo11m.pt" as text for people. [options] is
/// the answer of /training/options/ and may be missing.
String baseModelLabel(String base, [J? options]) {
  if (base.isEmpty) return '';
  if (base.startsWith('tv:')) return '${base.substring(3)} (torchvision)';
  if (options != null) {
    for (final m in [...options.l('uploaded_models'), ...options.l('run_models')]) {
      if (m.s('value') == base) return m.s('label');
    }
  }
  if (base.startsWith('model:')) return 'Uploaded model ${base.substring(6)}';
  if (base.startsWith('run:')) return 'Best weights of run ${base.substring(4)}';
  return base;
}

String gpuText(J run) {
  final ids = run.strs('gpu_ids');
  if (ids.isNotEmpty) return 'GPU ${ids.join(', ')}';
  final n = run.i('gpu_count');
  return n == 1 ? '1 GPU' : '$n GPUs';
}

/// True when a parameter value equals its default. 3 and 3.0 are the same.
bool sameParam(Object? a, Object? b) {
  if (a is bool || b is bool) return a == b;
  final na = num.tryParse('$a'), nb = num.tryParse('$b');
  if (na != null && nb != null) return na == nb;
  return '$a' == '$b';
}

/// The stored "extra" arguments as "name: value" lines, for the text field.
String extraToText(dynamic extra) {
  if (extra == null) return '';
  if (extra is String) return extra;
  if (extra is! Map) return '';
  return extra.entries.map((e) => '${e.key}: ${e.value ?? 'null'}').join('\n');
}

/// Calls [poll] every [every] while the screen is visible: on top of its tab and in the
/// tab that shows. A call that still runs is not started twice. The timer ends with the
/// screen. [pollNow] can skip a tick, for example when nothing is running.
mixin Polls<W extends StatefulWidget> on State<W> {
  Timer? _timer;
  bool _busy = false;
  ValueListenable<TickerModeData>? _ticker;
  ModalRoute<dynamic>? _route;

  Duration get every;
  bool get pollNow => true;
  Future<void> poll();

  @override
  void initState() {
    super.initState();
    _timer = Timer.periodic(every, (_) => _tick());
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    _ticker = TickerMode.getValuesNotifier(context);
    _route = ModalRoute.of(context);
  }

  Future<void> _tick() async {
    if (!mounted || _busy || !pollNow) return;
    if (!(_ticker?.value.enabled ?? true)) return;
    if (_route != null && !_route!.isCurrent) return;
    _busy = true;
    try {
      await poll();
    } catch (_) {
      // A failed poll is tried again on the next tick.
    } finally {
      _busy = false;
    }
  }

  @override
  void dispose() {
    _timer?.cancel();
    super.dispose();
  }
}

/// One run in a list: name, state, epoch progress, best number and time.
class RunRow extends StatelessWidget {
  final J run;
  final bool showJob;
  final VoidCallback onTap;
  final BorderRadius radius;
  const RunRow({super.key, required this.run, required this.onTap, required this.radius, this.showJob = true});

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    final tt = Theme.of(context).textTheme;
    final (label, color, icon) = runStatus(cs, run.s('status'));
    final (key, name) = fitnessOf(run.s('task'));
    final best = run.o('best')[key];
    final epochs = run.i('epochs');
    final running = run.s('status') == 'running' || run.s('status') == 'stopping';
    final secs = run.ns('finished_at') != null ? run.ni('duration_seconds') : secondsBetween(run.ns('started_at'), null);
    final parts = <String>[
      if (epochs > 0 && run.s('status') != 'queued') 'epoch ${run.i('epoch')} of $epochs',
      if (best is num) '$name ${fmtMetric(best)}',
      if (secs != null) fmtDuration(secs),
      if (run.s('status') == 'queued') 'queued ${timeAgo(run.s('queued_at'))}',
    ];
    return Padding(
      padding: const EdgeInsets.only(bottom: 2),
      child: Material(
        color: cs.surfaceContainerLow,
        borderRadius: radius,
        clipBehavior: Clip.antiAlias,
        child: InkWell(
          onTap: onTap,
          child: Padding(
            padding: const EdgeInsets.fromLTRB(16, 12, 12, 12),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    Icon(icon, color: color, size: 22),
                    const SizedBox(width: 12),
                    Expanded(
                      child: Text(
                        showJob ? '${run.s('job_name')}, run ${run.i('number')}' : 'Run ${run.i('number')}',
                        style: tt.titleSmall,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                      ),
                    ),
                    StatusChip(label, color: color),
                  ],
                ),
                if (parts.isNotEmpty)
                  Padding(
                    padding: const EdgeInsets.only(left: 34, top: 2),
                    child: Text(parts.join(', '), style: tt.bodySmall!.copyWith(color: cs.onSurfaceVariant)),
                  ),
                if (running && epochs > 0)
                  Padding(
                    padding: const EdgeInsets.only(left: 34, top: 8, right: 4),
                    child: ClipRRect(
                      borderRadius: BorderRadius.circular(Corners.xs),
                      child: LinearProgressIndicator(value: (run.i('epoch') / epochs).clamp(0.0, 1.0), minHeight: 4),
                    ),
                  ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

/// A label on the left and its value on the right, for settings and facts.
class FactRow extends StatelessWidget {
  final String label;
  final String value;
  final bool strong;
  const FactRow(this.label, this.value, {super.key, this.strong = false});

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    final tt = Theme.of(context).textTheme;
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          SizedBox(
            width: 130,
            child: Text(label, style: tt.bodyMedium!.copyWith(color: cs.onSurfaceVariant)),
          ),
          const SizedBox(width: 12),
          Expanded(
            child: Text(value, style: strong ? tt.bodyMedium!.copyWith(fontWeight: FontWeight.w700) : tt.bodyMedium),
          ),
        ],
      ),
    );
  }
}

/// A number on a tonal tile, with a label and an optional note. For metric values.
class NumberTile extends StatelessWidget {
  final String label;
  final String value;
  final String? note;
  final Color? tone;
  const NumberTile({super.key, required this.label, required this.value, this.note, this.tone});

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    final tt = Theme.of(context).textTheme;
    final c = tone ?? cs.primary;
    return Container(
      padding: const EdgeInsets.fromLTRB(14, 12, 14, 12),
      decoration: BoxDecoration(color: c.withValues(alpha: 0.12), borderRadius: BorderRadius.circular(Corners.l)),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        mainAxisSize: MainAxisSize.min,
        children: [
          Text(
            label,
            style: tt.labelMedium!.copyWith(color: cs.onSurfaceVariant),
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
          ),
          const SizedBox(height: 2),
          Text(
            value.isEmpty ? 'none' : value,
            style: emphasized(tt.titleLarge!, weight: 650),
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
          ),
          if (note != null && note!.isNotEmpty)
            Text(
              note!,
              style: tt.bodySmall!.copyWith(color: cs.onSurfaceVariant),
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
            ),
        ],
      ),
    );
  }
}

/// Number tiles two across on a phone.
class NumberGrid extends StatelessWidget {
  final List<Widget> tiles;
  final EdgeInsetsGeometry padding;
  const NumberGrid({super.key, required this.tiles, this.padding = const EdgeInsets.symmetric(horizontal: 16)});

  @override
  Widget build(BuildContext context) => Padding(
    padding: padding,
    child: LayoutBuilder(
      builder: (context, c) {
        final cols = c.maxWidth > 560 ? 3 : 2;
        final w = (c.maxWidth - 8 * (cols - 1)) / cols;
        return Wrap(
          spacing: 8,
          runSpacing: 8,
          children: [for (final t in tiles) SizedBox(width: w, child: t)],
        );
      },
    ),
  );
}

/// A rounded block for one part of a page, with an optional title.
class TrainingCard extends StatelessWidget {
  final String? title;
  final String? sub;
  final Widget child;
  final Widget? trailing;
  final EdgeInsetsGeometry padding;
  const TrainingCard({
    super.key,
    this.title,
    this.sub,
    required this.child,
    this.trailing,
    this.padding = const EdgeInsets.fromLTRB(16, 14, 16, 16),
  });

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    final tt = Theme.of(context).textTheme;
    return Padding(
      padding: const EdgeInsets.fromLTRB(16, 0, 16, 10),
      // Material, not a coloured box: list rows inside draw their tap ripple on it.
      child: Material(
        color: cs.surfaceContainerLow,
        borderRadius: BorderRadius.circular(Corners.xl),
        child: Padding(
          padding: padding,
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              if (title != null) ...[
                Row(
                  children: [
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(title!, style: tt.titleMedium),
                          if (sub != null) Text(sub!, style: tt.bodySmall!.copyWith(color: cs.onSurfaceVariant)),
                        ],
                      ),
                    ),
                    ?trailing,
                  ],
                ),
                const SizedBox(height: 12),
              ],
              child,
            ],
          ),
        ),
      ),
    );
  }
}
