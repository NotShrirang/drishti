// Annotate screen, Material 3 Expressive: the image fills the screen and the controls
// float over it. A top bar, a strip of class chips, a pill toolbar and a Save FAB.
// On Android 17 the floating surfaces are frosted glass. Elsewhere they are solid.

import 'package:material_ui/material_ui.dart';

import '../../app_state.dart';
import '../../data/models.dart';
import '../../data/store.dart';
import '../../main.dart';
import '../theme.dart';
import '../widgets/annotation_canvas.dart';
import '../widgets/brand.dart';
import '../widgets/page.dart';
import 'ai_sheet.dart';
import 'merge_conflict_sheet.dart';

class AnnotateScreen extends StatefulWidget {
  const AnnotateScreen({super.key});

  @override
  State<AnnotateScreen> createState() => _AnnotateScreenState();
}

class _AnnotateScreenState extends State<AnnotateScreen> {
  bool _panMode = false;
  Rect? _pending;
  GlobalKey<AnnotationCanvasState> _canvasKey = GlobalKey();
  int _keySeq = -1;

  /// Height of the flag banner. The only measured size: it depends on the reason text.
  double _bannerH = 0;

  // Fixed sizes of the floating controls. Known up front, so the first frame after a
  // rotation already places the image right.
  static const _barH = 64.0, _stripH = 56.0, _fab = 68.0, _gap = 10.0, _m = 12.0;
  static const _toolW = 60.0, _sideW = 196.0;

  Color _colorOf(Annotation a) => parseColor(a.classColor, a.classId);

  Future<void> _onBoxDrawn(AppState app, Rect r) async {
    final classes = app.classes;
    if (classes.isEmpty) {
      app.showHint('This batch has no classes yet. Ask your admin to add them.');
      return;
    }
    final cur = app.currentClass;
    if (cur != null && cur < classes.length) {
      app.addBox(r, cur);
      return;
    }
    if (classes.length == 1) {
      app.addBox(r, 0);
      return;
    }
    setState(() => _pending = r);
    final ci = await showClassSheet(context, classes, title: 'Choose a class for this box');
    if (!mounted) return;
    setState(() => _pending = null);
    if (ci != null) app.addBox(r, ci);
  }

  Future<void> _changeClass(AppState app, int idx) async {
    if (idx >= app.boxes.length) return;
    final current = app.classes.indexWhere((c) => c.id == app.boxes[idx].classLabel);
    final ci = await showClassSheet(context, app.classes, title: 'Change the class', current: current);
    if (ci != null) {
      app.setBoxClass(idx, ci);
      app.currentClass = ci;
    }
  }

