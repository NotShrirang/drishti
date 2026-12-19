// Touch canvas for drawing boxes.
//
// One finger:
//   - drag on empty space: draw a box
//   - drag inside the selected box: move it
//   - drag a corner bracket of the selected box: resize it
//   - tap: select the smallest box under the finger, or clear the selection
//   - long press on a box: change its class
//   - double tap on empty space: zoom in there, or back out
// Two fingers: pinch to zoom, drag to pan. Never draws.
// "Pan mode" turns one-finger drags into panning too.
//
// While a finger edits, a loupe shows a magnified view of what is under it.
// All box coordinates are 0-1 fractions, so nothing depends on screen size.

import 'dart:math' as math;
import 'dart:ui' as ui;

import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';

import '../../data/models.dart';
import '../theme.dart';
import 'brand.dart';

const double _slop = 8;
const double _cornerHit = 30;
const double _minBoxPx = 12;
const double _maxZoom = 12;
const double _loupeSize = 132;
const double _loupeZoom = 2.6;

enum _Mode { idle, pending, draw, move, resize, pan, pinch }

enum _Target { draw, move, resize, pan }

class AnnotationCanvas extends StatefulWidget {
  final ui.Image image;
  final List<Annotation> boxes;
  final int? selected;
  final bool boxesVisible, labelsVisible, panMode;
  final Color drawColor;

  /// A box waiting for its class (shown dashed while the class sheet is open).
  final Rect? pending;
  final Color Function(Annotation) colorOf;

  /// Extra words after the class name on a box label, or "". Used for the AI admin's results.
  final String Function(Annotation)? tagOf;

  /// Boxes that are gone but should still be seen, dashed (boxes the AI admin deleted).
  /// rect is in 0-1 fractions.
  final List<({Rect rect, String label, Color color})> ghosts;
  final void Function(int?) onSelect;
  final VoidCallback onBeginEdit, onEdited;
  final void Function(Rect norm) onBoxDrawn;
  final void Function(int idx) onLongPress;
  final void Function(bool busy) onBusy;

  /// Space taken by the floating bars. The image fits inside the rest.
  final EdgeInsets insets;
  final Color background, selection;

  const AnnotationCanvas({
    super.key,
    this.insets = EdgeInsets.zero,
    required this.background,
    required this.selection,
    required this.image,
    required this.boxes,
    required this.selected,
    required this.boxesVisible,
    required this.labelsVisible,
    required this.panMode,
    required this.drawColor,
    required this.pending,
    required this.colorOf,
    this.tagOf,
    this.ghosts = const [],
    required this.onSelect,
    required this.onBeginEdit,
    required this.onEdited,
    required this.onBoxDrawn,
    required this.onLongPress,
    required this.onBusy,
  });

  @override
  State<AnnotationCanvas> createState() => AnnotationCanvasState();
}

class AnnotationCanvasState extends State<AnnotationCanvas> with TickerProviderStateMixin {
  Size _vp = Size.zero;
  double _zoom = 1;
  Offset _offset = Offset.zero; // image top-left in viewport pixels
  bool _placed = false;

  // Gesture state.
  final Map<int, Offset> _pointers = {};
  _Mode _mode = _Mode.idle;
  _Target _target = _Target.draw;
  Offset _down = Offset.zero, _finger = Offset.zero;
  Offset _drawStart = Offset.zero; // normalised
  Offset _opposite = Offset.zero; // normalised, for resize
  int _editIdx = -1;
  bool _spoiled = false; // a second finger touched; ignore the rest of this gesture
  bool _longPressed = false;
  DateTime? _lastTap;
  Offset _lastTapPos = Offset.zero;
  double _pinchStartZoom = 1, _pinchStartDist = 1;
  Offset _pinchStartFocal = Offset.zero, _pinchStartOffset = Offset.zero;
  int _downSeq = 0;

  // Animations that answer the user: a new box snaps in, selection brackets grow, the loupe opens.
  late final AnimationController _snap = AnimationController(vsync: this, duration: const Duration(milliseconds: 320));
  late final AnimationController _sel = AnimationController(vsync: this, duration: const Duration(milliseconds: 240));
  late final AnimationController _loupe = AnimationController(vsync: this, duration: const Duration(milliseconds: 180));
  late final AnimationController _zoomAnim =
      AnimationController(vsync: this, duration: const Duration(milliseconds: Motion.spatialMs));
  Animation<double>? _zoomTween;
  Animation<Offset>? _offsetTween;

