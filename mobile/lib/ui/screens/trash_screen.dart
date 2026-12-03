// Trash. Port of the webapp Trash page: deleted images, restore, delete forever.
// Delete forever is only offered to ML engineers and super admins: the server refuses
// it for data admins (the webapp shows the button anyway).

import 'package:material_ui/material_ui.dart';

import '../../data/api.dart';
import '../../main.dart';
import '../../nav.dart';
import '../theme.dart';
import '../widgets/brand.dart';
import '../widgets/page.dart';

class TrashScreen extends StatefulWidget {
  const TrashScreen({super.key});

  @override
  State<TrashScreen> createState() => _TrashScreenState();
}

class _TrashScreenState extends State<TrashScreen> {
  final List<J> _items = [];
  int _page = 0, _total = 0;
  bool _hasNext = true, _loading = false;
  Object? _error;
  final Set<int> _sel = {};

  @override
  void initState() {
    super.initState();
    _more();
  }

  Future<void> _reload() async {
    setState(() {
      _items.clear();
      _page = 0;
      _hasNext = true;
      _sel.clear();
      _error = null;
    });
    await _more();
  }

  Future<void> _more() async {
    if (_loading || !_hasNext) return;
    _loading = true;
    try {
      final d = J.of(await AppScope.read(context).req((a) => a.get('/images/trash/', {'page': _page + 1, 'page_size': 40})));
      if (!mounted) return;
      setState(() {
        _items.addAll(d.l('results'));
        _page++;
        _total = d.i('total_count');
        _hasNext = d.b('has_next');
      });
    } catch (e) {
      if (mounted) setState(() => _error = _items.isEmpty ? e : null);
    } finally {
      _loading = false;
    }
  }

  Future<void> _restore(List<int> ids) async {
    final n = ids.length;
    if (!await confirm(context, 'Restore $n ${n == 1 ? 'image' : 'images'}?', 'They go back into their batch with their boxes.', 'Restore')) return;
    if (!mounted) return;
    final app = AppScope.read(context);
    if (await act(context, () => app.req((a) => a.post('/images/restore/', {'image_ids': ids})), done: '$n restored')) _drop(ids);
  }

  Future<void> _destroy(List<int> ids) async {
    final n = ids.length;
    if (!await confirm(context, 'Delete $n forever?', 'The files and boxes are removed from the server. This cannot be undone.', 'Delete forever',
        danger: true)) {
      return;
    }
    if (!mounted) return;
    final app = AppScope.read(context);
    if (await act(context, () => app.req((a) => a.post('/images/permanent_delete/', {'image_ids': ids})), done: '$n deleted forever')) _drop(ids);
  }

  void _drop(List<int> ids) => setState(() {
        _items.removeWhere((i) => ids.contains(i.i('id')));
        _total -= ids.length;
        _sel.removeAll(ids);
      });

  @override
  Widget build(BuildContext context) {
    final app = AppScope.of(context);
    final cs = Theme.of(context).colorScheme;
    final tt = Theme.of(context).textTheme;
    final canDestroy = app.role == 'ml_engineer' || app.role == 'super_admin';
    return DrishtiPage(
      title: 'Trash',
      subtitle: _page == 0 ? null : '${groupDigits(_total)} deleted images',
      onRefresh: _reload,
      maxWidth: 1000,
      bottomBar: _sel.isEmpty
          ? null
          : BottomAppBar(
              color: cs.surfaceContainer,
              child: Row(children: [
                IconButton(tooltip: 'Clear selection', onPressed: () => setState(_sel.clear), icon: const Icon(Icons.close_rounded)),
                Expanded(child: Text('${_sel.length} selected', style: tabular(tt.titleMedium!))),
                if (_sel.length < _items.length)
                  TextButton(onPressed: () => setState(() => _sel.addAll(_items.map((i) => i.i('id')))), child: const Text('All loaded')),
                IconButton(tooltip: 'Restore', onPressed: () => _restore(_sel.toList()), icon: const Icon(Icons.restore_from_trash_rounded)),
                if (canDestroy)
                  IconButton(tooltip: 'Delete forever', onPressed: () => _destroy(_sel.toList()), icon: Icon(Icons.delete_forever_rounded, color: cs.error)),
              ]),
            ),
      slivers: [
        if (_items.isEmpty && _error != null)
          messageSliver(Message.error(_error!, onRetry: _reload))
        else if (_items.isEmpty && _hasNext)
          loadingSliver()
        else if (_items.isEmpty)
          messageSliver(const Message(icon: Icons.delete_outline_rounded, title: 'Trash is empty', body: 'Deleted images show up here.'))
        else ...[
          SliverPadding(
            padding: const EdgeInsets.symmetric(horizontal: 16),
            sliver: SliverGrid.builder(
              gridDelegate: const SliverGridDelegateWithMaxCrossAxisExtent(maxCrossAxisExtent: 200, mainAxisSpacing: 8, crossAxisSpacing: 8, childAspectRatio: 0.78),
              itemCount: _items.length,
              itemBuilder: (_, i) {
                if (i >= _items.length - 8) _more();
                final it = _items[i];
                final id = it.i('id');
                final on = _sel.contains(id);
                return AnimatedScale(
                  scale: on ? 0.92 : 1,
                  duration: motion(context, Motion.fastMs),
                  curve: Motion.spatialFast,
                  child: Material(
                    color: cs.surfaceContainerLow,
                    shape: RoundedRectangleBorder(
                      borderRadius: BorderRadius.circular(on ? Corners.xl : Corners.l),
                      side: on ? BorderSide(color: cs.primary, width: 3) : BorderSide.none,
                    ),
                    clipBehavior: Clip.antiAlias,
                    child: InkWell(
                      onTap: _sel.isNotEmpty
                          ? () => setState(() => on ? _sel.remove(id) : _sel.add(id))
                          : () => push(_Viewer(items: _items, start: i, canDestroy: canDestroy, onRestore: _restore, onDestroy: _destroy)),
                      onLongPress: () => setState(() => _sel.add(id)),
                      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                        Expanded(
                          child: Stack(fit: StackFit.expand, children: [
                            NetImage(imageId: id, presigned: it.ns('image_url'), decodeWidth: 220),
                            if (_sel.isNotEmpty)
                              Positioned(
                                top: 6,
                                right: 6,
                                child: Icon(on ? Icons.check_circle_rounded : Icons.radio_button_unchecked_rounded, color: on ? cs.primary : Colors.white),
                              ),
                          ]),
                        ),
                        Padding(
                          padding: const EdgeInsets.fromLTRB(10, 8, 10, 10),
                          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                            Text(it.s('filename'), style: tt.labelLarge, maxLines: 1, overflow: TextOverflow.ellipsis),
                            Text('${it.s('batch_name')}, ${timeAgo(it.s('deleted_at'))}',
                                style: tt.bodySmall!.copyWith(color: cs.onSurfaceVariant), maxLines: 1, overflow: TextOverflow.ellipsis),
                          ]),
                        ),
                      ]),
                    ),
                  ),
                );
              },
            ),
          ),
          if (_hasNext) const SliverToBoxAdapter(child: Padding(padding: EdgeInsets.all(20), child: Center(child: ExpressiveLoader(size: 36)))),
        ],
      ],
    );
  }
}

