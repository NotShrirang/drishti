// Line charts for model training: one number per epoch, one or more lines. Used by the
// run page (each number of one run) and by Compare (one number of many runs).

import 'dart:math' as math;

import 'package:fl_chart/fl_chart.dart'
    show
        AxisTitles,
        ExtraLinesData,
        FlBorderData,
        FlClipData,
        FlDotData,
        FlGridData,
        FlLine,
        FlSpot,
        FlTitlesData,
        LineBarSpot,
        LineChart,
        LineChartBarData,
        LineChartData,
        LineTouchData,
        LineTouchTooltipData,
        LineTooltipItem,
        SideTitleWidget,
        SideTitles,
        VerticalLine;
import 'package:material_ui/material_ui.dart';

import '../../data/api.dart';
import '../theme.dart';
import 'training_parts.dart';

/// One line of a chart: the value of [key] in each metrics row.
class ChartLine {
  final String key;
  final String label;
  final Color color;
  final bool dashed;
  const ChartLine(this.key, this.label, this.color, {this.dashed = false});
}

/// One chart of the run page: a title, its lines, and 1 as the top for shares.
class ChartPanel {
  final String title;
  final List<ChartLine> lines;
  final double? maxY;
  const ChartPanel(this.title, this.lines, {this.maxY});
}

class ChartSection {
  final String title;
  final String hint;
  final List<ChartPanel> panels;
  const ChartSection(this.title, this.hint, this.panels);
}

const _blue = Color(0xFF2563EB), _amber = Color(0xFFD97706), _violet = Color(0xFF7C3AED);
const _green = Color(0xFF16A34A), _cyan = Color(0xFF0891B2), _pink = Color(0xFFDB2777);
const _orange = Color(0xFFEA580C), _slate = Color(0xFF64748B);

/// Colours for many runs in one chart.
const runColors = [
  Color(0xFF2563EB), Color(0xFFD97706), Color(0xFF16A34A), Color(0xFFDB2777), Color(0xFF7C3AED),
  Color(0xFF0891B2), Color(0xFFEA580C), Color(0xFF4F46E5), Color(0xFF65A30D), Color(0xFFBE123C),
];

const _accuracyHint = 'Higher is better. The dashed line marks the best epoch.';
const _lossHint = 'Lower is better. When the validation line goes up while the train line still goes down, '
    'the model is overfitting.';

/// The charts of a box model, like the web page.
const detectSections = [
  ChartSection('Accuracy on the validation images', _accuracyHint, [
    ChartPanel('mAP50-95', [ChartLine('metrics/mAP50-95(B)', 'mAP50-95', _green)], maxY: 1),
    ChartPanel('mAP50', [ChartLine('metrics/mAP50(B)', 'mAP50', _cyan)], maxY: 1),
    ChartPanel('Precision', [ChartLine('metrics/precision(B)', 'Precision', _pink)], maxY: 1),
    ChartPanel('Recall', [ChartLine('metrics/recall(B)', 'Recall', _orange)], maxY: 1),
  ]),
  ChartSection('Loss', _lossHint, [
    ChartPanel('Box loss', [
      ChartLine('train/box_loss', 'Train', _blue),
      ChartLine('val/box_loss', 'Validation', _blue, dashed: true),
    ]),
    ChartPanel('Class loss', [
      ChartLine('train/cls_loss', 'Train', _amber),
      ChartLine('val/cls_loss', 'Validation', _amber, dashed: true),
    ]),
    ChartPanel('DFL loss', [
      ChartLine('train/dfl_loss', 'Train', _violet),
      ChartLine('val/dfl_loss', 'Validation', _violet, dashed: true),
    ]),
  ]),
  ChartSection('Training process', '', [
    ChartPanel('Learning rate', [ChartLine('lr/pg0', 'Group 0', _blue), ChartLine('lr/pg1', 'Group 1', _amber), ChartLine('lr/pg2', 'Group 2', _violet)]),
    ChartPanel('Seconds per epoch', [ChartLine('epoch_seconds', 'Seconds', _slate)]),
  ]),
];