  @override
  void initState() {
    super.initState();
    _sel.value = 1;
    _zoomAnim.addListener(() {
      if (_zoomTween != null) {
        setState(() {
          _zoom = _zoomTween!.value;
          _offset = _offsetTween!.value;
        });
      }
    });
  }

  @override
  void didUpdateWidget(AnnotationCanvas oldWidget) {
    super.didUpdateWidget(oldWidget);
    final old = oldWidget;
    // Insets changed. Decided in build, where the new viewport size is known: a rotation
    // changes both at once and must not be treated as a bar change.
    if (old.insets != widget.insets && _vp != Size.zero) _insetsFrom ??= _lastInsets;
    final c = calm(context);
    if (widget.boxes.length == old.boxes.length + 1 && widget.selected == widget.boxes.length - 1) {
      c ? _snap.value = 1 : _snap.forward(from: 0);
    }
    if (widget.selected != old.selected && widget.selected != null) {
      c ? _sel.value = 1 : _sel.forward(from: 0);
    }
  }

  @override
  void dispose() {
    _snap.dispose();
    _sel.dispose();
    _loupe.dispose();
    _zoomAnim.dispose();
    super.dispose();
  }

  // ---------------------------------------------------------------------------
  // Geometry
  // ---------------------------------------------------------------------------

  /// The clear area between the floating bars.
  Rect get _area => _areaFor(_vp, widget.insets);
  Rect get _base => _baseFor(_vp, widget.insets);

  Rect _areaFor(Size vp, EdgeInsets ins) {
    final r = ins.deflateRect(Offset.zero & vp);
    // Very small windows (split screen): never let the bars squeeze the image to nothing.
    return r.width < 80 || r.height < 80 ? Offset.zero & vp : r;
  }

  Rect _baseFor(Size vp, EdgeInsets ins) {
    final a = _areaFor(vp, ins);
    final iw = widget.image.width.toDouble(), ih = widget.image.height.toDouble();
    final s = math.min(a.width / iw, a.height / ih);
    return Rect.fromCenter(center: a.center, width: iw * s, height: ih * s);
  }

  /// After a rotation or a bar change: keep the same spot of the image in the middle of
  /// the clear area, at the same zoom. Not zoomed in: just fit the image.
  /// Returns (zoom, offset) for the new layout. Must be called with [_offset]/[_zoom]
  /// still describing the old layout.
  (double, Offset) _keepView(Size oldVp, EdgeInsets oldIns, Size newVp, EdgeInsets newIns) {
    final newBase = _baseFor(newVp, newIns);
    if (!zoomed || oldVp == Size.zero) return (1.0, newBase.topLeft);
    final oldBase = _baseFor(oldVp, oldIns);
    final oldImg = _offset & (oldBase.size * _zoom);
    final c = _areaFor(oldVp, oldIns).center;
    final u = Offset((c.dx - oldImg.left) / oldImg.width, (c.dy - oldImg.top) / oldImg.height);
    final size = newBase.size * _zoom;
    final nc = _areaFor(newVp, newIns).center;
    return (_zoom, _clampFor(Offset(nc.dx - u.dx * size.width, nc.dy - u.dy * size.height), _zoom, newVp, newIns));
  }

  /// Insets the current [_offset] was placed for.
  EdgeInsets _lastInsets = EdgeInsets.zero;

  /// Set when the insets changed since the last build. Holds the insets before the change.
  EdgeInsets? _insetsFrom;

  Rect get _img {
    final b = _base;
    return _offset & (b.size * _zoom);
  }

  /// Image covers the viewport when larger, sits centred when smaller.
  /// Image covers the clear area when larger, sits centred in it when smaller.
  Offset _clamp(Offset off, double zoom) => _clampFor(off, zoom, _vp, widget.insets);

  Offset _clampFor(Offset off, double zoom, Size vp, EdgeInsets ins) {
    final size = _baseFor(vp, ins).size * zoom;
    final a = _areaFor(vp, ins);
    double axis(double v, double s, double lo, double hi) =>
        s <= hi - lo ? lo + (hi - lo - s) / 2 : v.clamp(hi - s, lo);
    return Offset(axis(off.dx, size.width, a.left, a.right), axis(off.dy, size.height, a.top, a.bottom));
  }