/// Full-screen look at deleted images. Swipe between them, pinch to zoom.
class _Viewer extends StatefulWidget {
  final List<J> items;
  final int start;
  final bool canDestroy;
  final Future<void> Function(List<int>) onRestore, onDestroy;
  const _Viewer({required this.items, required this.start, required this.canDestroy, required this.onRestore, required this.onDestroy});

  @override
  State<_Viewer> createState() => _ViewerState();
}

class _ViewerState extends State<_Viewer> {
  late final _pc = PageController(initialPage: widget.start);
  late int _i = widget.start;

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    final tt = Theme.of(context).textTheme;
    if (widget.items.isEmpty) return const SizedBox.shrink();
    final it = widget.items[_i.clamp(0, widget.items.length - 1)];
    return Theme(
      data: Themes.of(context).dark,
      child: Builder(builder: (context) {
        final dcs = Theme.of(context).colorScheme;
        return Scaffold(
          backgroundColor: dcs.surfaceContainerLowest,
          body: Stack(children: [
            PageView.builder(
              controller: _pc,
              itemCount: widget.items.length,
              onPageChanged: (i) => setState(() => _i = i),
              itemBuilder: (_, i) => InteractiveViewer(
                maxScale: 8,
                child: Center(child: NetImage(imageId: widget.items[i].i('id'), presigned: widget.items[i].ns('image_url'), decodeWidth: 1600, fit: BoxFit.contain)),
              ),
            ),
            Positioned(
              top: 0,
              left: 0,
              right: 0,
              child: Glass(
                color: dcs.surfaceContainer,
                child: SafeArea(
                  bottom: false,
                  child: SizedBox(
                    height: 64,
                    child: Row(children: [
                      const SizedBox(width: 4),
                      IconButton(tooltip: 'Back', onPressed: () => Navigator.pop(context), icon: const Icon(Icons.arrow_back_rounded)),
                      Expanded(
                        child: Column(mainAxisAlignment: MainAxisAlignment.center, crossAxisAlignment: CrossAxisAlignment.start, children: [
                          Text(it.s('filename'), style: tt.titleMedium!.copyWith(color: dcs.onSurface), maxLines: 1, overflow: TextOverflow.ellipsis),
                          Text('${it.s('batch_name')}, deleted ${timeAgo(it.s('deleted_at'))}', style: tt.bodySmall!.copyWith(color: dcs.onSurfaceVariant)),
                        ]),
                      ),
                    ]),
                  ),
                ),
              ),
            ),
            Positioned(
              left: 16,
              right: 16,
              bottom: MediaQuery.paddingOf(context).bottom + 16,
              child: Row(mainAxisAlignment: MainAxisAlignment.center, children: [
                FilledButton.tonalIcon(
                  onPressed: () async {
                    await widget.onRestore([it.i('id')]);
                    if (mounted && !widget.items.contains(it)) Navigator.pop(this.context);
                  },
                  icon: const Icon(Icons.restore_from_trash_rounded),
                  label: const Text('Restore'),
                ),
                if (widget.canDestroy) ...[
                  const SizedBox(width: 10),
                  FilledButton.icon(
                    style: FilledButton.styleFrom(backgroundColor: cs.error, foregroundColor: cs.onError),
                    onPressed: () async {
                      await widget.onDestroy([it.i('id')]);
                      if (mounted && !widget.items.contains(it)) Navigator.pop(this.context);
                    },
                    icon: const Icon(Icons.delete_forever_rounded),
                    label: const Text('Delete forever'),
                  ),
                ],
              ]),
            ),
          ]),
        );
      }),
    );
  }
}
