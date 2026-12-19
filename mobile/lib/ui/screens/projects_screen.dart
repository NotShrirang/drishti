// Projects: the first screen of the Projects tab. A project is a group of batches.
// Tapping a project opens its batches (batches_screen.dart).
//
// Admins get the list from GET /projects/, so empty projects show too. Annotators, and
// admins when that call fails (offline, or a server from before projects), get the list
// by grouping the batches on the phone.

import 'package:material_ui/material_ui.dart';

import '../../data/api.dart';
import '../../main.dart';
import '../../nav.dart';
import '../theme.dart';
import '../widgets/brand.dart';
import '../widgets/nav_bar.dart';
import '../widgets/page.dart';
import 'batches_screen.dart';

/// Builds the project list from a batch list. Batches without a project (old server) all
/// go into one entry with no id.
List<J> groupProjects(List<J> batches) {
  final byId = <int?, Map<String, dynamic>>{};
  for (final b in batches) {
    final id = b.ni('project');
    final p = byId.putIfAbsent(
        id,
        () => <String, dynamic>{
              'id': id,
              'name': b.ns('project_name') ?? 'All batches',
              'task_type': b.ns('task_type') ?? 'detection',
              'grouped': true,
              'batch_count': 0,
              'total_images': 0,
              'annotated_images': 0,
              'verified_images': 0,
            });
    p['batch_count'] = (p['batch_count'] as int) + 1;
    p['total_images'] = (p['total_images'] as int) + b.i('total_images');
    p['annotated_images'] = (p['annotated_images'] as int) + b.i('annotated_images');
    p['verified_images'] = (p['verified_images'] as int) + b.i('verified_images');
  }
  final list = byId.values.map((p) {
    final total = p['total_images'] as int;
    p['progress_percentage'] = total == 0 ? 0.0 : (p['annotated_images'] as int) * 100 / total;
    return J(p);
  }).toList();
  list.sort((a, b) => a.s('name').toLowerCase().compareTo(b.s('name').toLowerCase()));
  return list;
}

List<J> _rows(dynamic d) => d is List ? listOf(d) : J.of(d).l('results');

class ProjectsScreen extends StatefulWidget {
  const ProjectsScreen({super.key});

  @override
  State<ProjectsScreen> createState() => _ProjectsScreenState();
}

class _ProjectsScreenState extends State<ProjectsScreen> with Loads {
  @override
  String get path => '/projects/';

  @override
  Future<void> load() async {
    final app = AppScope.read(context);
    try {
      List<J>? projects;
      var cached = false;
      if (app.isAdmin) {
        try {
          final (d, c) = await app.fetch('/projects/');
          projects = _rows(d);
          cached = c;
        } catch (_) {
          // Offline with nothing saved, or an older server. Use the batches below.
        }
      }
      if (projects == null) {
        final (d, c) = await app.fetch('/batches/');
        projects = groupProjects(_rows(d));
        cached = c;
      }
      if (!mounted) return;
      setState(() {
        data = projects;
        fromCache = cached;
        error = null;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() => error = data == null ? e : null);
      if (data != null) app.showToast(errText(e), error: true);
    }
  }

  Future<void> _create() async {
    final app = AppScope.read(context);
    final name = await promptText(context, title: 'New project', label: 'Project name', action: 'Create');
    if (name == null || !mounted) return;
    if (await act(context, () => app.req((a) => a.post('/projects/', {'name': name})), done: 'Project created')) load();
  }

  @override
  Widget build(BuildContext context) {
    final app = AppScope.of(context);
    final projects = data is List<J> ? data as List<J> : const <J>[];
    return DrishtiPage(
      title: 'Projects',
      section: Section.batches,
      subtitle: data == null ? null : '${projects.length} ${projects.length == 1 ? 'project' : 'projects'}',
      onRefresh: load,
      maxWidth: 900,
      tabRoot: true,
      fab: app.isAdmin
          ? FloatingActionButton.extended(heroTag: null, onPressed: _create, icon: const Icon(Icons.add_rounded), label: const Text('New project'))
          : null,
      slivers: [
        if (fromCache) const SliverToBoxAdapter(child: OfflineNote()),
        if (loading)
          loadingSliver()
        else if (error != null)
          messageSliver(Message.error(error!, onRetry: load))
        else if (projects.isEmpty)
          messageSliver(Message(
            icon: Icons.folder_off_rounded,
            title: 'No projects yet',
            body: app.isAdmin ? 'Create one with the New project button.' : 'Projects show up here once images are assigned to you.',
          ))
        else
          SliverPadding(
            padding: const EdgeInsets.symmetric(horizontal: 16),
            sliver: SliverGrid.builder(
              gridDelegate: const SliverGridDelegateWithMaxCrossAxisExtent(
                maxCrossAxisExtent: 440,
                mainAxisSpacing: 10,
                crossAxisSpacing: 10,
                mainAxisExtent: 190,
              ),
              itemCount: projects.length,
              itemBuilder: (_, i) => ProjectCard(p: projects[i], onChanged: load),
            ),
          ),
      ],
    );
  }
}

class ProjectCard extends StatelessWidget {
  final J p;
  final VoidCallback onChanged;
  const ProjectCard({super.key, required this.p, required this.onChanged});