  Offset _toNorm(Offset p) {
    final r = _img;
    return Offset((p.dx - r.left) / r.width, (p.dy - r.top) / r.height);
  }

  Rect _boxRect(Annotation a, Rect img) => Rect.fromLTRB(
        img.left + a.left * img.width,
        img.top + a.top * img.height,
        img.left + a.right * img.width,
        img.top + a.bottom * img.height,
      );

  bool _visible(Annotation a) => widget.boxesVisible;

  int? _hitSmallest(Offset p) {
    final img = _img;
    int? best;
    var bestArea = double.infinity;
    for (var i = 0; i < widget.boxes.length; i++) {
      final a = widget.boxes[i];
      if (!_visible(a)) continue;
      final r = _boxRect(a, img).inflate(6);
      if (r.contains(p) && r.width * r.height < bestArea) {
        bestArea = r.width * r.height;
        best = i;
      }
    }
    return best;
  }

  void resetView() {
    _animateTo(1, _clamp(_base.topLeft, 1));
  }

  void _animateTo(double zoom, Offset offset) {
    if (calm(context)) {
      setState(() {
        _zoom = zoom;
        _offset = offset;
      });
      return;
    }
    _zoomTween = Tween(begin: _zoom, end: zoom).animate(CurvedAnimation(parent: _zoomAnim, curve: Motion.spatial));
    _offsetTween = Tween(begin: _offset, end: offset).animate(CurvedAnimation(parent: _zoomAnim, curve: Motion.spatial));
    _zoomAnim.forward(from: 0);
  }

  bool get zoomed => _zoom > 1.01;

  // ---------------------------------------------------------------------------
  // Pointer handling
  // ---------------------------------------------------------------------------

  void _onDown(PointerDownEvent e) {
    if (_zoomAnim.isAnimating) _zoomAnim.stop();
    _pointers[e.pointer] = e.localPosition;
    if (_pointers.length >= 2) {
      // Second finger: whatever one finger was doing becomes a pinch.
      _cancelSingle();
      _spoiled = true;
      _startPinch();
      return;
    }
    if (_spoiled) return;
    _down = e.localPosition;
    _finger = e.localPosition;
    _longPressed = false;
    _mode = _Mode.pending;
    _target = _pickTarget(e.localPosition);
    final seq = ++_downSeq;
    Future.delayed(const Duration(milliseconds: 450), () {
      if (!mounted || seq != _downSeq || _mode != _Mode.pending || _pointers.length != 1) return;
      final hit = _hitSmallest(_down);
      if (hit != null) {
        _longPressed = true;
        _mode = _Mode.idle;
        HapticFeedback.heavyImpact();
        widget.onSelect(hit);
        widget.onLongPress(hit);
      }
    });
  }

  _Target _pickTarget(Offset p) {
    if (widget.panMode) return _Target.pan;
    final s = widget.selected;
    if (s != null && s < widget.boxes.length && _visible(widget.boxes[s])) {
      final r = _boxRect(widget.boxes[s], _img);
      final corners = [r.topLeft, r.topRight, r.bottomLeft, r.bottomRight];
      final opposite = [r.bottomRight, r.bottomLeft, r.topRight, r.topLeft];
      var bestD = _cornerHit;
      var best = -1;
      for (var i = 0; i < 4; i++) {
        final d = (corners[i] - p).distance;
        if (d < bestD) {
          bestD = d;
          best = i;
        }
      }
      if (best >= 0) {
        _editIdx = s;
        _opposite = _toNorm(opposite[best]);
        return _Target.resize;
      }
      if (r.contains(p)) {
        _editIdx = s;
        return _Target.move;
      }
    }
    return _Target.draw;
  }