  @override
  Widget build(BuildContext context) {
    final app = AppScope.of(context);
    final cs = Theme.of(context).colorScheme;
    if (_keySeq != app.imageSeq) {
      _keySeq = app.imageSeq;
      _canvasKey = GlobalKey();
    }
    final classes = app.classes;
    final drawColor = app.currentClass != null && app.currentClass! < classes.length
        ? parseColor(classes[app.currentClass!].color, classes[app.currentClass!].classId)
        : cs.selectionMark;

    final mq = MediaQuery.of(context);
    final pad = mq.padding;
    final land = mq.size.width > mq.size.height;
    final topH = pad.top + _barH;
    final top = topH + _bannerH;
    // Space the floating controls take, for each orientation.
    final insets = land
        ? EdgeInsets.fromLTRB(pad.left + _m + _toolW + 8, top + 8, pad.right + _m + _sideW + 8, pad.bottom + _m)
        : EdgeInsets.fromLTRB(8, top + 8, 8, pad.bottom + _m + _fab + _gap + _stripH + 8);

    Widget stage;
    if (app.image != null && !app.imageLoading) {
      stage = AnnotationCanvas(
        key: _canvasKey,
        insets: insets,
        background: cs.surfaceContainerLowest,
        selection: cs.selectionMark,
        image: app.image!,
        boxes: app.boxes,
        selected: app.selected,
        boxesVisible: app.boxesVisible,
        labelsVisible: app.labelsVisible,
        // A classification image has no boxes to draw, so one finger always moves it.
        panMode: _panMode || app.isClassification,
        drawColor: drawColor,
        pending: _pending,
        // While the AI admin's colours are on, a box has its result's colour, or grey when
        // there is no result (so a green class is never read as "correct").
        colorOf: (a) => app.aiColours ? (aiStateColor(app.aiBoxOf(a)?.shownState ?? '') ?? aiNone) : _colorOf(a),
        tagOf: (a) => app.aiBoxOf(a)?.tag ?? '',
        ghosts: [
          if (app.aiColours)
            for (final f in app.ai!.fixes)
              if (f.kind == 'delete' && f.corners.length == 4)
                (
                  rect: Rect.fromLTRB(f.corners[0], f.corners[1], f.corners[2], f.corners[3]),
                  label: '${f.from}: deleted by AI',
                  color: aiWrong,
                ),
        ],
        onSelect: app.select,
        onBeginEdit: app.pushUndo,
        onEdited: app.markChanged,
        onBoxDrawn: (r) => _onBoxDrawn(app, r),
        onLongPress: (i) => _changeClass(app, i),
        onBusy: (b) => app.canvasBusy = b,
      );
    } else if (app.imageError != null) {
      stage = _StageError(text: app.imageError!, offline: app.imageErrorOffline, onRetry: app.retryImage);
    } else {
      stage = const Center(child: ExpressiveLoader(size: 64, contained: true));
    }
    final stageKey = app.image != null && !app.imageLoading ? 'img${app.imageSeq}' : (app.imageError != null ? 'err' : 'load');

    return PopScope(
      // The screen pops normally. Leaving saves the image and reloads the list.
      onPopInvokedWithResult: (didPop, _) {
        if (didPop) app.leaveAnnotate();
      },
      child: Scaffold(
        backgroundColor: cs.surfaceContainerLowest,
        body: Stack(children: [
          Positioned.fill(
            child: AnimatedSwitcher(
              duration: motion(context, Motion.spatialMs),
              reverseDuration: motion(context, 220),
              switchInCurve: Motion.spatial,
              layoutBuilder: (cur, prev) => Stack(fit: StackFit.expand, children: [...prev, ?cur]),
              transitionBuilder: (c, a) => SharedAxis(
                animation: a,
                direction: app.imageDirection,
                distance: MediaQuery.sizeOf(context).width * 0.2,
                child: c,
              ),
              child: KeyedSubtree(key: ValueKey(stageKey), child: stage),
            ),
          ),
          // ----- top: bar, then the flag banner under it -----
          Positioned(
            top: 0,
            left: 0,
            right: 0,
            child: _TopBar(
              app: app,
              panMode: _panMode,
              onPan: () => setState(() => _panMode = !_panMode),
              onFit: () => _canvasKey.currentState?.resetView(),
            ),
          ),
          Positioned(
            top: topH,
            left: pad.left,
            right: pad.right,
            child: _ReportHeight(
              onHeight: (h) => setState(() => _bannerH = h),
              child: Column(mainAxisSize: MainAxisSize.min, children: [
                _FlagBanner(app: app),
                AnimatedSize(
                  duration: motion(context, Motion.spatialMs),
                  curve: Motion.spatial,
                  child: AIStrip(app: app),
                ),
              ]),
            ),
          ),
          Positioned(top: top + 12, left: 0, right: 0, child: Center(child: _HintPill(text: app.hint))),
          // ----- controls: along the bottom in portrait, down the sides in landscape -----
          if (!land)
            Positioned(
              left: pad.left + _m,
              right: pad.right + _m,
              bottom: pad.bottom + _m,
              child: Column(mainAxisSize: MainAxisSize.min, children: [
                SizedBox(height: _stripH, child: _ClassStrip(app: app, axis: Axis.horizontal)),
                const SizedBox(height: _gap),
                SizedBox(
                  height: _fab,
                  child: Row(mainAxisAlignment: MainAxisAlignment.center, children: [
                    Flexible(child: _FloatingToolbar(app: app, axis: Axis.horizontal, onBoxes: () => showBoxesSheet(context, app))),
                    // Classification saves on the tap on a class, so it needs no Save button.
                    if (!app.isClassification) ...[
                      const SizedBox(width: _gap),
                      _SaveFab(app: app),
                    ],
                  ]),
                ),
              ]),
            )
          else ...[
            Positioned(
              left: pad.left + _m,
              top: top + _m,
              bottom: pad.bottom + _m,
              width: _toolW,
              child: Center(
                child: _FloatingToolbar(app: app, axis: Axis.vertical, onBoxes: () => showBoxesSheet(context, app)),
              ),
            ),
            Positioned(
              right: pad.right + _m,
              top: top + _m,
              bottom: pad.bottom + _m,
              width: _sideW,
              child: Column(crossAxisAlignment: CrossAxisAlignment.end, children: [
                Expanded(child: _ClassStrip(app: app, axis: Axis.vertical)),
                if (!app.isClassification) ...[
                  const SizedBox(height: _gap),
                  _SaveFab(app: app),
                ],
              ]),
            ),
          ],
        ]),
      ),
    );
  }
}

/// Tells the parent how tall its child is. Used for the flag banner, whose height
/// depends on the text.
class _ReportHeight extends StatefulWidget {
  final Widget child;
  final void Function(double) onHeight;
  const _ReportHeight({required this.child, required this.onHeight});

  @override
  State<_ReportHeight> createState() => _ReportHeightState();
}

class _ReportHeightState extends State<_ReportHeight> {
  double _last = -1;

