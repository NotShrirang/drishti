// Shared Expressive pieces: the Drishti mark, the morphing loading indicator,
// wavy and flat progress bars, the sync pill and a count-up number.

import 'dart:math' as math;

import 'package:material_ui/material_ui.dart';

import '../theme.dart';

// ---------------------------------------------------------------------------
// The Drishti mark: four chamfered corner brackets and a centre dot.
// ---------------------------------------------------------------------------

/// [focus] runs 0 to 1. At 0 the brackets sit wide apart and faint. At 1 they close
/// onto the logo position, like a camera finding focus. [dot] scales the centre dot.
class MarkPainter extends CustomPainter {
  final double focus, dot;
  final Color color;
  MarkPainter({this.focus = 1, this.dot = 1, required this.color});

  @override
  void paint(Canvas canvas, Size size) {
    final s = size.shortestSide;
    final c = size.center(Offset.zero);
    canvas.save();
    canvas.translate(c.dx - s / 2, c.dy - s / 2);
    final spread = (1 - focus) * 0.22 * s;
    final p = Paint()..color = color.withValues(alpha: (0.25 + 0.75 * focus).clamp(0.0, 1.0));
    // Proportions measured from the Drishti logo (desktop/assets/icon.png).
    final a = 0.27 * s, t = 0.09 * s, inset = 0.16 * s;
    for (var q = 0; q < 4; q++) {
      canvas.save();
      canvas.translate(s / 2, s / 2);
      canvas.rotate(q * math.pi / 2);
      canvas.translate(-s / 2, -s / 2);
      final o = inset - spread;
      canvas.drawPath(
        Path()
          ..moveTo(o, o)
          ..lineTo(o + a, o)
          ..lineTo(o + a - t, o + t)
          ..lineTo(o + t, o + t)
          ..lineTo(o + t, o + a - t)
          ..lineTo(o, o + a)
          ..close(),
        p,
      );
      canvas.restore();
    }
    if (dot > 0) canvas.drawCircle(Offset(s / 2, s / 2), 0.065 * s * dot, Paint()..color = color);
    canvas.restore();
  }

  @override
  bool shouldRepaint(MarkPainter old) => old.focus != focus || old.dot != dot || old.color != color;
}

class DrishtiMark extends StatelessWidget {
  final double size;
  final Color? color;
  const DrishtiMark({super.key, this.size = 28, this.color});

  @override
  Widget build(BuildContext context) => CustomPaint(
        size: Size.square(size),
        painter: MarkPainter(color: color ?? Theme.of(context).colorScheme.primary),
      );
}

/// Login opening: the brackets close in on a spring, then the dot lands.
class FocusingMark extends StatefulWidget {
  final double size;
  const FocusingMark({super.key, this.size = 96});

  @override
  State<FocusingMark> createState() => _FocusingMarkState();
}

class _FocusingMarkState extends State<FocusingMark> with SingleTickerProviderStateMixin {
  late final AnimationController _c = AnimationController(vsync: this, duration: const Duration(milliseconds: 1300));

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (calm(context)) {
      _c.value = 1;
    } else if (!_c.isAnimating && _c.value == 0) {
      _c.forward();
    }
  }

  @override
  void dispose() {
    _c.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    final focus = CurvedAnimation(parent: _c, curve: const Interval(0.0, 0.55, curve: Motion.spatialSlow));
    final dot = CurvedAnimation(parent: _c, curve: const Interval(0.5, 0.9, curve: Motion.spatial));
    return AnimatedBuilder(
      animation: _c,
      builder: (_, _) => CustomPaint(
        size: Size.square(widget.size),
        painter: MarkPainter(focus: focus.value, dot: dot.value, color: cs.primary),
      ),
    );
  }
}