  void _onMove(PointerMoveEvent e) {
    if (!_pointers.containsKey(e.pointer)) return;
    _pointers[e.pointer] = e.localPosition;
    if (_mode == _Mode.pinch) {
      _updatePinch();
      return;
    }
    if (_spoiled || _longPressed) return;
    final prev = _finger;
    _finger = e.localPosition;
    if (_mode == _Mode.pending) {
      if ((_finger - _down).distance < _slop) return;
      _begin();
    }
    switch (_mode) {
      case _Mode.draw:
        setState(() {});
      case _Mode.pan:
        setState(() => _offset = _clamp(_offset + (_finger - prev), _zoom));
      case _Mode.move:
        final img = _img;
        final a = widget.boxes[_editIdx];
        final dx = (_finger.dx - prev.dx) / img.width, dy = (_finger.dy - prev.dy) / img.height;
        a.xCenter = (a.xCenter + dx).clamp(a.width / 2, 1 - a.width / 2);
        a.yCenter = (a.yCenter + dy).clamp(a.height / 2, 1 - a.height / 2);
        setState(() {});
      case _Mode.resize:
        final img = _img;
        final o = Offset(img.left + _opposite.dx * img.width, img.top + _opposite.dy * img.height);
        final f = Offset(_finger.dx.clamp(img.left, img.right), _finger.dy.clamp(img.top, img.bottom));
        final r = Rect.fromPoints(o, f);
        if (r.width > _minBoxPx && r.height > _minBoxPx) {
          final a = widget.boxes[_editIdx];
          a.width = r.width / img.width;
          a.height = r.height / img.height;
          a.xCenter = ((r.center.dx - img.left) / img.width).clamp(a.width / 2, 1 - a.width / 2);
          a.yCenter = ((r.center.dy - img.top) / img.height).clamp(a.height / 2, 1 - a.height / 2);
        }
        setState(() {});
      default:
        break;
    }
  }

  void _begin() {
    switch (_target) {
      case _Target.draw:
        _mode = _Mode.draw;
        _drawStart = _clampNorm(_toNorm(_down));
        widget.onSelect(null);
      case _Target.move:
        _mode = _Mode.move;
        widget.onBeginEdit();
      case _Target.resize:
        _mode = _Mode.resize;
        widget.onBeginEdit();
      case _Target.pan:
        _mode = _Mode.pan;
    }
    if (_mode != _Mode.pan) {
      widget.onBusy(true);
      calm(context) ? _loupe.value = 1 : _loupe.forward(from: 0);
    }
  }

  Offset _clampNorm(Offset n) => Offset(n.dx.clamp(0.0, 1.0), n.dy.clamp(0.0, 1.0));

  void _onUp(PointerEvent e, {bool cancelled = false}) {
    if (!_pointers.containsKey(e.pointer)) return;
    _pointers.remove(e.pointer);
    if (_mode == _Mode.pinch) {
      if (_pointers.length >= 2) {
        _startPinch();
      } else if (_pointers.isEmpty) {
        _mode = _Mode.idle;
        _spoiled = false;
      }
      return;
    }
    if (_pointers.isNotEmpty) return;
    final wasSpoiled = _spoiled;
    _spoiled = false;
    _downSeq++;
    if (wasSpoiled || _longPressed || cancelled) {
      _finishSingle(commit: !cancelled);
      return;
    }
    if (_mode == _Mode.pending) {
      _mode = _Mode.idle;
      _tap(e.localPosition);
      return;
    }
    _finishSingle(commit: true);
  }

  void _finishSingle({required bool commit}) {
    switch (_mode) {
      case _Mode.draw when commit:
        final img = _img;
        final s = Offset(img.left + _drawStart.dx * img.width, img.top + _drawStart.dy * img.height);
        final end = Offset(_finger.dx.clamp(img.left, img.right), _finger.dy.clamp(img.top, img.bottom));
        final r = Rect.fromPoints(s, end);
        if (r.width > _minBoxPx && r.height > _minBoxPx) {
          widget.onBoxDrawn(Rect.fromPoints(_drawStart, _clampNorm(_toNorm(end))));
        }
      case _Mode.move || _Mode.resize:
        widget.onEdited();
      default:
        break;
    }
    if (_mode != _Mode.idle && _mode != _Mode.pending && _mode != _Mode.pan) widget.onBusy(false);
    _mode = _Mode.idle;
    _loupe.reverse();
    setState(() {});
  }

  void _cancelSingle() {
    _downSeq++;
    if (_mode == _Mode.move || _mode == _Mode.resize) widget.onEdited();
    if (_mode == _Mode.draw || _mode == _Mode.move || _mode == _Mode.resize) widget.onBusy(false);
    _mode = _Mode.idle;
    _loupe.value = 0;
  }