  void _check() {
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted) return;
      final h = (context.findRenderObject() as RenderBox?)?.size.height ?? 0;
      if ((h - _last).abs() > 0.5) {
        _last = h;
        widget.onHeight(h);
      }
    });
  }

  @override
  Widget build(BuildContext context) {
    _check();
    return NotificationListener<SizeChangedLayoutNotification>(
      onNotification: (_) {
        _check();
        return false;
      },
      child: SizeChangedLayoutNotifier(child: widget.child),
    );
  }
}

class _TopBar extends StatelessWidget {
  final AppState app;
  final bool panMode;
  final VoidCallback onPan, onFit;
  const _TopBar({required this.app, required this.panMode, required this.onPan, required this.onFit});

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    final tt = Theme.of(context).textTheme;
    final l = app.list;
    final n = ((l?.page ?? 1) - 1) * pageSize + app.index + 1;
    final total = l?.data?.totalCount ?? app.pageItems.length;
    final name = app.detail?.filename ?? (app.index < app.pageItems.length ? app.pageItems[app.index].filename : '');
    return Glass(
      color: cs.surfaceContainer,
      tint: 0.72,
      child: SafeArea(
        bottom: false,
        child: SizedBox(
          height: 64,
          child: Row(children: [
            const SizedBox(width: 4),
            IconButton(
              tooltip: 'Back to the list',
              icon: const Icon(Icons.arrow_back_rounded),
              onPressed: () => Navigator.of(context).maybePop(),
            ),
            Expanded(
              child: Column(mainAxisAlignment: MainAxisAlignment.center, crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text(name, style: tt.titleMedium, maxLines: 1, overflow: TextOverflow.ellipsis),
                Text(
                  [
                    '${groupDigits(n)} of ${groupDigits(total)}',
                    if (app.isAdmin && app.detail?.assignedToName != null) app.detail!.assignedToName!,
                  ].join(', '),
                  style: tabular(tt.bodySmall!.copyWith(color: cs.onSurfaceVariant)),
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                ),
              ]),
            ),
            _SaveState(app: app),
            if (app.isAdmin && app.detail != null)
              AnimatedSwitcher(
                duration: motion(context, Motion.fastMs),
                transitionBuilder: (c, a) => ScaleTransition(scale: a, child: c),
                child: app.detail!.verificationStatus == 'verified'
                    ? Padding(
                        key: const ValueKey('v'),
                        padding: const EdgeInsets.symmetric(horizontal: 8),
                        child: Icon(Icons.verified_rounded, color: cs.verified),
                      )
                    : IconButton(
                        key: const ValueKey('nv'),
                        tooltip: 'Verify this image',
                        icon: const Icon(Icons.verified_outlined),
                        onPressed: app.verify,
                      ),
              ),
            if (!app.isClassification)
            IconButton(
              tooltip: panMode ? 'Pan mode on. One finger moves the image.' : 'Pan mode off. One finger draws.',
              isSelected: panMode,
              icon: const Icon(Icons.pan_tool_outlined),
              selectedIcon: const Icon(Icons.pan_tool_rounded),
              onPressed: onPan,
            ),
            _MoreMenu(app: app, onFit: onFit),
            const SizedBox(width: 4),
          ]),
        ),
      ),
    );
  }
}

/// Small tonal chip that morphs as work moves from screen to phone to server.
class _SaveState extends StatelessWidget {
  final AppState app;
  const _SaveState({required this.app});

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    final tt = Theme.of(context).textTheme;
    final id = app.imageId;
    final pending = id != null && (app.backend?.outbox.hasPending(id) ?? false);
    final done = app.detail != null && isDone(app.detail!.status);
    final (IconData? icon, Color bg, Color fg, String text) = app.conflict != null
        ? (Icons.merge_type_rounded, cs.tertiaryContainer, cs.onTertiaryContainer, 'Conflict')
        : app.dirty
        ? (Icons.edit_rounded, cs.inProgress.withValues(alpha: 0.22), cs.inProgress, 'Editing')
        : pending
            ? (app.online ? Icons.cloud_upload_rounded : Icons.smartphone_rounded, cs.tertiaryContainer, cs.onTertiaryContainer,
                app.online ? 'Sending' : 'On phone')
            : done
                ? (Icons.cloud_done_rounded, cs.verified.withValues(alpha: 0.2), cs.verified, 'Saved')
                : (null, Colors.transparent, cs.onSurfaceVariant, '');
    return AnimatedSwitcher(
      duration: motion(context, Motion.fastMs),
      switchInCurve: Motion.spatialFast,
      transitionBuilder: (c, a) => FadeTransition(
        opacity: a.drive(CurveTween(curve: const EarlyFade(0.6))),
        child: ScaleTransition(scale: Tween(begin: 0.7, end: 1.0).animate(a), child: c),
      ),
      child: icon == null
          ? const SizedBox(key: ValueKey('none'))
          : Container(
              key: ValueKey(text),
              height: 32,
              padding: const EdgeInsets.symmetric(horizontal: 10),
              decoration: BoxDecoration(color: bg, borderRadius: BorderRadius.circular(16)),
              child: Row(mainAxisSize: MainAxisSize.min, children: [
                Icon(icon, size: 16, color: fg),
                const SizedBox(width: 6),
                Text(text, style: tt.labelMedium!.copyWith(color: fg)),
              ]),
            ),
    );
  }
}

