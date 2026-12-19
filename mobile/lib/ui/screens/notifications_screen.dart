// The bell: a button in the top bar with the unread count, and the list it opens.
// Port of the webapp NotificationBell. A tap on a message opens its image, or its
// training run, and marks it as read.

import 'package:material_ui/material_ui.dart';

import '../../app_state.dart';
import '../../data/api.dart';
import '../../data/models.dart';
import '../../main.dart';
import '../../nav.dart';
import '../widgets/page.dart';
import 'annotate_screen.dart';
import 'models_screen.dart';
import 'training_run_screen.dart';

/// The bell button for the top bar.
class NotesBell extends StatelessWidget {
  const NotesBell({super.key});

  @override
  Widget build(BuildContext context) {
    final n = AppScope.of(context).unreadNotes;
    return IconButton(
      tooltip: n == 0 ? 'Notifications' : 'Notifications, $n unread',
      onPressed: () => push(const NotificationsScreen()),
      icon: Badge(
        isLabelVisible: n > 0,
        label: Text(n > 99 ? '99+' : '$n'),
        child: Icon(n > 0 ? Icons.notifications_active_rounded : Icons.notifications_none_rounded),
      ),
    );
  }
}

String noteAge(DateTime? t) {
  if (t == null) return '';
  final m = DateTime.now().difference(t).inMinutes;
  if (m < 1) return 'just now';
  if (m < 60) return '$m min ago';
  if (m < 60 * 24) return '${(m / 60).round()} h ago';
  return '${(m / 60 / 24).round()} d ago';
}

IconData noteIcon(String kind) => switch (kind) {
      'ai_fix' => Icons.auto_fix_high_rounded,
      'ticket_raised' => Icons.confirmation_number_rounded,
      'ticket_resolved' => Icons.task_alt_rounded,
      'training_done' => Icons.model_training_rounded,
      'training_failed' => Icons.error_outline_rounded,
      _ => Icons.notifications_rounded,
    };

/// Open what a message points at. Used by the list and by a tap in the phone's shade.
Future<void> openNote(AppState app, {int? id, int? image, int? batch, int? run}) async {
  if (id != null) app.readNotes(ids: [id]);
  if (run != null) {
    await openTrainingRun(app, run);
  } else if (image != null && batch != null) {
    await openImageById(app, batch, image);
  } else {
    await push(const NotificationsScreen());
  }
}

/// Open the page of a training run. Only super admins and ML engineers can see runs;
/// the others get the Models page.
Future<void> openTrainingRun(AppState app, int run) => const {'super_admin', 'ml_engineer'}.contains(app.role)
    ? push(TrainingRunScreen(runId: run))
    : push(const ModelsScreen());

/// Open annotate at one image of a batch. The server finds the page that holds it.
Future<void> openImageById(AppState app, int batchId, int imageId) async {
  try {
    final (d, _) = await app.fetch('/batches/$batchId/');
    final j = J.of(d);
    final classes = j.l('class_labels').map((c) => ClassLabel.fromJson(c.m)).toList();
    app.openFromDetail(
      batch: BatchSummary.fromJson(j.m),
      classes: classes,
      status: null,
      extra: const {},
      position: 0,
      imageId: imageId,
    );
    final ctx = navKey.currentContext;
    if (ctx == null) return;
    await push(const AnnotateScreen(), theme: Themes.of(ctx).dark, root: true);
  } catch (e) {
    app.showToast(errText(e), error: true);
  }
}

/// A tap on a phone notification. [p] holds the account key and the targets.
Future<void> openPhoneNote(AppState app, Map<String, dynamic> p) async {
  final account = p['account'];
  if (account is String && app.session?.key != account) {
    final other = app.cfg.accounts.where((a) => a.key == account).firstOrNull;
    if (other == null) return; // signed out of that account since
    app.switchAccount(other);
    // Let the new account's screens build first.
    await Future<void>.delayed(const Duration(milliseconds: 600));
  }
  int? n(String k) => p[k] is num ? (p[k] as num).toInt() : null;
  await openNote(app, id: n('id'), image: n('image'), batch: n('batch'), run: n('run'));
}

class NotificationsScreen extends StatefulWidget {
  const NotificationsScreen({super.key});