/// A classifier has accuracy instead of mAP, and one loss.
const classifySections = [
  ChartSection('Accuracy on the validation images', _accuracyHint, [
    ChartPanel('Top-1 accuracy', [ChartLine('metrics/accuracy_top1', 'Top-1 accuracy', _green)], maxY: 1),
    ChartPanel('Top-5 accuracy', [ChartLine('metrics/accuracy_top5', 'Top-5 accuracy', _cyan)], maxY: 1),
  ]),
  ChartSection('Loss', _lossHint, [
    ChartPanel('Loss', [ChartLine('train/loss', 'Train', _blue), ChartLine('val/loss', 'Validation', _blue, dashed: true)]),
  ]),
  ChartSection('Training process', '', [
    ChartPanel('Learning rate', [ChartLine('lr/pg0', 'Group 0', _blue), ChartLine('lr/pg1', 'Group 1', _amber), ChartLine('lr/pg2', 'Group 2', _violet)]),
    ChartPanel('Seconds per epoch', [ChartLine('epoch_seconds', 'Seconds', _slate)]),
  ]),
];

/// The metrics rows with the time of each epoch added ("epoch_seconds"). results.csv
/// only has the time since the start.
List<J> withEpochSeconds(List<J> rows) {
  final out = <J>[];
  for (var i = 0; i < rows.length; i++) {
    final row = Map<String, dynamic>.of(rows[i].m);
    final t = row['time'];
    if (t is num) {
      final before = i > 0 ? rows[i - 1]['time'] : null;
      final s = t - (before is num ? before : 0);
      // "time" starts again from zero when a run continues from a checkpoint.
      if (s > 0) row['epoch_seconds'] = s;
    }
    out.add(J(row));
  }
  return out;
}

/// The points of [key] in [rows], by epoch.
List<FlSpot> spotsOf(List<J> rows, String key) => [
      for (final r in rows)
        if (r[key] is num && (r[key] as num).isFinite) FlSpot(r.d('epoch'), (r[key] as num).toDouble()),
    ];