class _MoreMenu extends StatelessWidget {
  final AppState app;
  final VoidCallback onFit;
  const _MoreMenu({required this.app, required this.onFit});

  @override
  Widget build(BuildContext context) {
    PopupMenuItem<VoidCallback> item(IconData icon, String text, VoidCallback f, {bool enabled = true}) => PopupMenuItem(
          value: f,
          enabled: enabled,
          child: ListTile(contentPadding: EdgeInsets.zero, leading: Icon(icon), title: Text(text), enabled: enabled),
        );
    return PopupMenuButton<VoidCallback>(
      tooltip: 'More',
      icon: const Icon(Icons.more_vert_rounded),
      onSelected: (f) => f(),
      itemBuilder: (_) => [
        if (app.isAdmin && app.detail != null) ...[
          item(Icons.fast_forward_rounded, 'Verify and go to next', app.verifyAndNext),
          item(Icons.flag_rounded, 'Flag for the annotator', () => _flag(context)),
          if (app.detail!.status == 'skipped')
            item(Icons.undo_rounded, 'Unskip this image', app.unskip)
          else
            item(Icons.skip_next_rounded, 'Skip: nothing to annotate', app.skipAndNext),
          item(Icons.delete_rounded, 'Delete this image', () => _delete(context)),
          const PopupMenuDivider(),
        ],
        item(Icons.fit_screen_rounded, 'Fit image to screen', onFit),
        // Classification: one class per image and no boxes, so the box actions are left out.
        if (app.isClassification)
          item(Icons.label_off_rounded, 'Clear the class', () => app.classify(null), enabled: app.detail?.classId != null)
        else ...[
        item(app.boxesVisible ? Icons.visibility_off_rounded : Icons.visibility_rounded,
            app.boxesVisible ? 'Hide boxes' : 'Show boxes', app.toggleBoxes),
        item(Icons.label_rounded, app.labelsVisible ? 'Hide labels' : 'Show labels', app.toggleLabels),
        const PopupMenuDivider(),
        item(Icons.content_copy_rounded, app.selected != null ? 'Copy selected box' : 'Copy all boxes', app.copyBoxes,
            enabled: app.boxes.isNotEmpty),
        item(Icons.content_paste_rounded, 'Paste boxes (replaces these)', app.pasteBoxes, enabled: app.clipboard.isNotEmpty),
        item(Icons.layers_clear_rounded, 'Remove all boxes', app.clearAll, enabled: app.boxes.isNotEmpty),
        ],
      ],
    );
  }

  Future<void> _flag(BuildContext context) async {
    final reason = await promptText(context,
        title: 'Flag this image',
        label: 'What needs fixing?',
        body: 'The annotator sees this note on the image.',
        action: 'Flag',
        maxLines: 3);
    if (reason != null) app.flag(reason);
  }

  Future<void> _delete(BuildContext context) async {
    if (await confirm(context, 'Delete this image?', 'It moves to Trash with its boxes. An admin can restore it.', 'Delete', danger: true)) {
      app.deleteImage();
    }
  }
}