/// Corner brackets around a rect. The annotation canvas uses them as resize handles.
void paintBrackets(Canvas canvas, Rect r, Color color, double arm, double stroke) {
  final p = Paint()
    ..color = color
    ..strokeWidth = stroke
    ..style = PaintingStyle.stroke
    ..strokeCap = StrokeCap.round
    ..strokeJoin = StrokeJoin.round;
  final a = math.min(arm, math.min(r.width, r.height) / 2.2);
  canvas.drawPath(
    Path()
      ..moveTo(r.left, r.top + a)
      ..lineTo(r.left, r.top)
      ..lineTo(r.left + a, r.top)
      ..moveTo(r.right - a, r.top)
      ..lineTo(r.right, r.top)
      ..lineTo(r.right, r.top + a)
      ..moveTo(r.right, r.bottom - a)
      ..lineTo(r.right, r.bottom)
      ..lineTo(r.right - a, r.bottom)
      ..moveTo(r.left + a, r.bottom)
      ..lineTo(r.left, r.bottom)
      ..lineTo(r.left, r.bottom - a),
    p,
  );
}

// ---------------------------------------------------------------------------
// Expressive loading indicator: a shape that morphs through the Material shape
// set while it turns. Same idea as the Material 3 Expressive LoadingIndicator.
// ---------------------------------------------------------------------------

class ExpressiveLoader extends StatefulWidget {
  final double size;

  /// Draw the shape on a round container, for use on busy backgrounds.
  final bool contained;
  final Color? color;
  const ExpressiveLoader({super.key, this.size = 48, this.contained = false, this.color});

  @override
  State<ExpressiveLoader> createState() => _ExpressiveLoaderState();
}

class _ExpressiveLoaderState extends State<ExpressiveLoader> with SingleTickerProviderStateMixin {
  static final List<RoundedPolygon> _shapes = [
    MaterialShapes.softBurst,
    MaterialShapes.cookie9Sided,
    MaterialShapes.pentagon,
    MaterialShapes.pill,
    MaterialShapes.sunny,
    MaterialShapes.cookie4Sided,
    MaterialShapes.oval,
  ];
  static final List<ShapeMorph> _morphs = [
    for (var i = 0; i < _shapes.length; i++) ShapeMorph(_shapes[i], _shapes[(i + 1) % _shapes.length]),
  ];
  static const _stepMs = 650;

  late final AnimationController _c =
      AnimationController(vsync: this, duration: Duration(milliseconds: _stepMs * _shapes.length));

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (calm(context)) {
      _c.value = 0;
    } else if (!_c.isAnimating) {
      _c.repeat();
    }
  }

  @override
  void dispose() {
    _c.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    final shapeColor = widget.color ?? (widget.contained ? cs.onPrimaryContainer : cs.primary);
    return Semantics(
      label: 'Loading',
      child: SizedBox.square(
        dimension: widget.size,
        child: DecoratedBox(
          decoration: BoxDecoration(
            color: widget.contained ? cs.primaryContainer : null,
            shape: BoxShape.circle,
          ),
          child: AnimatedBuilder(
            animation: _c,
            builder: (_, _) {
              final total = _c.value * _shapes.length;
              final i = total.floor() % _shapes.length;
              // Each step morphs on the expressive spring, so shapes snap with a little bounce.
              final p = Motion.spatialFast.transform((total - total.floor()).clamp(0.0, 1.0));
              // Steady turn plus an extra quarter turn kicked by each morph.
              final angle = _c.value * 2 * math.pi * 2 + (i + p) * math.pi / 2;
              return CustomPaint(painter: _MorphPainter(_morphs[i], p.clamp(0.0, 1.0), angle, shapeColor));
            },
          ),
        ),
      ),
    );
  }
}

class _MorphPainter extends CustomPainter {
  final ShapeMorph morph;
  final double progress, angle;
  final Color color;
  _MorphPainter(this.morph, this.progress, this.angle, this.color);

