// Small hand-drawn charts in the app's style. Each grows in on a spring the first time
// it shows. No chart package: those are built on the old Material library and would not
// pick up this app's theme.

import 'dart:math' as math;

import 'package:material_ui/material_ui.dart';

import '../theme.dart';
import 'brand.dart';

/// Grows from 0 to 1 once, on the slow spring. Charts multiply their values by it.
class _Grow extends StatelessWidget {
  final Widget Function(double t) builder;
  const _Grow({required this.builder});

  @override
  Widget build(BuildContext context) => TweenAnimationBuilder<double>(
        tween: Tween(begin: 0, end: 1),
        duration: motion(context, 900),
        curve: Curves.easeOutCubic,
        builder: (_, t, _) => builder(t),
      );
}

class BarItem {
  final String label;
  final double value;
  final Color color;
  final String? valueText;
  const BarItem(this.label, this.value, this.color, {this.valueText});
}

/// Labelled horizontal bars, longest first. Good for "per class" and "per annotator".
class HBars extends StatelessWidget {
  final List<BarItem> items;
  const HBars({super.key, required this.items});

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    final tt = Theme.of(context).textTheme;
    final max = items.fold<double>(0, (m, e) => math.max(m, e.value));
    return _Grow(
      builder: (t) => Column(children: [
        for (final e in items)
          Padding(
            padding: const EdgeInsets.symmetric(vertical: 5),
            child: Row(children: [
              SizedBox(
                width: 108,
                child: Text(e.label, style: tt.labelLarge, maxLines: 1, overflow: TextOverflow.ellipsis),
              ),
              const SizedBox(width: 8),
              Expanded(
                child: LayoutBuilder(
                  builder: (_, c) => Stack(children: [
                    Container(height: 14, decoration: BoxDecoration(color: cs.surfaceContainerHighest, borderRadius: BorderRadius.circular(7))),
                    Container(
                      height: 14,
                      width: max == 0 ? 0 : math.max(4, c.maxWidth * (e.value / max) * t),
                      decoration: BoxDecoration(color: e.color, borderRadius: BorderRadius.circular(7)),
                    ),
                  ]),
                ),
              ),
              const SizedBox(width: 8),
              SizedBox(
                width: 64,
                child: Text(e.valueText ?? groupDigits(e.value.round()), style: tabular(tt.labelLarge!), textAlign: TextAlign.end),
              ),
            ]),
          ),
      ]),
    );
  }
}

class Series {
  final String name;
  final Color color;
  final List<double> values;
  const Series(this.name, this.color, this.values);
}

/// Line chart with one or more series over shared x labels. [bars] draws one series as columns.
class TrendChart extends StatelessWidget {
  final List<String> labels;
  final List<Series> series;
  final bool bars;
  final double height;
  const TrendChart({super.key, required this.labels, required this.series, this.bars = false, this.height = 200});

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    final tt = Theme.of(context).textTheme;
    if (labels.isEmpty || series.every((s) => s.values.isEmpty)) {
      return SizedBox(
        height: height,
        child: Center(child: Text('No data in this time range', style: tt.bodyMedium!.copyWith(color: cs.onSurfaceVariant))),
      );
    }
    return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      SizedBox(
        height: height,
        child: _Grow(
          builder: (t) => CustomPaint(
            size: Size.infinite,
            painter: _TrendPainter(labels, series, bars, t, cs.outlineVariant, tt.labelSmall!.copyWith(color: cs.onSurfaceVariant)),
          ),
        ),
      ),
      if (series.length > 1) ...[
        const SizedBox(height: 10),
        Wrap(spacing: 14, runSpacing: 6, children: [
          for (final s in series)
            Row(mainAxisSize: MainAxisSize.min, children: [
              Container(width: 10, height: 10, decoration: BoxDecoration(color: s.color, shape: BoxShape.circle)),
              const SizedBox(width: 6),
              Text(s.name, style: tt.labelMedium),
            ]),
        ]),
      ],
    ]);
  }
}