  void _tap(Offset p) {
    final now = DateTime.now();
    final hit = _hitSmallest(p);
    final isDouble =
        _lastTap != null && now.difference(_lastTap!).inMilliseconds < 300 && (p - _lastTapPos).distance < 30;
    _lastTap = now;
    _lastTapPos = p;
    if (hit != null) {
      widget.onSelect(hit);
      return;
    }
    widget.onSelect(null);
    if (isDouble) {
      _lastTap = null;
      if (zoomed) {
        resetView();
      } else {
        // Zoom 2.5x keeping the tapped point under the finger.
        const z = 2.5;
        final img = _img;
        final u = Offset((p.dx - img.left) / img.width, (p.dy - img.top) / img.height);
        final size = _base.size * z;
        _animateTo(z, _clamp(Offset(p.dx - u.dx * size.width, p.dy - u.dy * size.height), z));
      }
    }
  }

  void _startPinch() {
    final pts = _pointers.values.take(2).toList();
    _mode = _Mode.pinch;
    _pinchStartFocal = (pts[0] + pts[1]) / 2;
    _pinchStartDist = math.max(1, (pts[0] - pts[1]).distance);
    _pinchStartZoom = _zoom;
    _pinchStartOffset = _offset;
  }

  void _updatePinch() {
    if (_pointers.length < 2) return;
    final pts = _pointers.values.take(2).toList();
    final focal = (pts[0] + pts[1]) / 2;
    final dist = math.max(1.0, (pts[0] - pts[1]).distance);
    final z = (_pinchStartZoom * dist / _pinchStartDist).clamp(1.0, _maxZoom);
    final k = z / _pinchStartZoom;
    final off = focal - (_pinchStartFocal - _pinchStartOffset) * k;
    setState(() {
      _zoom = z;
      _offset = _clamp(off, z);
    });
  }

  // ---------------------------------------------------------------------------

  @override
  Widget build(BuildContext context) {
    return LayoutBuilder(builder: (context, cons) {
      final vp = cons.biggest;
      if (vp != _vp) {
        // Rotation or window resize. Place the image for the new layout right here, so
        // the very first frame after rotating is already correct. No jump, no animation.
        if (_zoomAnim.isAnimating) _zoomAnim.stop();
        final (z, off) = _placed ? _keepView(_vp, _lastInsets, vp, widget.insets) : (1.0, _baseFor(vp, widget.insets).topLeft);
        _vp = vp;
        _lastInsets = widget.insets;
        _zoom = z;
        _offset = off;
        _placed = true;
        // An edit in progress belongs to the old layout. Finish it cleanly after this
        // frame (it notifies the app, which is not allowed during build).
        if (_mode != _Mode.idle) {
          WidgetsBinding.instance.addPostFrameCallback((_) {
            if (mounted && _mode != _Mode.idle) _cancelSingle();
          });
        }
        _pointers.clear();
        _insetsFrom = null;
      } else if (_insetsFrom != null) {
        // Same screen, a bar appeared or went away (the flag banner): glide to the new place.
        final target = _keepView(_vp, _insetsFrom!, _vp, widget.insets);
        _insetsFrom = null;
        WidgetsBinding.instance.addPostFrameCallback((_) {
          if (!mounted) return;
          _lastInsets = widget.insets;
          _animateTo(target.$1, target.$2);
        });
      }
      return Listener(
        behavior: HitTestBehavior.opaque,
        onPointerDown: _onDown,
        onPointerMove: _onMove,
        onPointerUp: _onUp,
        onPointerCancel: (e) => _onUp(e, cancelled: true),
        child: AnimatedBuilder(
          animation: Listenable.merge([_snap, _sel, _loupe]),
          builder: (_, _) => CustomPaint(
            size: vp,
            painter: _ScenePainter(
              image: widget.image,
              img: _img,
              boxes: widget.boxes,
              selected: widget.selected,
              boxesVisible: widget.boxesVisible,
              labelsVisible: widget.labelsVisible,
              colorOf: widget.colorOf,
              tagOf: widget.tagOf,
              ghosts: widget.ghosts,
              drawColor: widget.drawColor,
              drawing: _mode == _Mode.draw ? (_drawStart, _toNorm(_finger)) : null,
              pending: widget.pending,
              snap: Motion.spatialFast.transform(_snap.value),
              snapping: _snap.isAnimating,
              sel: Motion.spatialFast.transform(_sel.value),
              loupe: Motion.spatialFast.transform(_loupe.value),
              finger: _finger,
              background: widget.background,
              selection: widget.selection,
              area: _area,
            ),
          ),
        ),
      );
    });
  }
}