  @override
  State<NotificationsScreen> createState() => _NotificationsScreenState();
}

class _NotificationsScreenState extends State<NotificationsScreen> {
  /// An annotator's line about the AI admin and their work. Null for admins.
  J? _mine;

  @override
  void initState() {
    super.initState();
    final app = AppScope.read(context);
    app.checkNotes();
    if (!app.isAdmin) _loadMine();
  }

  Future<void> _loadMine() async {
    try {
      final (d, _) = await AppScope.read(context).fetch('/ai-admin/stats/');
      final rows = J.of(d).l('annotators');
      if (mounted) setState(() => _mine = rows.isEmpty ? null : rows.first);
    } catch (_) {}
  }

  @override
  Widget build(BuildContext context) {
    final app = AppScope.of(context);
    final cs = Theme.of(context).colorScheme;
    final tt = Theme.of(context).textTheme;
    final notes = app.notes;
    final items = notes?.items ?? const <AppNotification>[];
    final mine = _mine;
    return DrishtiPage(
      title: 'Notifications',
      subtitle: notes == null ? null : (notes.unread == 0 ? 'All read' : '${notes.unread} unread'),
      onRefresh: app.checkNotes,
      maxWidth: 720,
      actions: [
        if ((notes?.unread ?? 0) > 0)
          TextButton(onPressed: () => app.readNotes(all: true), child: const Text('Mark all as read')),
      ],
      slivers: [
        if (mine != null)
          SliverToBoxAdapter(
            child: Padding(
              padding: const EdgeInsets.fromLTRB(16, 0, 16, 12),
              child: Card.filled(
                color: cs.secondaryContainer,
                child: Padding(
                  padding: const EdgeInsets.all(16),
                  child: Text(
                    'The AI admin fixed ${mine.i('boxes_fixed')} of your boxes and flagged ${mine.i('images_flagged')} of your images. '
                    'You raised ${mine.i('tickets')} ${mine.i('tickets') == 1 ? 'ticket' : 'tickets'} and won ${mine.i('tickets_won')}.',
                    style: tt.bodyMedium!.copyWith(color: cs.onSecondaryContainer),
                  ),
                ),
              ),
            ),
          ),
        if (notes == null)
          loadingSliver()
        else if (items.isEmpty)
          messageSliver(const Message(
            icon: Icons.notifications_none_rounded,
            title: 'Nothing yet',
            body: 'AI admin fixes, tickets and finished training runs show here.',
          ))
        else
          SliverPadding(
            padding: const EdgeInsets.fromLTRB(16, 0, 16, 96),
            sliver: SliverList.builder(
              itemCount: items.length,
              itemBuilder: (_, i) {
                final n = items[i];
                final bad = n.kind == 'training_failed';
                return Padding(
                  padding: const EdgeInsets.only(bottom: 2),
                  child: Material(
                    color: n.read ? cs.surfaceContainerLow : cs.primaryContainer.withValues(alpha: 0.45),
                    borderRadius: groupRadius(i, items.length),
                    clipBehavior: Clip.antiAlias,
                    child: ListTile(
                      contentPadding: const EdgeInsets.fromLTRB(16, 6, 12, 6),
                      onTap: () => openNote(app, id: n.read ? null : n.id, image: n.image, batch: n.batch, run: n.trainingRun),
                      leading: CircleAvatar(
                        backgroundColor: bad ? cs.errorContainer : (n.read ? cs.surfaceContainerHighest : cs.primaryContainer),
                        foregroundColor: bad ? cs.onErrorContainer : (n.read ? cs.onSurfaceVariant : cs.onPrimaryContainer),
                        child: Icon(noteIcon(n.kind), size: 20),
                      ),
                      title: Text(n.text, style: n.read ? null : const TextStyle(fontWeight: FontWeight.w600)),
                      subtitle: Text(noteAge(n.createdAt)),
                      trailing: n.read
                          ? null
                          : Semantics(
                              label: 'Unread',
                              child: Container(width: 10, height: 10, decoration: BoxDecoration(color: cs.primary, shape: BoxShape.circle)),
                            ),
                    ),
                  ),
                );
              },
            ),
          ),
      ],
    );
  }
}