class _TrendPainter extends CustomPainter {
  final List<String> labels;
  final List<Series> series;
  final bool bars;
  final double t;
  final Color grid;
  final TextStyle label;
  _TrendPainter(this.labels, this.series, this.bars, this.t, this.grid, this.label);

  @override
  void paint(Canvas canvas, Size size) {
    const left = 36.0, bottom = 22.0, top = 8.0;
    final w = size.width - left, h = size.height - bottom - top;
    final maxV = series.expand((s) => s.values).fold<double>(0, math.max);
    final niceMax = _nice(maxV == 0 ? 1 : maxV);
    final n = labels.length;

    // Grid lines with values on the left.
    for (var i = 0; i <= 4; i++) {
      final y = top + h - h * i / 4;
      canvas.drawLine(Offset(left, y), Offset(size.width, y), Paint()..color = grid.withValues(alpha: i == 0 ? 1 : 0.5));
      _text(canvas, _short(niceMax * i / 4), Offset(0, y - 7), left - 6, TextAlign.right);
    }
    // A few x labels, evenly spread.
    final step = math.max(1, (n / 5).ceil());
    for (var i = 0; i < n; i += step) {
      final x = left + (n == 1 ? w / 2 : w * (bars ? (i + 0.5) / n : i / (n - 1)));
      _text(canvas, labels[i], Offset(x - 40, top + h + 5), 80, TextAlign.center);
    }

    for (final s in series) {
      if (s.values.isEmpty) continue;
      if (bars) {
        final bw = math.max(2.0, w / n * 0.6);
        for (var i = 0; i < s.values.length && i < n; i++) {
          final x = left + w * (i + 0.5) / n;
          final bh = h * (s.values[i] / niceMax) * t;
          canvas.drawRRect(
            RRect.fromRectAndCorners(Rect.fromLTWH(x - bw / 2, top + h - bh, bw, bh),
                topLeft: Radius.circular(bw / 3), topRight: Radius.circular(bw / 3)),
            Paint()..color = s.color,
          );
        }
        continue;
      }
      final path = Path();
      final fill = Path();
      for (var i = 0; i < s.values.length && i < n; i++) {
        final x = left + (n == 1 ? w / 2 : w * i / (n - 1));
        final y = top + h - h * (s.values[i] / niceMax) * t;
        if (i == 0) {
          path.moveTo(x, y);
          fill.moveTo(x, top + h);
          fill.lineTo(x, y);
        } else {
          path.lineTo(x, y);
          fill.lineTo(x, y);
        }
        if (i == s.values.length - 1 || i == n - 1) fill.lineTo(x, top + h);
      }
      if (series.length == 1) {
        canvas.drawPath(
          fill..close(),
          Paint()
            ..shader = LinearGradient(
              begin: Alignment.topCenter,
              end: Alignment.bottomCenter,
              colors: [s.color.withValues(alpha: 0.28), s.color.withValues(alpha: 0)],
            ).createShader(Rect.fromLTWH(0, top, size.width, h)),
        );
      }
      canvas.drawPath(
        path,
        Paint()
          ..color = s.color
          ..strokeWidth = 2.5
          ..style = PaintingStyle.stroke
          ..strokeJoin = StrokeJoin.round
          ..strokeCap = StrokeCap.round,
      );
    }
  }

  void _text(Canvas c, String s, Offset o, double width, TextAlign align) {
    final tp = TextPainter(text: TextSpan(text: s, style: label), textDirection: TextDirection.ltr, textAlign: align, maxLines: 1)
      ..layout(minWidth: width, maxWidth: width);
    tp.paint(c, o);
  }

  static double _nice(double v) {
    final p = math.pow(10, (math.log(v) / math.ln10).floor()).toDouble();
    for (final m in [1, 2, 2.5, 5, 10]) {
      if (v <= m * p) return m * p;
    }
    return 10 * p;
  }

  static String _short(double v) => v >= 1000000
      ? '${(v / 1000000).toStringAsFixed(1)}M'
      : v >= 1000
          ? '${(v / 1000).toStringAsFixed(v >= 10000 ? 0 : 1)}k'
          : v.toStringAsFixed(v < 10 && v != v.roundToDouble() ? 1 : 0);