  @override
  Widget build(BuildContext context) {
    final app = AppScope.of(context);
    final cs = Theme.of(context).colorScheme;
    final tt = Theme.of(context).textTheme;
    final total = p.i('total_images'), done = p.i('annotated_images'), n = p.i('batch_count');
    // A list built on the phone has no server record to change.
    final real = !p.b('grouped') && p.ni('id') != null;
    final canRename = real && app.isAdmin;
    final canDelete = real && !p.b('is_default') && (app.role == 'ml_engineer' || app.role == 'super_admin');
    // Classification projects get a tag. Detection is the usual kind and gets none.
    final cls = p.ns('task_type') == 'classification';
    final desc = p.ns('description');
    final sub = cls
        ? ['Classification', if (desc != null && desc.isNotEmpty) desc].join(', ')
        : desc ?? (p.b('is_default') ? 'Default project' : null);

    return Card(
      child: InkWell(
        onTap: () async {
          await push(BatchesScreen(projectId: p.ni('id'), projectName: p.s('name')));
          onChanged();
        },
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 14, 4, 0),
            child: Row(children: [
              SizedBox.square(
                dimension: 44,
                child: CustomPaint(
                  painter: ShapeFill(MaterialShapes.cookie7Sided, cs.secondaryContainer),
                  child: Icon(cls ? Icons.category_rounded : Icons.folder_copy_rounded, size: 22, color: cs.onSecondaryContainer),
                ),
              ),
              const SizedBox(width: 14),
              Expanded(
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text(p.s('name'), style: tt.titleMedium, maxLines: 1, overflow: TextOverflow.ellipsis),
                  if (sub != null)
                    Text(sub, style: tt.bodySmall!.copyWith(color: cs.onSurfaceVariant), maxLines: 1, overflow: TextOverflow.ellipsis),
                ]),
              ),
              if (canRename || canDelete)
                PopupMenuButton<String>(
                  tooltip: 'More',
                  icon: const Icon(Icons.more_vert_rounded),
                  onSelected: (v) => v == 'rename' ? _rename(context) : _delete(context),
                  itemBuilder: (_) => [
                    if (canRename) const PopupMenuItem(value: 'rename', child: ListTile(leading: Icon(Icons.edit_rounded), title: Text('Rename'))),
                    if (canDelete)
                      PopupMenuItem(
                        value: 'delete',
                        child: ListTile(leading: Icon(Icons.delete_rounded, color: cs.error), title: Text('Delete', style: TextStyle(color: cs.error))),
                      ),
                  ],
                )
              else
                const SizedBox(width: 12, height: 48),
            ]),
          ),
          const Spacer(),
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 0, 16, 16),
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Row(children: [
                _Num(groupDigits(n), n == 1 ? 'batch' : 'batches'),
                _Num(groupDigits(total), 'images'),
                _Num(groupDigits(done), 'done'),
                _Num(groupDigits((total - done).clamp(0, total)), 'pending'),
              ]),
              const SizedBox(height: 12),
              ProgressBar(value: p.d('progress_percentage') / 100, color: p.d('progress_percentage') >= 100 ? cs.verified : cs.primary),
            ]),
          ),
        ]),
      ),
    );
  }

  Future<void> _rename(BuildContext context) async {
    final app = AppScope.read(context);
    final name = await promptText(context, title: 'Rename project', label: 'Project name', initial: p.s('name'));
    if (name == null || name == p.s('name')) return;
    if (!context.mounted) return;
    if (await act(context, () => app.req((a) => a.patch('/projects/${p.i('id')}/', {'name': name})), done: 'Project renamed')) onChanged();
  }

  Future<void> _delete(BuildContext context) async {
    final app = AppScope.read(context);
    if (!await confirm(context, 'Delete "${p.s('name')}"?', 'Only an empty project can be deleted. Move or delete its batches first.', 'Delete',
        danger: true)) {
      return;
    }
    if (!context.mounted) return;
    if (await act(context, () => app.req((a) => a.delete('/projects/${p.i('id')}/')), done: 'Project deleted')) onChanged();
  }
}

class _Num extends StatelessWidget {
  final String value, label;
  const _Num(this.value, this.label);

  @override
  Widget build(BuildContext context) {
    final tt = Theme.of(context).textTheme;
    return Expanded(
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Text(value, style: tabular(emphasized(tt.titleLarge!)), maxLines: 1, overflow: TextOverflow.ellipsis),
        Text(label, style: tt.labelMedium!.copyWith(color: Theme.of(context).colorScheme.onSurfaceVariant)),
      ]),
    );
  }
}

/// Lets an admin pick another project for a batch and moves it there.
/// Returns true when the batch was moved.
Future<bool> moveBatchToProject(BuildContext context, {required int batchId, required String batchName, int? current}) async {
  final app = AppScope.read(context);
  final List<J> projects;
  try {
    projects = _rows(await app.req((a) => a.get('/projects/')));
  } catch (e) {
    app.showToast(errText(e), error: true);
    return false;
  }
  if (!context.mounted) return false;
  final target = await showDialog<J>(
    context: context,
    builder: (ctx) => SimpleDialog(
      title: Text('Move "$batchName" to'),
      children: [
        for (final p in projects)
          ListTile(
            contentPadding: const EdgeInsets.symmetric(horizontal: 24),
            leading: Icon(p.i('id') == current ? Icons.folder_rounded : Icons.folder_outlined),
            title: Text(p.s('name')),
            subtitle: p.i('id') == current ? const Text('It is here now') : null,
            enabled: p.i('id') != current,
            onTap: () => Navigator.pop(ctx, p),
          ),
      ],
    ),
  );
  if (target == null || !context.mounted) return false;
  return act(context, () => app.req((a) => a.patch('/batches/$batchId/', {'project': target.i('id')})),
      done: 'Moved to ${target.s('name')}');
}