class _FlagBanner extends StatelessWidget {
  final AppState app;
  const _FlagBanner({required this.app});

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    final tt = Theme.of(context).textTheme;
    final d = app.detail;
    final v = d?.verificationStatus ?? '';
    Widget child = const SizedBox(width: double.infinity);
    if (app.conflict != null) {
      // Comes first: until it is solved, this image's changes are not on the server.
      child = Padding(
        padding: const EdgeInsets.fromLTRB(12, 8, 12, 0),
        child: Glass(
          color: cs.tertiaryContainer,
          tint: 0.9,
          radius: BorderRadius.circular(Corners.lPlus),
          padding: const EdgeInsets.fromLTRB(16, 10, 8, 10),
          child: Row(children: [
            Icon(Icons.merge_type_rounded, color: cs.onTertiaryContainer, size: 20),
            const SizedBox(width: 12),
            Expanded(
              child: Text('Boxes changed on the server.',
                  style: tt.bodyMedium!.copyWith(color: cs.onTertiaryContainer), maxLines: 2),
            ),
            const SizedBox(width: 8),
            FilledButton(
              onPressed: () => showMergeConflictSheet(context, app),
              style: FilledButton.styleFrom(
                backgroundColor: cs.onTertiaryContainer,
                foregroundColor: cs.tertiaryContainer,
                minimumSize: const Size(0, 40),
                padding: const EdgeInsets.symmetric(horizontal: 16),
              ),
              child: const Text('Merge conflict'),
            ),
          ]),
        ),
      );
    } else if (v == 'flagged') {
      child = Padding(
        padding: const EdgeInsets.fromLTRB(12, 8, 12, 0),
        child: Glass(
          color: cs.errorContainer,
          tint: 0.85,
          radius: BorderRadius.circular(Corners.lPlus),
          padding: const EdgeInsets.fromLTRB(16, 10, 8, 10),
          child: Row(children: [
            Icon(Icons.flag_rounded, color: cs.onErrorContainer, size: 20),
            const SizedBox(width: 12),
            Expanded(
              child: Text(
                'Flagged${d!.flaggedByName == null ? '' : d.flaggedByName == 'ai_admin' ? ' by the AI admin' : ' by ${d.flaggedByName}'}'
                ': ${d.flagReason ?? 'no reason given'}',
                style: tt.bodyMedium!.copyWith(color: cs.onErrorContainer),
                maxLines: 3,
                overflow: TextOverflow.ellipsis,
              ),
            ),
            const SizedBox(width: 8),
            // Annotators fix and report back. Reviewers flag, they do not mark their own flag fixed.
            if (!app.isAdmin) FilledButton(
              onPressed: app.rectify,
              style: FilledButton.styleFrom(
                backgroundColor: cs.onErrorContainer,
                foregroundColor: cs.errorContainer,
                minimumSize: const Size(0, 40),
                padding: const EdgeInsets.symmetric(horizontal: 16),
              ),
              child: const Text('Mark as fixed'),
            ),
          ]),
        ),
      );
    } else if (v == 'rectified') {
      child = Padding(
        padding: const EdgeInsets.fromLTRB(12, 8, 12, 0),
        child: Glass(
          color: cs.secondaryContainer,
          tint: 0.85,
          radius: BorderRadius.circular(Corners.lPlus),
          padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
          child: Row(children: [
            Icon(Icons.build_circle_rounded, color: cs.onSecondaryContainer, size: 20),
            const SizedBox(width: 12),
            Text('Marked as fixed. Waiting for review.', style: tt.bodyMedium!.copyWith(color: cs.onSecondaryContainer)),
          ]),
        ),
      );
    }
    return AnimatedSize(duration: motion(context, Motion.spatialMs), curve: Motion.spatial, child: child);
  }
}

class _HintPill extends StatelessWidget {
  final String? text;
  const _HintPill({required this.text});

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    return IgnorePointer(
      child: AnimatedSwitcher(
        duration: motion(context, Motion.fastMs),
        switchInCurve: Motion.spatialFast,
        transitionBuilder: (c, a) => FadeTransition(
          opacity: a.drive(CurveTween(curve: const EarlyFade(0.6))),
          child: ScaleTransition(scale: Tween(begin: 0.8, end: 1.0).animate(a), child: c),
        ),
        child: text == null
            ? const SizedBox.shrink()
            : ConstrainedBox(
                key: ValueKey(text),
                constraints: const BoxConstraints(maxWidth: 320),
                child: Glass(
                  color: cs.inverseSurface,
                  tint: 0.85,
                  radius: BorderRadius.circular(20),
                  padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 9),
                  child: Text(text!,
                      style: Theme.of(context).textTheme.labelLarge!.copyWith(color: cs.onInverseSurface),
                      textAlign: TextAlign.center),
                ),
              ),
      ),
    );
  }
}

class _StageError extends StatelessWidget {
  final String text;
  final bool offline;
  final VoidCallback onRetry;
  const _StageError({required this.text, required this.offline, required this.onRetry});

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    final tt = Theme.of(context).textTheme;
    return Center(
      child: Padding(
        padding: const EdgeInsets.all(32),
        child: Column(mainAxisSize: MainAxisSize.min, children: [
          Icon(offline ? Icons.cloud_off_rounded : Icons.broken_image_rounded, color: cs.onSurfaceVariant, size: 40),
          const SizedBox(height: 14),
          Text(text, style: tt.bodyLarge, textAlign: TextAlign.center),
          if (offline) ...[
            const SizedBox(height: 6),
            Text('Tip: download the batch on My Work before going offline.',
                style: tt.bodyMedium!.copyWith(color: cs.onSurfaceVariant), textAlign: TextAlign.center),
          ],
          const SizedBox(height: 18),
          FilledButton.tonal(onPressed: onRetry, child: const Text('Try again')),
        ]),
      ),
    );
  }
}