  @override
  bool shouldRepaint(_TrendPainter o) => o.t != t || o.series != series || o.labels != labels;
}

/// Donut with a legend. The total sits in the middle.
class Donut extends StatelessWidget {
  final List<BarItem> parts;
  final String centerLabel;
  const Donut({super.key, required this.parts, required this.centerLabel});

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    final tt = Theme.of(context).textTheme;
    final total = parts.fold<double>(0, (s, p) => s + p.value);
    return Row(children: [
      SizedBox.square(
        dimension: 148,
        child: _Grow(
          builder: (t) => CustomPaint(
            painter: _DonutPainter(parts, total, t, cs.surfaceContainerHighest),
            child: Center(
              child: Column(mainAxisSize: MainAxisSize.min, children: [
                Text(groupDigits(total.round()), style: tabular(emphasized(tt.titleLarge!))),
                Text(centerLabel, style: tt.labelSmall!.copyWith(color: cs.onSurfaceVariant)),
              ]),
            ),
          ),
        ),
      ),
      const SizedBox(width: 20),
      Expanded(
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          for (final p in parts)
            Padding(
              padding: const EdgeInsets.symmetric(vertical: 4),
              child: Row(children: [
                Container(width: 12, height: 12, decoration: BoxDecoration(color: p.color, borderRadius: BorderRadius.circular(4))),
                const SizedBox(width: 8),
                Expanded(child: Text(p.label, style: tt.labelLarge)),
                Text(
                  total == 0 ? '0' : '${groupDigits(p.value.round())}  ${(p.value * 100 / total).toStringAsFixed(0)}%',
                  style: tabular(tt.labelMedium!.copyWith(color: cs.onSurfaceVariant)),
                ),
              ]),
            ),
        ]),
      ),
    ]);
  }
}

class _DonutPainter extends CustomPainter {
  final List<BarItem> parts;
  final double total, t;
  final Color track;
  _DonutPainter(this.parts, this.total, this.t, this.track);

  @override
  void paint(Canvas canvas, Size size) {
    const stroke = 18.0;
    final r = Rect.fromCircle(center: size.center(Offset.zero), radius: size.shortestSide / 2 - stroke / 2);
    canvas.drawArc(r, 0, math.pi * 2, false, Paint()
      ..color = track
      ..style = PaintingStyle.stroke
      ..strokeWidth = stroke);
    if (total == 0) return;
    var start = -math.pi / 2;
    // A small gap between segments, like the Material progress indicators.
    const gap = 0.05;
    for (final p in parts) {
      final sweep = math.pi * 2 * (p.value / total) * t;
      if (sweep > gap) {
        canvas.drawArc(r, start + gap / 2, sweep - gap, false, Paint()
          ..color = p.color
          ..style = PaintingStyle.stroke
          ..strokeWidth = stroke
          ..strokeCap = StrokeCap.round);
      }
      start += sweep;
    }
  }

  @override
  bool shouldRepaint(_DonutPainter o) => o.t != t || o.parts != parts;
}

/// Rounded card that holds one chart, with a title.
class ChartCard extends StatelessWidget {
  final String title;
  final String? sub;
  final Widget child;
  final Widget? trailing;
  const ChartCard({super.key, required this.title, this.sub, required this.child, this.trailing});

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    final tt = Theme.of(context).textTheme;
    return Padding(
      padding: const EdgeInsets.fromLTRB(16, 0, 16, 10),
      child: Container(
        padding: const EdgeInsets.fromLTRB(20, 18, 20, 20),
        decoration: BoxDecoration(color: cs.surfaceContainerLow, borderRadius: BorderRadius.circular(Corners.xl)),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Row(children: [
            Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text(title, style: tt.titleMedium),
                if (sub != null) Text(sub!, style: tt.bodySmall!.copyWith(color: cs.onSurfaceVariant)),
              ]),
            ),
            ?trailing,
          ]),
          const SizedBox(height: 16),
          child,
        ]),
      ),
    );
  }
}
