// Review: the admin's main job. The batches with images waiting to be verified, oldest
// waiting work first, the images flagged back to annotators, and the open tickets
// against the AI admin. A tap opens annotate on those images, with Verify and Flag.

import 'package:material_ui/material_ui.dart';

import '../../app_state.dart';
import '../../data/api.dart';
import '../../data/models.dart';
import '../../main.dart';
import '../../nav.dart';
import '../widgets/nav_bar.dart';
import '../widgets/page.dart';
import 'annotate_screen.dart';
import 'notifications_screen.dart';

/// Open annotate on the images of a batch with [status], or the flagged ones.
Future<void> openReview(AppState app, int batchId, {bool flagged = false}) async {
  try {
    final (d, _) = await app.fetch('/batches/$batchId/');
    final j = J.of(d);
    app.openFromDetail(
      batch: BatchSummary.fromJson(j.m),
      classes: j.l('class_labels').map((c) => ClassLabel.fromJson(c.m)).toList(),
      status: flagged ? null : 'annotated',
      extra: flagged ? const {'review': 'flagged'} : const {},
      position: 0,
    );
    final ctx = navKey.currentContext;
    if (ctx == null) return;
    await push(const AnnotateScreen(), theme: Themes.of(ctx).dark, root: true);
  } catch (e) {
    app.showToast(errText(e), error: true);
  }
}

class ReviewScreen extends StatefulWidget {
  const ReviewScreen({super.key});

  @override
  State<ReviewScreen> createState() => _ReviewScreenState();
}

class _ReviewScreenState extends State<ReviewScreen> with Loads {
  @override
  String get path => '/images/review_queue/';

  List<J> _tickets = const [];

  @override
  Future<void> load() async {
    await super.load();
    if (!mounted) return;
    try {
      final (d, _) = await AppScope.read(context).fetch('/ai-admin/tickets/', {'status': 'open'});
      if (mounted) setState(() => _tickets = J.of(d).l('results'));
    } catch (_) {
      // An older server without the AI admin. The queue still works.
    }
  }

  Future<void> _open(Future<void> Function() go) async {
    await go();
    if (mounted) load();
  }

  @override
  Widget build(BuildContext context) {
    final app = AppScope.of(context);
    final cs = Theme.of(context).colorScheme;
    final tt = Theme.of(context).textTheme;
    final d = data == null ? null : J.of(data);
    final rows = d?.l('batches') ?? const <J>[];
    final waiting = d?.i('waiting') ?? 0, flagged = d?.i('flagged') ?? 0;
    return DrishtiPage(
      title: 'Review',
      subtitle: d == null
          ? 'Work waiting for you to check'
          : (waiting == 0 && flagged == 0 ? 'Nothing waiting' : '$waiting waiting, $flagged flagged back'),
      onRefresh: load,
      tabRoot: true,
      section: Section.work,
      maxWidth: 900,
      slivers: [
        if (fromCache) const SliverToBoxAdapter(child: OfflineNote()),
        if (loading)
          loadingSliver()
        else if (error != null)
          messageSliver(Message.error(error!, onRetry: load))
        else if (rows.isEmpty && _tickets.isEmpty)
          messageSliver(const Message(
            icon: Icons.task_alt_rounded,
            title: 'All checked',
            body: 'New work shows here when annotators finish images.',
          ))
        else ...[
          if (rows.isNotEmpty) ...[
            const SliverToBoxAdapter(child: SectionTitle('Waiting for review')),
            SliverPadding(
              padding: const EdgeInsets.symmetric(horizontal: 16),
              sliver: SliverList.builder(
                itemCount: rows.length,
                itemBuilder: (_, i) {
                  final r = rows[i];
                  final b = r.o('batch');
                  final w = r.i('waiting'), f = r.i('flagged');
                  final oldest = DateTime.tryParse(r.s('oldest'))?.toLocal();
                  return Padding(
                    padding: const EdgeInsets.only(bottom: 2),
                    child: Material(
                      color: cs.surfaceContainerLow,
                      borderRadius: groupRadius(i, rows.length),
                      clipBehavior: Clip.antiAlias,
                      child: ListTile(
                        contentPadding: const EdgeInsets.fromLTRB(16, 8, 12, 8),
                        onTap: w > 0 ? () => _open(() => openReview(app, b.i('id'))) : null,
                        leading: CircleAvatar(
                          backgroundColor: w > 0 ? cs.primaryContainer : cs.surfaceContainerHighest,
                          foregroundColor: w > 0 ? cs.onPrimaryContainer : cs.onSurfaceVariant,
                          child: Text(w > 999 ? '1k+' : '$w', style: tt.labelLarge!.copyWith(color: null)),
                        ),
                        title: Text(b.s('name'), maxLines: 1, overflow: TextOverflow.ellipsis),
                        subtitle: Text(
                          [
                            if (b.s('project_name').isNotEmpty) b.s('project_name'),
                            if (w > 0) '$w waiting${oldest == null ? '' : ', oldest ${noteAge(oldest)}'}',
                          ].join(', '),
                          maxLines: 2,
                          overflow: TextOverflow.ellipsis,
                        ),
                        trailing: f > 0
                            ? ActionChip(
                                avatar: Icon(Icons.flag_rounded, size: 18, color: cs.error),
                                label: Text('$f flagged'),
                                onPressed: () => _open(() => openReview(app, b.i('id'), flagged: true)),
                              )
                            : const Icon(Icons.chevron_right_rounded),
                      ),
                    ),
                  );
                },
              ),
            ),
          ],
          if (_tickets.isNotEmpty) ...[
            SliverToBoxAdapter(child: SectionTitle('Tickets against the AI admin (${_tickets.length})')),
            SliverPadding(
              padding: const EdgeInsets.symmetric(horizontal: 16),
              sliver: SliverList.builder(
                itemCount: _tickets.length,
                itemBuilder: (_, i) {
                  final t = _tickets[i];
                  return Padding(
                    padding: const EdgeInsets.only(bottom: 2),
                    child: Material(
                      color: cs.surfaceContainerLow,
                      borderRadius: groupRadius(i, _tickets.length),
                      clipBehavior: Clip.antiAlias,
                      child: ListTile(
                        contentPadding: const EdgeInsets.fromLTRB(16, 8, 12, 8),
                        onTap: () => _open(() => openImageById(app, t.i('batch'), t.i('image'))),
                        leading: CircleAvatar(
                          backgroundColor: cs.tertiaryContainer,
                          foregroundColor: cs.onTertiaryContainer,
                          child: const Icon(Icons.confirmation_number_rounded, size: 20),
                        ),
                        title: Text(t.s('reason'), maxLines: 2, overflow: TextOverflow.ellipsis),
                        subtitle: Text('@${t.s('raised_by')} on ${t.s('filename')}, '
                            '${noteAge(DateTime.tryParse(t.s('created_at'))?.toLocal())}'),
                        trailing: const Icon(Icons.chevron_right_rounded),
                      ),
                    ),
                  );
                },
              ),
            ),
          ],
          const SliverToBoxAdapter(child: SizedBox(height: 96)),
        ],
      ],
    );
  }
}
