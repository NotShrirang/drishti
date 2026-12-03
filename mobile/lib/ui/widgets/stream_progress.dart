// Live progress for a streaming import (Import from Cloudflare R2).
// Download, split, model and save run at the same time, so each stage has its own live
// numbers, and every video has its own status line. Reads /batches/{id}/download_status/.

import 'package:material_ui/material_ui.dart';

import '../../data/api.dart';
import '../../data/backend.dart';
import '../theme.dart';
import 'brand.dart';
import 'page.dart';

String _dur(double s) {
  final t = s.round().clamp(0, 1 << 31);
  if (t < 60) return '${t}s';
  if (t < 3600) return '${t ~/ 60}m ${t % 60}s';
  return '${t ~/ 3600}h ${(t % 3600) ~/ 60}m';
}

double _frac(num a, num b) => b > 0 ? (a / b).clamp(0, 1).toDouble() : 0;

class StreamImportProgress extends StatelessWidget {
  final J p;
  final bool done, failed;
  final String? error;
  final VoidCallback onViewSoFar;
  const StreamImportProgress({super.key, required this.p, required this.done, required this.failed, this.error, required this.onViewSoFar});

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    final tt = Theme.of(context).textTheme;
    final by = p.o('videos_by_state');
    final total = p.i('videos_total');
    final failedVideos = by.i('failed');
    final working = total - failedVideos;
    final running = !done && !failed;
    final downloadsDone = total > 0 && by.i('queued') + by.i('downloading') == 0;
    final splitsDone = downloadsDone && by.i('waiting') + by.i('splitting') == 0;
    final expected = p.i('frames_expected') > p.i('frames_extracted') ? p.i('frames_expected') : p.i('frames_extracted');
    final overall = done ? 1.0 : _frac(p.i('images_ready'), expected);
    final eta = p['eta_seconds'];
    final classes = p.o('class_counts').m.entries.toList();
    final videos = p.l('videos');

    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      // Overall
      Padding(
        padding: const EdgeInsets.symmetric(horizontal: 16),
        child: Container(
          padding: const EdgeInsets.all(16),
          decoration: BoxDecoration(color: cs.primaryContainer, borderRadius: BorderRadius.circular(Corners.xl)),
          child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            Row(crossAxisAlignment: CrossAxisAlignment.end, children: [
              Text(done ? 'Done' : (failed ? 'Failed' : '${(overall * 100).round()}%'),
                  style: tabular(emphasized(tt.displaySmall!)).copyWith(color: cs.onPrimaryContainer)),
              const Spacer(),
              Column(crossAxisAlignment: CrossAxisAlignment.end, children: [
                Text('${_dur(p.d('elapsed_seconds'))} elapsed', style: tabular(tt.bodyMedium!).copyWith(color: cs.onPrimaryContainer)),
                if (running)
                  Text(eta is num ? 'About ${_dur(eta.toDouble())} left' : 'Working out time left',
                      style: tabular(tt.bodySmall!).copyWith(color: cs.onPrimaryContainer.withValues(alpha: 0.8))),
              ]),
            ]),
            const SizedBox(height: 12),
            ProgressBar(value: overall, wavy: running, color: cs.primary, track: cs.onPrimaryContainer.withValues(alpha: 0.15)),
            const SizedBox(height: 8),
            Text('${groupDigits(p.i('images_ready'))} of ${expected > 0 ? '~${groupDigits(expected)}' : '?'} frames saved',
                style: tabular(tt.bodySmall!).copyWith(color: cs.onPrimaryContainer)),
          ]),
        ),
      ),
      const SizedBox(height: 12),
      // Stages, all running at the same time
      Padding(
        padding: const EdgeInsets.symmetric(horizontal: 16),
        child: LayoutBuilder(builder: (context, c) {
          final cols = c.maxWidth > 560 ? 4 : 2;
          final w = (c.maxWidth - 8 * (cols - 1)) / cols;
          final cards = [
            _Stage(
              icon: Icons.cloud_download_rounded,
              title: 'Download',
              tone: Colors.lightBlue,
              active: running && !downloadsDone,
              finished: downloadsDone,
              value: _frac(p.i('bytes_done'), p.i('bytes_total')),
              main: '${p.i('downloaded')} / $working',
              sub: running && !downloadsDone && p.i('download_speed') > 0
                  ? '${formatBytes(p.i('download_speed'))}/s'
                  : '${formatBytes(p.i('bytes_done'))} of ${formatBytes(p.i('bytes_total'))}',
            ),
            _Stage(
              icon: Icons.content_cut_rounded,
              title: 'Split',
              tone: Colors.deepPurple,
              active: running && by.i('splitting') > 0,
              finished: splitsDone,
              value: _frac(p.i('split_done'), working),
              main: '${groupDigits(p.i('frames_extracted'))} frames',
              sub: '${p.i('split_done')} of $working videos',
            ),
            _Stage(
              icon: Icons.psychology_rounded,
              title: 'Model',
              tone: Colors.amber,
              active: running && p.d('inference_fps') > 0,
              finished: done,
              value: _frac(p.i('inferred'), expected),
              main: '${groupDigits(p.i('inferred'))} frames',
              sub: p.d('inference_fps') > 0 ? '${p.d('inference_fps')} frames/s' : 'Waiting for frames',
            ),
            _Stage(
              icon: Icons.save_rounded,
              title: 'Save',
              tone: Colors.green,
              active: running && p.i('images_ready') > 0,
              finished: done,
              value: _frac(p.i('images_ready'), expected),
              main: '${groupDigits(p.i('images_ready'))} images',
              sub: p.i('uploaded') > 0 ? '${groupDigits(p.i('uploaded'))} uploaded' : '${groupDigits(p.i('total_detections'))} boxes',
            ),
          ];
          return Wrap(spacing: 8, runSpacing: 8, children: [for (final s in cards) SizedBox(width: w, child: s)]);
        }),
      ),
      if (error != null) ...[
        const SizedBox(height: 12),
        Padding(
          padding: const EdgeInsets.symmetric(horizontal: 16),
          child: Container(
            padding: const EdgeInsets.all(16),
            decoration: BoxDecoration(color: cs.errorContainer, borderRadius: BorderRadius.circular(Corners.xl)),
            child: Text(error!, style: tt.bodyMedium!.copyWith(color: cs.onErrorContainer)),
          ),
        ),
      ],
      // Boxes found
      const SizedBox(height: 20),
      Padding(
        padding: const EdgeInsets.symmetric(horizontal: 20),
        child: Row(children: [
          Expanded(child: Text('Boxes found', style: tt.titleSmall)),
          Text(groupDigits(p.i('total_detections')), style: tabular(emphasized(tt.titleMedium!))),
        ]),
      ),
      const SizedBox(height: 8),
      Padding(
        padding: const EdgeInsets.symmetric(horizontal: 16),
        child: classes.isEmpty
            ? Text(p.i('images_ready') > 0 ? 'The model has not found anything yet.' : 'Shows up once the first frames are saved.',
                style: tt.bodySmall!.copyWith(color: cs.onSurfaceVariant))
            : Wrap(spacing: 6, runSpacing: 6, children: [
                for (final e in classes) StatusChip('${e.key}  ${groupDigits((e.value as num).toInt())}', color: cs.tertiary),
              ]),
      ),
      if (running && p.i('images_ready') > 0)
        Padding(
          padding: const EdgeInsets.fromLTRB(16, 16, 16, 0),
          child: FilledButton.tonalIcon(
            onPressed: onViewSoFar,
            icon: const Icon(Icons.visibility_rounded),
            label: Text('View ${groupDigits(p.i('images_ready'))} images so far'),
          ),
        ),
      // Videos
      const SizedBox(height: 20),
      Padding(
        padding: const EdgeInsets.symmetric(horizontal: 20),
        child: Row(children: [
          Expanded(child: Text('Videos', style: tt.titleSmall)),
          Text(
            [
              '${by.i('done')} done',
              if (by.i('downloading') > 0) '${by.i('downloading')} downloading',
              if (by.i('splitting') > 0) '${by.i('splitting')} splitting',
              if (by.i('queued') > 0) '${by.i('queued')} waiting',
              if (failedVideos > 0) '$failedVideos failed',
            ].join(', '),
            style: tt.bodySmall!.copyWith(color: cs.onSurfaceVariant),
          ),
        ]),
      ),
      const SizedBox(height: 8),
      if (videos.isEmpty)
        const Padding(padding: EdgeInsets.all(16), child: Center(child: ExpressiveLoader(size: 36)))
      else
        Grouped(children: [
          for (final v in videos) _VideoRow(v: v),
          if (p.i('videos_hidden') > 0)
            Padding(
              padding: const EdgeInsets.all(16),
              child: Text('and ${groupDigits(p.i('videos_hidden'))} more videos not shown', style: tt.bodySmall),
            ),
        ]),
      const SizedBox(height: 24),
    ]);
  }
}