  @override
  void paint(Canvas canvas, Size size) {
    final s = size.shortestSide * 0.7;
    final path = morph.path(progress, Rect.fromCenter(center: Offset.zero, width: s, height: s));
    canvas.save();
    canvas.translate(size.width / 2, size.height / 2);
    canvas.rotate(angle);
    canvas.drawPath(path, Paint()..color = color);
    canvas.restore();
  }

  @override
  bool shouldRepaint(_MorphPainter o) => true;
}

// ---------------------------------------------------------------------------
// Progress: the Expressive linear indicator. Rounded active part, a gap, the track,
// and a stop dot at the end. [wavy] turns the active part into a moving wave.
// ---------------------------------------------------------------------------

class ProgressBar extends StatefulWidget {
  final double value;
  final bool wavy;
  final Color? color, track;
  final double thickness;
  const ProgressBar({super.key, required this.value, this.wavy = false, this.color, this.track, this.thickness = 6});

  @override
  State<ProgressBar> createState() => _ProgressBarState();
}

class _ProgressBarState extends State<ProgressBar> with SingleTickerProviderStateMixin {
  late final AnimationController _phase = AnimationController(vsync: this, duration: const Duration(milliseconds: 1600));

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    _sync();
  }

  @override
  void didUpdateWidget(ProgressBar old) {
    super.didUpdateWidget(old);
    _sync();
  }

  void _sync() {
    // The wave only moves while there is work left. A full bar sits still.
    if (widget.wavy && !calm(context) && widget.value < 1) {
      if (!_phase.isAnimating) _phase.repeat();
    } else {
      _phase.stop();
    }
  }

  @override
  void dispose() {
    _phase.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    final h = widget.wavy ? widget.thickness * 2.6 : widget.thickness;
    return Semantics(
      value: '${(widget.value * 100).round()}%',
      child: TweenAnimationBuilder<double>(
        tween: Tween(begin: 0, end: widget.value.clamp(0, 1)),
        duration: motion(context, Motion.slowMs),
        curve: Motion.spatialSlow,
        builder: (_, v, _) => AnimatedBuilder(
          animation: _phase,
          builder: (_, _) => CustomPaint(
            size: Size(double.infinity, h),
            painter: _ProgressPainter(
              value: v.clamp(0, 1),
              wavy: widget.wavy,
              phase: _phase.value,
              color: widget.color ?? cs.primary,
              track: widget.track ?? cs.secondaryContainer,
              thickness: widget.thickness,
            ),
          ),
        ),
      ),
    );
  }
}

class _ProgressPainter extends CustomPainter {
  final double value, phase, thickness;
  final bool wavy;
  final Color color, track;
  _ProgressPainter({
    required this.value,
    required this.wavy,
    required this.phase,
    required this.color,
    required this.track,
    required this.thickness,
  });

  @override
  void paint(Canvas canvas, Size size) {
    final y = size.height / 2;
    final w = size.width;
    final r = thickness / 2;
    final gap = value > 0 && value < 1 ? 4.0 + r : 0.0;
    final end = (w * value).clamp(0.0, w);

    // Track, after the gap.
    final trackStart = end + gap;
    if (trackStart < w - r) {
      canvas.drawLine(
        Offset(trackStart + r, y),
        Offset(w - r, y),
        Paint()
          ..color = track
          ..strokeWidth = thickness
          ..strokeCap = StrokeCap.round,
      );
      // Stop indicator: shows where 100% is.
      canvas.drawCircle(Offset(w - r, y), r * 0.7, Paint()..color = color);
    }
    if (end <= r) return;

    final paint = Paint()
      ..color = color
      ..strokeWidth = thickness
      ..style = PaintingStyle.stroke
      ..strokeCap = StrokeCap.round;
    if (!wavy) {
      canvas.drawLine(Offset(r, y), Offset(math.max(r, end - r), y), paint);
      return;
    }
    // Wave: amplitude eases in from the start so the line leaves the edge smoothly.
    const wavelength = 36.0;
    final amp = (size.height - thickness) / 2;
    final path = Path();
    for (var x = r; x <= end - r; x += 1.5) {
      final ramp = ((x - r) / 18).clamp(0.0, 1.0);
      final yy = y + math.sin((x / wavelength - phase) * 2 * math.pi) * amp * ramp;
      x == r ? path.moveTo(x, yy) : path.lineTo(x, yy);
    }
    canvas.drawPath(path, paint);
  }