/// Classes as chips on a floating strip. Tap one to use it for new boxes. With a box
/// selected, the tap also changes that box's class.
/// A row of chips in portrait, a column down the right side in landscape.
class _ClassStrip extends StatelessWidget {
  final AppState app;
  final Axis axis;
  const _ClassStrip({required this.app, required this.axis});

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    final tt = Theme.of(context).textTheme;
    final classes = app.classes;
    final sel = app.selected;
    // Classification: the filled chip is the class of the image. A tap sets the class
    // and opens the next image.
    final cls = app.isClassification;
    final active = cls
        ? classes.indexWhere((c) => c.classId == app.detail?.classId)
        : sel != null && sel < app.boxes.length
            ? classes.indexWhere((c) => c.id == app.boxes[sel].classLabel)
            : (app.currentClass ?? -1);
    return Glass(
      color: cs.surfaceContainer,
      tint: 0.7,
      radius: BorderRadius.circular(Corners.xl),
      shadow: Device.glass ? null : [BoxShadow(color: Colors.black.withValues(alpha: 0.3), blurRadius: 12, offset: const Offset(0, 4))],
      child: classes.isEmpty
            ? Center(
                child: Padding(
                  padding: const EdgeInsets.all(12),
                  child: Text('No classes in this batch',
                      style: tt.bodyMedium!.copyWith(color: cs.onSurfaceVariant), textAlign: TextAlign.center),
                ),
              )
            : ListView.separated(
                padding: const EdgeInsets.all(8),
                scrollDirection: axis,
                itemCount: classes.length,
                separatorBuilder: (_, _) => const SizedBox(width: 6, height: 6),
                itemBuilder: (_, i) {
                  final c = classes[i];
                  final color = parseColor(c.color, c.classId);
                  final on = i == active;
                  final vertical = axis == Axis.vertical;
                  final label = Text(
                    c.name,
                    style: tt.labelLarge!.copyWith(color: on ? onColor(color) : cs.onSurface),
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                  );
                  return AnimatedContainer(
                    duration: motion(context, Motion.spatialMs),
                    curve: Motion.spatial,
                    height: vertical ? 44 : null,
                    decoration: BoxDecoration(
                      color: on ? color : cs.surfaceContainerHighest.withValues(alpha: Device.glass ? 0.6 : 1),
                      // Selected chip goes from rounded square to pill: the Expressive shape change.
                      borderRadius: BorderRadius.circular(on ? 20 : Corners.m),
                    ),
                    child: Material(
                      type: MaterialType.transparency,
                      child: InkWell(
                        borderRadius: BorderRadius.circular(on ? 20 : Corners.m),
                        onTap: () => cls ? app.classifyAndNext(i) : app.pickClass(i),
                        child: Padding(
                          padding: const EdgeInsets.symmetric(horizontal: 14),
                          child: Row(mainAxisSize: MainAxisSize.min, children: [
                            AnimatedContainer(
                              duration: motion(context, Motion.spatialMs),
                              curve: Motion.spatial,
                              width: on ? 16 : 10,
                              height: on ? 16 : 10,
                              decoration: BoxDecoration(color: on ? onColor(color) : color, shape: BoxShape.circle),
                              child: on ? Icon(Icons.check_rounded, size: 12, color: color) : null,
                            ),
                            const SizedBox(width: 8),
                            // In a column the chip has a fixed width, so long names shorten.
                            vertical ? Flexible(child: label) : label,
                          ]),
                        ),
                      ),
                    ),
                  );
                },
              ),
    );
  }
}

/// The Expressive floating toolbar: a pill of icon buttons that sits over the image.
/// Horizontal along the bottom in portrait, vertical down the left side in landscape.
class _FloatingToolbar extends StatelessWidget {
  final AppState app;
  final VoidCallback onBoxes;
  final Axis axis;
  const _FloatingToolbar({required this.app, required this.onBoxes, required this.axis});

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    final busy = app.imageLoading || app.detail == null;
    return Glass(
      color: cs.surfaceContainerHigh,
      tint: 0.72,
      radius: BorderRadius.circular(32),
      shadow: Device.glass ? null : [BoxShadow(color: Colors.black.withValues(alpha: 0.3), blurRadius: 12, offset: const Offset(0, 4))],
      padding: const EdgeInsets.all(6),
      child: IconButtonTheme(
        // Down the side in landscape the height is short: compact buttons so all six fit.
        data: IconButtonThemeData(
          variant: StyleVariant.material3Expressive,
          style: axis == Axis.vertical ? IconButton.styleFrom(visualDensity: VisualDensity.compact) : null,
        ),
        child: SingleChildScrollView(
        scrollDirection: axis,
        child: Flex(direction: axis, mainAxisSize: MainAxisSize.min, children: [
          IconButton(tooltip: 'Previous image', onPressed: app.hasPrev ? app.prevImage : null, icon: const Icon(Icons.chevron_left_rounded)),
          // Classification has no boxes: only Previous, the current class, and Next.
          if (app.isClassification)
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
              child: Text(
                app.detail?.classLabel?.name ?? 'No class yet',
                style: Theme.of(context).textTheme.labelLarge!.copyWith(
                    color: app.detail?.classLabel != null ? cs.onSurface : cs.onSurfaceVariant),
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
              ),
            )
          else ...[
          IconButton(tooltip: 'Undo', onPressed: app.canUndo ? app.undo : null, icon: const Icon(Icons.undo_rounded)),
          IconButton(tooltip: 'Redo', onPressed: app.canRedo ? app.redo : null, icon: const Icon(Icons.redo_rounded)),
          IconButton(
            tooltip: 'Delete box',
            onPressed: app.selected != null ? app.deleteSelected : null,
            icon: const Icon(Icons.delete_rounded),
          ),
          IconButton(
            tooltip: 'Boxes',
            onPressed: busy ? null : onBoxes,
            icon: Badge.count(
              count: app.boxes.length,
              isLabelVisible: app.boxes.isNotEmpty,
              backgroundColor: cs.primary,
              textColor: cs.onPrimary,
              child: const Icon(Icons.format_list_bulleted_rounded),
            ),
          ),
          ],
          IconButton(tooltip: 'Next image', onPressed: app.hasNext ? app.nextImage : null, icon: const Icon(Icons.chevron_right_rounded)),
        ]),
        ),
      ),
    );
  }
}

