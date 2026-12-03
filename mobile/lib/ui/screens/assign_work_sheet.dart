// "Assign work" sheet, opened from the pencil button on My Work and from search.
// Pick assign or reassign, then the batch. It opens the same screens as Batch Detail.

import 'package:material_ui/material_ui.dart';

import '../../data/api.dart';
import '../../main.dart';
import '../../nav.dart';
import '../theme.dart';
import '../widgets/brand.dart';
import '../widgets/page.dart';
import 'batch_actions.dart';

/// [reassign] picks the starting mode.
Future<void> showAssignWorkSheet(BuildContext context, {bool reassign = false}) async {
  final app = AppScope.read(context);
  final picked = await showModalBottomSheet<(J, bool)>(
    context: context,
    isScrollControlled: true,
    useSafeArea: true,
    useRootNavigator: true, // covers the bottom bar
    builder: (_) => AppScope(state: app, child: GlassSheet(child: _AssignWorkSheet(reassign: reassign))),
  );
  if (picked == null) return;
  final (batch, again) = picked;
  try {
    final (d, _) = await app.fetch('/users/', {'role': 'data_annotator'});
    final people = listOf(d);
    if (people.isEmpty) return app.showToast('There are no annotators yet. Add one in Users.', error: true);
    final id = batch.i('id');
    await push<bool>(again ? ReassignScreen(batchId: id, annotators: people) : SmartAssignScreen(batchId: id, annotators: people));
  } catch (e) {
    app.showToast(errText(e), error: true);
  }
}

class _AssignWorkSheet extends StatefulWidget {
  final bool reassign;
  const _AssignWorkSheet({required this.reassign});

  @override
  State<_AssignWorkSheet> createState() => _AssignWorkSheetState();
}

class _AssignWorkSheetState extends State<_AssignWorkSheet> with Loads {
  @override
  String get path => '/batches/';

  late bool _again = widget.reassign;

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    final tt = Theme.of(context).textTheme;
    // Only batches with images that people can work on.
    final batches = listOf(data).where((b) => !batchBusy(b.s('status')) && b.s('status') != 'failed' && b.i('total_images') > 0).toList();
    return ConstrainedBox(
      constraints: BoxConstraints(maxHeight: MediaQuery.sizeOf(context).height * 0.8),
      child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(24, 8, 24, 4),
          child: Text('Assign work', style: emphasized(tt.headlineSmall!, weight: 650)),
        ),
        Padding(
          padding: const EdgeInsets.fromLTRB(16, 12, 16, 8),
          child: SegmentedButton<bool>(
            segments: const [
              ButtonSegment(value: false, label: Text('Assign'), icon: Icon(Icons.person_add_rounded)),
              ButtonSegment(value: true, label: Text('Reassign'), icon: Icon(Icons.swap_horiz_rounded)),
            ],
            selected: {_again},
            onSelectionChanged: (s) => setState(() => _again = s.first),
          ),
        ),
        Padding(
          padding: const EdgeInsets.fromLTRB(24, 4, 24, 16),
          child: AnimatedSwitcher(
            duration: motion(context, Motion.effectsMs),
            child: Text(
              _again
                  ? 'Move images from one annotator to another. Pick the batch.'
                  : 'Share the images nobody has yet between annotators. Pick the batch.',
              key: ValueKey(_again),
              style: tt.bodyMedium!.copyWith(color: cs.onSurfaceVariant),
            ),
          ),
        ),
        Flexible(
          child: loading
              ? const Padding(padding: EdgeInsets.all(32), child: Center(child: ExpressiveLoader(size: 56, contained: true)))
              : error != null
                  ? Message.error(error!, onRetry: load)
                  : batches.isEmpty
                      ? const Message(icon: Icons.folder_off_rounded, title: 'No batches to assign', body: 'Create a batch first.')
                      : ListView.builder(
                          shrinkWrap: true,
                          padding: const EdgeInsets.fromLTRB(16, 0, 16, 24),
                          itemCount: batches.length,
                          itemBuilder: (_, i) {
                            final b = batches[i];
                            final (label, color, icon) = batchStatus(cs, b.s('status'));
                            return Padding(
                              padding: const EdgeInsets.only(bottom: 2),
                              child: Material(
                                color: cs.surfaceContainerHigh,
                                borderRadius: groupRadius(i, batches.length),
                                clipBehavior: Clip.antiAlias,
                                child: ListTile(
                                  onTap: () => Navigator.pop(context, (b, _again)),
                                  title: Text(b.s('name'), maxLines: 1, overflow: TextOverflow.ellipsis),
                                  subtitle: Text(
                                      '${groupDigits(b.i('total_images'))} images, ${b.d('progress_percentage').toStringAsFixed(0)}% done',
                                      style: tabular(tt.bodyMedium!.copyWith(color: cs.onSurfaceVariant))),
                                  trailing: StatusChip(label, color: color, icon: icon),
                                ),
                              ),
                            );
                          },
                        ),
        ),
      ]),
    );
  }
}