class _ScenePainter extends CustomPainter {
  final ui.Image image;
  final Rect img;
  final List<Annotation> boxes;
  final int? selected;
  final bool boxesVisible, labelsVisible, snapping;
  final Color Function(Annotation) colorOf;
  final String Function(Annotation)? tagOf;
  final List<({Rect rect, String label, Color color})> ghosts;
  final Color drawColor;
  final (Offset, Offset)? drawing;
  final Rect? pending;
  final double snap, sel, loupe;
  final Offset finger;
  final Color background, selection;
  final Rect area;

  _ScenePainter({
    required this.background,
    required this.selection,
    required this.area,
    required this.image,
    required this.img,
    required this.boxes,
    required this.selected,
    required this.boxesVisible,
    required this.labelsVisible,
    required this.colorOf,
    required this.tagOf,
    required this.ghosts,
    required this.drawColor,
    required this.drawing,
    required this.pending,
    required this.snap,
    required this.snapping,
    required this.sel,
    required this.loupe,
    required this.finger,
  });

  @override
  void paint(Canvas canvas, Size size) {
    canvas.drawRect(Offset.zero & size, Paint()..color = background);
    _scene(canvas, img, labels: labelsVisible, strokeScale: 1);

    if (loupe > 0.01) _drawLoupe(canvas, size);
  }

  Rect _norm(Rect n, Rect im) => Rect.fromLTRB(
        im.left + n.left * im.width,
        im.top + n.top * im.height,
        im.left + n.right * im.width,
        im.top + n.bottom * im.height,
      );

  void _scene(Canvas canvas, Rect im, {required bool labels, required double strokeScale}) {
    final src = Rect.fromLTWH(0, 0, image.width.toDouble(), image.height.toDouble());
    canvas.drawImageRect(image, src, im, Paint()..filterQuality = FilterQuality.medium);

    if (boxesVisible) {
      for (final g in ghosts) {
        final r = _norm(g.rect, im);
        _dashed(canvas, r, g.color, 2 * strokeScale);
        if (labels) _label(canvas, im, r, g.label, g.color, strokeScale);
      }
      for (var i = 0; i < boxes.length; i++) {
        if (i == selected) continue; // drawn last, on top
        _box(canvas, im, i, labels, strokeScale);
      }
      final s = selected;
      if (s != null && s < boxes.length) _box(canvas, im, s, labels, strokeScale);
    }

    // Box being drawn, or a box waiting for its class: dashed in the current class colour.
    final d = drawing;
    if (d != null) _dashed(canvas, _norm(Rect.fromPoints(d.$1, d.$2), im), drawColor, 2 * strokeScale);
    final p = pending;
    if (p != null) _dashed(canvas, _norm(p, im), drawColor, 2 * strokeScale);
  }

  void _box(Canvas canvas, Rect im, int i, bool labels, double k) {
    final a = boxes[i];
    var r = Rect.fromLTRB(
      im.left + a.left * im.width,
      im.top + a.top * im.height,
      im.left + a.right * im.width,
      im.top + a.bottom * im.height,
    );
    final color = colorOf(a);
    final isSel = i == selected;
    final isNew = snapping && isSel && i == boxes.length - 1;
    if (isNew) {
      // Snap in: start 10% bigger and settle onto the drawn size.
      final g = 1 + 0.1 * (1 - snap);
      r = Rect.fromCenter(center: r.center, width: r.width * g, height: r.height * g);
    }
    canvas.drawRect(r, Paint()..color = color.withValues(alpha: isSel ? 0.16 : 0.07));
    if (isNew) {
      canvas.drawRect(r, Paint()..color = Colors.white.withValues(alpha: 0.35 * (1 - snap).clamp(0, 1)));
    }
    canvas.drawRect(
      r,
      Paint()
        ..color = color
        ..style = PaintingStyle.stroke
        ..strokeWidth = (isSel ? 2.5 : 2) * k,
    );
    if (isSel) {
      // Corner brackets are the resize handles. Same shape as the Drishti mark.
      paintBrackets(canvas, r.inflate(3 * k), selection, 16 * k * sel, 4.5 * k);
    }
    if (labels) {
      final warn = a.hasQualityIssue ? '  ⚠ ${a.qualityStatus.replaceAll('_', ' ')}' : '';
      final tag = tagOf?.call(a) ?? '';
      _label(canvas, im, r, '${a.className}${tag.isEmpty ? '' : ': $tag'}$warn', color, k);
    }
  }