/// Save FAB. Marks the image as annotated, even with no edits. Squeezes on tap and
/// swaps its icon once the image is saved.
class _SaveFab extends StatefulWidget {
  final AppState app;
  const _SaveFab({required this.app});

  @override
  State<_SaveFab> createState() => _SaveFabState();
}

class _SaveFabState extends State<_SaveFab> with SingleTickerProviderStateMixin {
  late final AnimationController _press = AnimationController(vsync: this, duration: const Duration(milliseconds: 420));

  @override
  void dispose() {
    _press.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final app = widget.app;
    final cs = Theme.of(context).colorScheme;
    final busy = app.imageLoading || app.detail == null;
    final saved = !app.dirty && app.detail != null && isDone(app.detail!.status);
    return AnimatedBuilder(
      animation: _press,
      builder: (_, child) {
        // Squeeze, then spring back past full size and settle.
        final t = _press.value;
        final s = t < 0.25 ? 1 - 0.14 * (t / 0.25) : 0.86 + 0.14 * Motion.spatial.transform((t - 0.25) / 0.75);
        return Transform.scale(scale: s, child: child);
      },
      child: SizedBox.square(
        dimension: 68,
        child: FloatingActionButton(
          heroTag: null,
          tooltip: 'Save',
          elevation: Device.glass ? 0 : 3,
          backgroundColor: busy ? cs.surfaceContainerHighest : cs.primaryContainer,
          foregroundColor: busy ? cs.onSurfaceVariant : cs.onPrimaryContainer,
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(Corners.lPlus)),
          onPressed: busy
              ? null
              : () {
                  if (!calm(context)) _press.forward(from: 0);
                  app.manualSave();
                },
          child: AnimatedSwitcher(
            duration: motion(context, Motion.fastMs),
            switchInCurve: Motion.spatialFast,
            transitionBuilder: (c, a) => RotationTransition(
              turns: Tween(begin: -0.15, end: 0.0).animate(a),
              child: ScaleTransition(scale: a, child: c),
            ),
            child: Icon(saved ? Icons.done_all_rounded : Icons.check_rounded, key: ValueKey(saved), size: 30),
          ),
        ),
      ),
    );
  }
}

// ---------------------------------------------------------------------------
// Sheets
// ---------------------------------------------------------------------------

Future<int?> showClassSheet(BuildContext context, List<ClassLabel> classes, {required String title, int current = -1}) {
  return showModalBottomSheet<int>(
    context: context,
    isScrollControlled: true,
    useSafeArea: true,
    builder: (_) => GlassSheet(child: _ClassSheet(classes: classes, title: title, current: current)),
  );
}

class _ClassSheet extends StatefulWidget {
  final List<ClassLabel> classes;
  final String title;
  final int current;
  const _ClassSheet({required this.classes, required this.title, required this.current});

  @override
  State<_ClassSheet> createState() => _ClassSheetState();
}