class _Stage extends StatelessWidget {
  final IconData icon;
  final String title, main, sub;
  final Color tone;
  final bool active, finished;
  final double value;
  const _Stage({required this.icon, required this.title, required this.tone, required this.active, required this.finished,
      required this.value, required this.main, required this.sub});

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    final tt = Theme.of(context).textTheme;
    final c = finished ? cs.verified : Color.lerp(tone, cs.primary, 0.25)!;
    return AnimatedContainer(
      duration: motion(context, Motion.effectsMs),
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: active ? cs.surfaceContainerHighest : cs.surfaceContainerHigh,
        borderRadius: BorderRadius.circular(Corners.l),
      ),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Row(children: [
          Icon(icon, size: 18, color: active || finished ? c : cs.outline),
          const SizedBox(width: 6),
          Expanded(child: Text(title, style: tt.labelLarge)),
          if (finished)
            Icon(Icons.check_circle_rounded, size: 18, color: cs.verified)
          else if (active)
            ExpressiveLoader(size: 20, color: c),
        ]),
        const SizedBox(height: 8),
        Text(main, maxLines: 1, overflow: TextOverflow.ellipsis, style: tabular(emphasized(tt.titleMedium!))),
        Text(sub, maxLines: 1, overflow: TextOverflow.ellipsis, style: tabular(tt.bodySmall!).copyWith(color: cs.onSurfaceVariant)),
        const SizedBox(height: 10),
        ProgressBar(value: value, color: c, thickness: 4),
      ]),
    );
  }
}