  @override
  bool shouldRepaint(_ProgressPainter o) =>
      o.value != value || o.phase != phase || o.color != color || o.track != track || o.wavy != wavy;
}

// ---------------------------------------------------------------------------
// Sync pill: online state and unsynced count, as a tonal chip that morphs.
// ---------------------------------------------------------------------------

class SyncPill extends StatelessWidget {
  final bool online;
  final int pending;

  /// Shorter words, for the top bar where the search field needs the room.
  final bool compact;
  const SyncPill({super.key, required this.online, required this.pending, this.compact = false});

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    final t = Theme.of(context).textTheme;
    final (IconData icon, Color bg, Color fg, String text) = !online
        ? (
            Icons.cloud_off_rounded,
            cs.errorContainer,
            cs.onErrorContainer,
            pending == 0 ? 'Offline' : (compact ? '$pending' : 'Offline, $pending waiting'),
          )
        : pending > 0
            ? (Icons.cloud_upload_rounded, cs.tertiaryContainer, cs.onTertiaryContainer, compact ? '$pending' : 'Sending $pending')
            : (Icons.cloud_done_rounded, cs.secondaryContainer, cs.onSecondaryContainer, 'Synced');
    return Semantics(
      label: !online
          ? (pending > 0 ? 'Offline, $pending waiting' : 'Offline')
          : (pending > 0 ? 'Sending $pending' : 'Synced'),
      excludeSemantics: true,
      child: AnimatedContainer(
        duration: motion(context, Motion.spatialMs),
        curve: Motion.spatial,
        height: 36,
        padding: const EdgeInsets.symmetric(horizontal: 12),
        decoration: BoxDecoration(color: bg, borderRadius: BorderRadius.circular(18)),
        child: AnimatedSize(
          duration: motion(context, Motion.spatialMs),
          curve: Motion.spatial,
          child: Row(mainAxisSize: MainAxisSize.min, children: [
            AnimatedSwitcher(
              duration: motion(context, Motion.fastMs),
              switchInCurve: Motion.spatialFast,
              transitionBuilder: (c, a) => ScaleTransition(scale: a, child: c),
              child: Icon(icon, key: ValueKey(icon), size: 18, color: fg),
            ),
            const SizedBox(width: 8),
            AnimatedSwitcher(
              duration: motion(context, Motion.effectsMs),
              child: Text(text, key: ValueKey(text), style: tabular(t.labelLarge!.copyWith(color: fg))),
            ),
          ]),
        ),
      ),
    );
  }
}

/// A number that counts up on a spring when it first appears or changes.
class CountUp extends StatelessWidget {
  final int value;
  final TextStyle style;
  const CountUp(this.value, {super.key, required this.style});

  @override
  Widget build(BuildContext context) => TweenAnimationBuilder<double>(
        tween: Tween(begin: 0, end: value.toDouble()),
        duration: motion(context, 1100),
        curve: Curves.easeOutCubic,
        builder: (_, v, _) => Text(groupDigits(v.round()), style: tabular(style)),
      );
}

/// 12345 becomes "12,345".
String groupDigits(int n) {
  final s = n.abs().toString();
  final b = StringBuffer(n < 0 ? '-' : '');
  for (var i = 0; i < s.length; i++) {
    if (i > 0 && (s.length - i) % 3 == 0) b.write(',');
    b.write(s[i]);
  }
  return b.toString();
}
