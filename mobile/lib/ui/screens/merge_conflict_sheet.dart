// Merge conflict: the server refused a save because someone else (a person or the AI
// admin) changed the boxes of this image in the meantime. Both versions are kept. This
// sheet shows them on the image, one at a time ("Mine" and "Server" tabs, because side by
// side is too small on a phone), and the user picks one.

import 'dart:ui' as ui;

import 'package:material_ui/material_ui.dart';

import '../../app_state.dart';
import '../../data/models.dart';
import '../../main.dart';
import '../theme.dart';

Future<void> showMergeConflictSheet(BuildContext context, AppState app) {
  return showModalBottomSheet(
    context: context,
    isScrollControlled: true,
    useSafeArea: true,
    builder: (_) => AppScope(state: app, child: const GlassSheet(child: _MergeConflictSheet())),
  );
}

class _MergeConflictSheet extends StatefulWidget {
  const _MergeConflictSheet();

  @override
  State<_MergeConflictSheet> createState() => _MergeConflictSheetState();
}

class _MergeConflictSheetState extends State<_MergeConflictSheet> {
  bool _showMine = true;

  @override
  Widget build(BuildContext context) {
    final app = AppScope.of(context);
    final cs = Theme.of(context).colorScheme;
    final tt = Theme.of(context).textTheme;
    final c = app.conflict;
    if (c == null) {
      return Padding(
        padding: const EdgeInsets.fromLTRB(24, 0, 24, 32),
        child: Text('Nothing to solve on this image.', style: tt.bodyLarge),
      );
    }
    final server = c.server;
    final mine = app.conflictMine(c);
    final theirs = server.annotations;
    final who = (server.aiReview?['label'] as String?) ??
        (server.annotatedByName != null ? 'last saved by ${server.annotatedByName}' : null);

    void pick(String choice) {
      app.resolveConflict(choice);
      Navigator.of(context).pop();
    }

    return SingleChildScrollView(
      padding: const EdgeInsets.fromLTRB(24, 0, 24, 24),
      child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
        Row(children: [
          Icon(Icons.merge_type_rounded, color: cs.tertiary),
          const SizedBox(width: 12),
          Text('Merge conflict', style: tt.headlineSmall),
        ]),
        const SizedBox(height: 8),
        Text(
          'Someone else changed the boxes of this image after you opened it${who != null ? ' ($who)' : ''}. '
          'Your changes are kept on this phone. Pick which version to keep.',
          style: tt.bodyMedium!.copyWith(color: cs.onSurfaceVariant),
        ),
        const SizedBox(height: 16),
        SizedBox(
          width: double.infinity,
          child: SegmentedButton<bool>(
            segments: [
              ButtonSegment(value: true, label: Text('Mine (${mine.length})'), icon: const Icon(Icons.person_rounded)),
              ButtonSegment(value: false, label: Text('Server (${theirs.length})'), icon: const Icon(Icons.cloud_rounded)),
            ],
            selected: {_showMine},
            onSelectionChanged: (s) => setState(() => _showMine = s.first),
          ),
        ),
        const SizedBox(height: 12),
        if (app.image != null)
          _Preview(image: app.image!, boxes: _showMine ? mine : theirs)
        else
          Text('The image is not loaded.', style: tt.bodyMedium),
        const SizedBox(height: 16),
        FilledButton.icon(
          onPressed: () => pick('mine'),
          icon: const Icon(Icons.upload_rounded),
          label: const Text('Keep mine'),
          style: FilledButton.styleFrom(minimumSize: const Size.fromHeight(48)),
        ),
        const SizedBox(height: 8),
        Row(children: [
          Expanded(
            child: OutlinedButton(
              onPressed: () => pick('theirs'),
              style: OutlinedButton.styleFrom(minimumSize: const Size.fromHeight(48)),
              child: const Text('Take theirs'),
            ),
          ),
          const SizedBox(width: 8),
          Expanded(
            child: OutlinedButton(
              onPressed: () => pick('both'),
              style: OutlinedButton.styleFrom(minimumSize: const Size.fromHeight(48)),
              child: const Text('Keep both'),
            ),
          ),
        ]),
        const SizedBox(height: 12),
        Text(
          'Keep mine replaces the server\'s boxes. Take theirs drops your changes. '
          'Keep both puts both sets on the image: delete the doubles, then save.',
          style: tt.bodySmall!.copyWith(color: cs.onSurfaceVariant),
        ),
      ]),
    );
  }
}

/// The image with one version of the boxes drawn on it.
class _Preview extends StatelessWidget {
  final ui.Image image;
  final List<Annotation> boxes;
  const _Preview({required this.image, required this.boxes});

  @override
  Widget build(BuildContext context) {
    return ClipRRect(
      borderRadius: BorderRadius.circular(Corners.l),
      child: AspectRatio(
        aspectRatio: image.width / image.height,
        child: Stack(fit: StackFit.expand, children: [
          RawImage(image: image, fit: BoxFit.fill),
          CustomPaint(painter: _BoxPainter(boxes)),
        ]),
      ),
    );
  }
}

class _BoxPainter extends CustomPainter {
  final List<Annotation> boxes;
  _BoxPainter(this.boxes);

  @override
  void paint(Canvas canvas, Size size) {
    for (final b in boxes) {
      final paint = Paint()
        ..style = PaintingStyle.stroke
        ..strokeWidth = 2
        ..color = parseColor(b.classColor, b.classId);
      canvas.drawRect(
        Rect.fromLTWH((b.xCenter - b.width / 2) * size.width, (b.yCenter - b.height / 2) * size.height,
            b.width * size.width, b.height * size.height),
        paint,
      );
    }
  }

  @override
  bool shouldRepaint(_BoxPainter old) => old.boxes != boxes;
}