/// A line chart of numbers per epoch. [lines] pairs each line with its points.
/// [bestEpoch] draws a dashed mark. [maxY] fixes the top, for shares from 0 to 1.
class EpochChart extends StatelessWidget {
  final List<(ChartLine, List<FlSpot>)> lines;
  final double? maxY;
  final double? bestEpoch;
  final double height;
  final bool legend;
  const EpochChart({super.key, required this.lines, this.maxY, this.bestEpoch, this.height = 180, this.legend = true});

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    final tt = Theme.of(context).textTheme;
    final small = tt.labelSmall!.copyWith(color: cs.onSurfaceVariant);
    final shown = lines.where((l) => l.$2.isNotEmpty).toList();
    if (shown.isEmpty) {
      return SizedBox(
        height: 60,
        child: Center(child: Text('No numbers yet', style: tt.bodyMedium!.copyWith(color: cs.onSurfaceVariant))),
      );
    }
    var lo = double.infinity, hi = -double.infinity, x0 = double.infinity, x1 = -double.infinity;
    for (final (_, spots) in shown) {
      for (final s in spots) {
        lo = math.min(lo, s.y);
        hi = math.max(hi, s.y);
        x0 = math.min(x0, s.x);
        x1 = math.max(x1, s.x);
      }
    }
    // Shares from 0 to 1 keep 0 to 1 when they are near it. Other numbers zoom to the data.
    double minY, topY;
    if (maxY != null && lo >= 0 && hi <= maxY!) {
      minY = 0;
      topY = maxY!;
    } else {
      final pad = hi == lo ? (hi.abs() * 0.1 + 0.001) : (hi - lo) * 0.08;
      minY = lo - pad;
      topY = hi + pad;
      if (lo >= 0 && minY < 0) minY = 0;
    }
    if (x1 == x0) x1 = x0 + 1;
    return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      SizedBox(
        height: height,
        child: LineChart(
          LineChartData(
            minX: x0,
            maxX: x1,
            minY: minY,
            maxY: topY,
            clipData: const FlClipData.all(),
            gridData: FlGridData(
              drawVerticalLine: false,
              getDrawingHorizontalLine: (_) => FlLine(color: cs.outlineVariant.withValues(alpha: 0.5), strokeWidth: 1),
            ),
            borderData: FlBorderData(show: false),
            titlesData: FlTitlesData(
              topTitles: const AxisTitles(),
              rightTitles: const AxisTitles(),
              leftTitles: AxisTitles(
                sideTitles: SideTitles(
                  showTitles: true,
                  reservedSize: 44,
                  getTitlesWidget: (v, meta) => SideTitleWidget(meta: meta, child: Text(_short(v), style: small)),
                ),
              ),
              bottomTitles: AxisTitles(
                sideTitles: SideTitles(
                  showTitles: true,
                  reservedSize: 24,
                  interval: _xStep(x1 - x0),
                  getTitlesWidget: (v, meta) =>
                      v != v.roundToDouble() ? const SizedBox.shrink() : SideTitleWidget(meta: meta, child: Text(v.toInt().toString(), style: small)),
                ),
              ),
            ),
            extraLinesData: ExtraLinesData(verticalLines: [
              if (bestEpoch != null && bestEpoch! >= x0 && bestEpoch! <= x1)
                VerticalLine(x: bestEpoch!, color: cs.verified, strokeWidth: 1, dashArray: const [4, 4]),
            ]),
            lineTouchData: LineTouchData(
              touchTooltipData: LineTouchTooltipData(
                getTooltipColor: (_) => cs.inverseSurface,
                fitInsideHorizontally: true,
                fitInsideVertically: true,
                getTooltipItems: (List<LineBarSpot> spots) => [
                  for (final (i, s) in spots.indexed)
                    LineTooltipItem(
                      '${i == 0 ? 'Epoch ${s.x.toInt()}\n' : ''}${shown[s.barIndex].$1.label}: ${fmtMetric(s.y)}',
                      tt.labelMedium!.copyWith(color: cs.onInverseSurface),
                      textAlign: TextAlign.left,
                    ),
                ],
              ),
            ),
            lineBarsData: [
              for (final (l, spots) in shown)
                LineChartBarData(
                  spots: spots,
                  color: l.color,
                  barWidth: 2,
                  isCurved: false,
                  dotData: FlDotData(show: spots.length == 1),
                  dashArray: l.dashed ? const [5, 4] : null,
                ),
            ],
          ),
          duration: motion(context, Motion.effectsMs),
        ),
      ),
      if (legend && shown.length > 1) ...[
        const SizedBox(height: 8),
        Wrap(spacing: 14, runSpacing: 6, children: [
          for (final (l, _) in shown)
            Row(mainAxisSize: MainAxisSize.min, children: [
              Container(width: 14, height: 3, color: l.color),
              const SizedBox(width: 6),
              Text(l.label, style: tt.labelMedium),
            ]),
        ]),
      ],
    ]);
  }

  static double _xStep(double span) {
    if (span <= 10) return 1;
    if (span <= 25) return 5;
    if (span <= 60) return 10;
    if (span <= 150) return 25;
    if (span <= 300) return 50;
    return (span / 6).ceilToDouble();
  }

  static String _short(double v) {
    final a = v.abs();
    if (a == 0) return '0';
    if (a >= 1000) return '${(v / 1000).toStringAsFixed(1)}k';
    if (a >= 10) return v.toStringAsFixed(0);
    if (a >= 1) return v.toStringAsFixed(1);
    if (a >= 0.01) return v.toStringAsFixed(2);
    return v.toStringAsExponential(0);
  }
}