class _ClassSheetState extends State<_ClassSheet> {
  String _q = '';

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    final tt = Theme.of(context).textTheme;
    final idx = [
      for (var i = 0; i < widget.classes.length; i++)
        if (_q.isEmpty || widget.classes[i].name.toLowerCase().contains(_q.toLowerCase())) i,
    ];
    return Padding(
      padding: EdgeInsets.only(bottom: MediaQuery.viewInsetsOf(context).bottom),
      child: ConstrainedBox(
        constraints: BoxConstraints(maxHeight: MediaQuery.sizeOf(context).height * 0.7),
        child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
          Padding(padding: const EdgeInsets.fromLTRB(24, 0, 24, 16), child: Text(widget.title, style: tt.headlineSmall)),
          if (widget.classes.length > 8)
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 0, 16, 12),
              child: SearchBar(
                hintText: 'Search classes',
                leading: const Icon(Icons.search_rounded),
                autoFocus: true,
                elevation: const WidgetStatePropertyAll(0),
                onChanged: (v) => setState(() => _q = v),
                onSubmitted: (_) {
                  if (idx.isNotEmpty) Navigator.pop(context, idx.first);
                },
              ),
            ),
          Flexible(
            child: SingleChildScrollView(
              padding: const EdgeInsets.fromLTRB(16, 0, 16, 24),
              child: Wrap(spacing: 8, runSpacing: 8, children: [
                for (final i in idx) _tile(context, i),
                if (idx.isEmpty) Text('No class matches "$_q".', style: tt.bodyMedium!.copyWith(color: cs.onSurfaceVariant)),
              ]),
            ),
          ),
        ]),
      ),
    );
  }

  Widget _tile(BuildContext context, int i) {
    final cs = Theme.of(context).colorScheme;
    final tt = Theme.of(context).textTheme;
    final c = widget.classes[i];
    final color = parseColor(c.color, c.classId);
    final on = i == widget.current;
    return Material(
      color: on ? color : cs.surfaceContainerHighest,
      borderRadius: BorderRadius.circular(on ? 28 : Corners.l),
      child: InkWell(
        borderRadius: BorderRadius.circular(on ? 28 : Corners.l),
        onTap: () => Navigator.pop(context, i),
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 18, vertical: 16),
          child: Row(mainAxisSize: MainAxisSize.min, children: [
            Container(width: 14, height: 14, decoration: BoxDecoration(color: on ? onColor(color) : color, shape: BoxShape.circle)),
            const SizedBox(width: 10),
            Text(c.name, style: tt.titleSmall!.copyWith(color: on ? onColor(color) : cs.onSurface)),
          ]),
        ),
      ),
    );
  }
}

Future<void> showBoxesSheet(BuildContext context, AppState app) {
  return showModalBottomSheet(
    context: context,
    isScrollControlled: true,
    useSafeArea: true,
    builder: (_) => AppScope(state: app, child: const GlassSheet(child: _BoxesSheet())),
  );
}

class _BoxesSheet extends StatelessWidget {
  const _BoxesSheet();

  @override
  Widget build(BuildContext context) {
    final app = AppScope.of(context);
    final cs = Theme.of(context).colorScheme;
    final tt = Theme.of(context).textTheme;
    final boxes = app.boxes;
    return ConstrainedBox(
      constraints: BoxConstraints(maxHeight: MediaQuery.sizeOf(context).height * 0.7),
      child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(24, 0, 24, 12),
          child: Text(boxes.isEmpty ? 'No boxes yet' : '${boxes.length} ${boxes.length == 1 ? 'box' : 'boxes'}',
              style: tt.headlineSmall),
        ),
        if (boxes.isEmpty)
          Padding(
            padding: const EdgeInsets.fromLTRB(24, 0, 24, 32),
            child: Text('Drag on the image to draw one.', style: tt.bodyLarge!.copyWith(color: cs.onSurfaceVariant)),
          )
        else
          Flexible(
            child: ListView.builder(
              shrinkWrap: true,
              padding: const EdgeInsets.fromLTRB(12, 0, 12, 24),
              itemCount: boxes.length,
              itemBuilder: (_, i) {
                final a = boxes[i];
                final color = parseColor(a.classColor, a.classId);
                return Padding(
                  padding: const EdgeInsets.only(bottom: 2),
                  child: ListTile(
                    selected: app.selected == i,
                    selectedTileColor: cs.secondaryContainer,
                    selectedColor: cs.onSecondaryContainer,
                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(Corners.l)),
                    leading: Container(
                      width: 32,
                      height: 32,
                      decoration: BoxDecoration(
                        border: Border.all(color: color, width: 2.5),
                        color: color.withValues(alpha: 0.2),
                        borderRadius: BorderRadius.circular(Corners.s),
                      ),
                    ),
                    title: Text(a.className),
                    subtitle: Text(
                      '${(a.width * 100).toStringAsFixed(0)}% by ${(a.height * 100).toStringAsFixed(0)}% of the image'
                      '${a.hasQualityIssue ? '. QA: ${a.qualityStatus.replaceAll('_', ' ')}' : ''}',
                      style: a.hasQualityIssue ? TextStyle(color: cs.inProgress) : null,
                    ),
                    trailing: IconButton(
                      tooltip: 'Delete box',
                      icon: const Icon(Icons.delete_rounded),
                      onPressed: () {
                        app.select(i);
                        app.deleteSelected();
                      },
                    ),
                    onTap: () {
                      app.select(i);
                      Navigator.pop(context);
                    },
                  ),
                );
              },
            ),
          ),
      ]),
    );
  }
}