class _VideoRow extends StatelessWidget {
  final J v;
  const _VideoRow({required this.v});

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    final tt = Theme.of(context).textTheme;
    final state = v.s('state');
    final (label, color, icon) = switch (state) {
      'downloading' => ('Downloading', Colors.lightBlue, Icons.cloud_download_rounded),
      'waiting' => ('Downloaded', Colors.lightBlue, Icons.cloud_done_rounded),
      'splitting' => ('Splitting', Colors.deepPurple, Icons.content_cut_rounded),
      'finishing' => ('Model', Colors.amber, Icons.psychology_rounded),
      'done' => ('Done', cs.verified, Icons.check_circle_rounded),
      'failed' => ('Failed', cs.error, Icons.error_rounded),
      _ => ('Waiting', cs.outline, Icons.schedule_rounded),
    };
    final size = v.i('size'), bytes = v.i('bytes'), frames = v.i('frames'), expected = v.i('expected'), saved = v.i('saved');
    final detail = switch (state) {
      'downloading' => '${formatBytes(bytes)} of ${formatBytes(size)}',
      'waiting' => '${formatBytes(size)}, about ${groupDigits(expected)} frames',
      'splitting' => '${groupDigits(frames)}${expected > 0 ? ' of ~${groupDigits(expected)}' : ''} frames cut, ${groupDigits(saved)} saved',
      'finishing' => '${groupDigits(saved)} of ${groupDigits(frames)} frames through the model',
      'done' => '${groupDigits(frames)} frames, ${groupDigits(v.i('detections'))} boxes',
      'failed' => v.ns('error') ?? 'Failed',
      _ => formatBytes(size),
    };
    final double? bar = switch (state) {
      'downloading' => _frac(bytes, size),
      'splitting' when expected > 0 => _frac(frames, expected),
      'finishing' => _frac(saved, frames),
      _ => null,
    };
    return Padding(
      padding: const EdgeInsets.fromLTRB(16, 12, 16, 12),
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Row(children: [
          StatusChip(label, color: color, icon: icon),
          const SizedBox(width: 10),
          Expanded(child: Text(v.s('name'), maxLines: 1, overflow: TextOverflow.ellipsis, style: tt.bodyMedium)),
        ]),
        if (v.s('folder').isNotEmpty)
          Padding(
            padding: const EdgeInsets.only(top: 4),
            child: Text(v.s('folder'), maxLines: 1, overflow: TextOverflow.ellipsis, style: tt.bodySmall!.copyWith(color: cs.outline)),
          ),
        const SizedBox(height: 4),
        Text(detail, style: tabular(tt.bodySmall!).copyWith(color: state == 'failed' ? cs.error : cs.onSurfaceVariant)),
        if (bar != null) ...[const SizedBox(height: 8), ProgressBar(value: bar, thickness: 4)],
      ]),
    );
  }
}