  void _label(Canvas canvas, Rect im, Rect r, String text, Color color, double k) {
    final tp = TextPainter(
      text: TextSpan(text: text, style: gsf(11.5 * k, 15 * k, weight: 650, rond: 40, color: onColor(color))),
      textDirection: TextDirection.ltr,
      maxLines: 1,
    )..layout();
    final h = tp.height + 4 * k;
    final top = r.top - h >= math.max(im.top, 0) ? r.top - h : math.max(r.top, 0.0);
    // When zoomed in, a box can start off-screen. Keep its label on screen.
    final left = math.max(r.left, 0.0);
    final chip = RRect.fromRectAndCorners(
      Rect.fromLTWH(left, top, tp.width + 10 * k, h),
      topLeft: Radius.circular(4 * k),
      topRight: Radius.circular(4 * k),
      bottomRight: Radius.circular(4 * k),
    );
    canvas.drawRRect(chip, Paint()..color = color);
    tp.paint(canvas, Offset(left + 5 * k, top + 2 * k));
  }

  void _dashed(Canvas canvas, Rect r, Color color, double w) {
    final p = Paint()
      ..color = color
      ..strokeWidth = w
      ..style = PaintingStyle.stroke;
    canvas.drawRect(r, Paint()..color = color.withValues(alpha: 0.12));
    final path = Path()..addRect(r);
    for (final m in path.computeMetrics()) {
      var dist = 0.0;
      while (dist < m.length) {
        canvas.drawPath(m.extractPath(dist, math.min(dist + 7, m.length)), p);
        dist += 12;
      }
    }
  }

  /// Magnified view of the area under the finger, in the corner away from it.
  void _drawLoupe(Canvas canvas, Size size) {
    // [loupe] comes off a spring, so it can overshoot 1 a little. The size may bounce,
    // the opacities are clamped.
    final t = loupe;
    final a = t.clamp(0.0, 1.0);
    const m = 16.0;
    final top = area.top + m;
    final left = finger.dx < size.width / 2 && finger.dy < top + _loupeSize + 60;
    final centre = Offset(left ? size.width - m - _loupeSize / 2 : m + _loupeSize / 2, top + _loupeSize / 2);
    final radius = _loupeSize / 2 * (0.6 + 0.4 * t);
    // Place the magnified image so the finger point lands on the loupe centre.
    final u = Offset((finger.dx - img.left) / img.width, (finger.dy - img.top) / img.height);
    final big = Size(img.width * _loupeZoom, img.height * _loupeZoom);
    final bigRect = Offset(centre.dx - u.dx * big.width, centre.dy - u.dy * big.height) & big;

    canvas.drawCircle(centre.translate(0, 3), radius + 3, Paint()..color = Colors.black.withValues(alpha: 0.35 * a));
    canvas.save();
    canvas.clipPath(Path()..addOval(Rect.fromCircle(center: centre, radius: radius)));
    canvas.drawRect(Rect.fromCircle(center: centre, radius: radius), Paint()..color = background);
    _scene(canvas, bigRect, labels: false, strokeScale: 1);
    // Crosshair: the exact point under the finger.
    final ch = Paint()
      ..color = Colors.white
      ..strokeWidth = 1;
    canvas.drawLine(centre.translate(-radius, 0), centre.translate(-6, 0), ch);
    canvas.drawLine(centre.translate(6, 0), centre.translate(radius, 0), ch);
    canvas.drawLine(centre.translate(0, -radius), centre.translate(0, -6), ch);
    canvas.drawLine(centre.translate(0, 6), centre.translate(0, radius), ch);
    canvas.restore();
    canvas.drawCircle(
      centre,
      radius,
      Paint()
        ..color = Colors.white.withValues(alpha: a)
        ..style = PaintingStyle.stroke
        ..strokeWidth = 2.5,
    );
  }

  @override
  bool shouldRepaint(_ScenePainter o) => true;
}
