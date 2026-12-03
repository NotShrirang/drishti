// Building blocks shared by every screen, so all of them look and move the same.

import 'package:material_ui/material_ui.dart';

import '../../data/api.dart';
import '../../main.dart';
import '../../nav.dart';
import '../theme.dart';
import '../screens/shell.dart';
import 'brand.dart';
import 'nav_bar.dart';
import 'scroll_bar.dart';

/// A full screen: pinned top bar with a back button, a large title that the bar takes
/// over when scrolled, pull to refresh, and an optional floating action button.
/// Snackbars lift the FAB above them, because both live in this Scaffold.
class DrishtiPage extends StatefulWidget {
  final String title;
  final String? subtitle;
  final List<Widget> slivers;
  final List<Widget> actions;
  final Widget? fab;
  final Future<void> Function()? onRefresh;

  /// False hides the top left button. Otherwise pushed screens get Back and the first
  /// screen of a tab gets the drawer button.
  final bool showBack;
  final Widget? leading;

  /// Replaces the navigation bar while shown, for example the selection actions.
  final Widget? bottomBar;

  /// Which item of the bottom navigation bar this screen belongs to (see [Section]).
  final int section;

  /// Content width cap on wide screens. Grids pass a bigger value.
  final double maxWidth;

  /// The first screen of a bottom bar tab. It has no top bar of its own: the shell draws
  /// one fixed bar (menu, search, sync, account) over all four tabs.
  final bool tabRoot;

  const DrishtiPage({
    super.key,
    required this.title,
    this.subtitle,
    required this.slivers,
    this.actions = const [],
    this.fab,
    this.onRefresh,
    this.showBack = true,
    this.leading,
    this.bottomBar,
    this.section = Section.home,
    this.maxWidth = readingWidth,
    this.tabRoot = false,
  });

  @override
  State<DrishtiPage> createState() => _DrishtiPageState();
}

class _DrishtiPageState extends State<DrishtiPage> {
  final _scroll = ScrollController();

  @override
  void initState() {
    super.initState();
    if (widget.tabRoot) _scroll.addListener(_report);
  }

  /// Tell the shell's top bar whether content is under it, so it fills in.
  void _report() => TabScope.of(context)?.value = _scroll.offset > 1;

  @override
  void dispose() {
    _scroll.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final tt = Theme.of(context).textTheme;
    final cs = Theme.of(context).colorScheme;
    final w = MediaQuery.sizeOf(context).width;
    final side = ((w - widget.maxWidth) / 2).clamp(0.0, double.infinity);
    // What covers the bottom of this page: the frosted navigation bar on Android 17, or
    // the system navigation on a full screen page. Read here, outside the Scaffold below:
    // that Scaffold has a bottomNavigationBar slot, so it drops this padding for its body,
    // and a FAB placed with the inner value ended up behind the frosted bar.
    final below = MediaQuery.paddingOf(context).bottom;
    final scroll = CustomScrollView(
      controller: _scroll,
      physics: const AlwaysScrollableScrollPhysics(parent: BouncingScrollPhysics()),
      slivers: [
        if (widget.tabRoot)
          const TabTopSpace()
        else
          ScrollBarSliver(
            controller: _scroll,
            title: widget.title,
            titleAt: 64,
            // Back on a pushed screen. The first screen of a tab opens the drawer instead.
            leading: widget.leading ?? (widget.showBack ? topLeading(context) : null),
            actions: [...widget.actions, const SizedBox(width: 8)],
          ),
        SliverPadding(
          padding: EdgeInsets.symmetric(horizontal: side),
          sliver: SliverMainAxisGroup(slivers: [
            SliverToBoxAdapter(
              child: Padding(
                padding: const EdgeInsets.fromLTRB(24, 4, 24, 16),
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text(widget.title, style: emphasized(tt.headlineLarge!, weight: 650), maxLines: 3, overflow: TextOverflow.ellipsis),
                  if (widget.subtitle != null) ...[
                    const SizedBox(height: 4),
                    Text(widget.subtitle!, style: tt.bodyLarge!.copyWith(color: cs.onSurfaceVariant)),
                  ],
                ]),
              ),
            ),
            ...widget.slivers,
            // Room at the end so the last item can scroll clear of the FAB and of the
            // frosted navigation bar (Android 17).
            SliverToBoxAdapter(child: SizedBox(height: (widget.fab != null ? 104 : 32) + below)),
          ]),
        ),
      ],
    );
    final body = widget.onRefresh == null
        ? scroll
        : RefreshIndicator(onRefresh: widget.onRefresh!, edgeOffset: MediaQuery.paddingOf(context).top + 64, child: scroll);
    // The navigation bar belongs to the shell around every tab, so it never moves.
    // [bottomBar] here is a page's own bar, like the selection actions.
    return Scaffold(
      // The FAB is drawn here, not in Scaffold.floatingActionButton. The Scaffold would put
      // snackbars above its FAB; we want the FAB to rise above the snackbar instead.
      body: widget.fab == null
          ? body
          : Stack(children: [
              Positioned.fill(child: body),
              LiftedFab(bottom: below, child: SpringIn(child: widget.fab!)),
            ]),
      bottomNavigationBar: AnimatedSwitcher(
        duration: motion(context, Motion.spatialMs),
        switchInCurve: Motion.spatial,
        transitionBuilder: (c, a) => SizeTransition(sizeFactor: a, alignment: Alignment.topCenter, child: c),
        child: widget.bottomBar ?? const SizedBox.shrink(key: ValueKey('none')),
      ),
    );
  }
}

/// Loading for a screen backed by one GET. Gives [data], [error], [fromCache] and
/// [load]. Loads on open and again whenever the app comes back online.
mixin Loads<W extends StatefulWidget> on State<W> {
  dynamic data;
  Object? error;
  bool fromCache = false;
  bool get loading => data == null && error == null;

  String get path;
  Map<String, Object?>? get query => null;

  ValueNotifier<int>? _online;

  @override
  void initState() {
    super.initState();
    _online = AppScope.read(context).onlineAgain..addListener(_reload);
    load();
  }

  void _reload() => load();

  @override
  void dispose() {
    _online?.removeListener(_reload);
    super.dispose();
  }

  Future<void> load() async {
    try {
      final (d, c) = await AppScope.read(context).fetch(path, query);
      if (!mounted) return;
      setState(() {
        data = d;
        fromCache = c;
        error = null;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() => error = data == null ? e : null);
      if (data != null) AppScope.read(context).showToast(errText(e), error: true);
    }
  }
}

/// Note shown at the top of a screen that is showing the copy saved on the phone.
class OfflineNote extends StatelessWidget {
  const OfflineNote({super.key});

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    return Padding(
      padding: const EdgeInsets.fromLTRB(16, 0, 16, 12),
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
        decoration: BoxDecoration(color: cs.secondaryContainer, borderRadius: BorderRadius.circular(Corners.l)),
        child: Row(children: [
          Icon(Icons.cloud_off_rounded, size: 20, color: cs.onSecondaryContainer),
          const SizedBox(width: 12),
          Expanded(
            child: Text('You are offline. This is the copy saved on this phone.',
                style: Theme.of(context).textTheme.bodyMedium!.copyWith(color: cs.onSecondaryContainer)),
          ),
        ]),
      ),
    );
  }
}

/// Floating action button in the bottom right corner. When a snackbar shows it rises
/// above it on the expressive spring, and settles back when the snackbar goes.
class LiftedFab extends StatelessWidget {
  final Widget child;

  /// Space taken at the bottom by bars drawn over the page. Defaults to the bottom
  /// padding where the FAB is placed.
  final double? bottom;
  const LiftedFab({super.key, required this.child, this.bottom});

  @override
  Widget build(BuildContext context) {
    final pad = MediaQuery.paddingOf(context);
    final below = bottom ?? pad.bottom;
    return ValueListenableBuilder<double>(
      valueListenable: snackLift,
      builder: (context, lift, child) => TweenAnimationBuilder<double>(
        tween: Tween(end: lift),
        duration: motion(context, Motion.spatialMs),
        curve: Motion.spatial,
        builder: (context, v, child) => Positioned(
          right: 16 + pad.right,
          bottom: 16 + below + v,
          child: child!,
        ),
        child: child,
      ),
      child: child,
    );
  }
}

/// Pops a child in on the expressive spring the first time it shows. For FABs.
class SpringIn extends StatelessWidget {
  final Widget child;
  const SpringIn({super.key, required this.child});

  @override
  Widget build(BuildContext context) => TweenAnimationBuilder<double>(
        tween: Tween(begin: 0, end: 1),
        duration: motion(context, Motion.spatialMs),
        curve: Motion.spatial,
        builder: (_, t, c) => Transform.scale(scale: 0.6 + 0.4 * t, child: Opacity(opacity: t.clamp(0, 1), child: c)),
        child: child,
      );
}

/// Section heading inside a page.
class SectionTitle extends StatelessWidget {
  final String text;
  final Widget? trailing;
  const SectionTitle(this.text, {super.key, this.trailing});

  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.fromLTRB(24, 24, 16, 10),
        child: Row(children: [
          Expanded(child: Text(text, style: Theme.of(context).textTheme.titleLarge)),
          ?trailing,
        ]),
      );
}

/// Grouped block like Android's settings: rounded outside, thin gaps between items.
class Grouped extends StatelessWidget {
  final List<Widget> children;
  final EdgeInsetsGeometry padding;

  /// Background of the items. Defaults to surfaceContainerLow; sheets pass a stronger
  /// one, because their own background is surfaceContainerLow too.
  final Color? color;
  const Grouped({super.key, required this.children, this.padding = const EdgeInsets.symmetric(horizontal: 16), this.color});

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    const big = Radius.circular(Corners.xl), small = Radius.circular(Corners.xs);
    return Padding(
      padding: padding,
      child: Column(children: [
        for (var i = 0; i < children.length; i++)
          Padding(
            padding: EdgeInsets.only(bottom: i == children.length - 1 ? 0 : 2),
            child: Material(
              color: color ?? cs.surfaceContainerLow,
              borderRadius: BorderRadius.vertical(
                top: i == 0 ? big : small,
                bottom: i == children.length - 1 ? big : small,
              ),
              clipBehavior: Clip.antiAlias,
              child: children[i],
            ),
          ),
      ]),
    );
  }
}

/// The same grouped look for one row inside a sliver list.
BorderRadius groupRadius(int i, int n) {
  const big = Radius.circular(Corners.xl), small = Radius.circular(Corners.xs);
  return BorderRadius.vertical(top: i == 0 ? big : small, bottom: i == n - 1 ? big : small);
}

/// A number with a label, on a tonal tile. [tone] picks the container colour.
class StatTile extends StatelessWidget {
  final String label;
  final int value;
  final IconData icon;
  final Color? tone;
  final String? sub;
  const StatTile({super.key, required this.label, required this.value, required this.icon, this.tone, this.sub});

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    final tt = Theme.of(context).textTheme;
    final c = tone ?? cs.primary;
    return Container(
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(color: c.withValues(alpha: 0.12), borderRadius: BorderRadius.circular(Corners.lPlus)),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, mainAxisSize: MainAxisSize.min, children: [
        Icon(icon, color: c, size: 22),
        const SizedBox(height: 10),
        CountUp(value, style: emphasized(tt.headlineMedium!, weight: 700)),
        Text(label, style: tt.labelLarge!.copyWith(color: cs.onSurfaceVariant), maxLines: 1, overflow: TextOverflow.ellipsis),
        if (sub != null) Text(sub!, style: tt.bodySmall!.copyWith(color: cs.onSurfaceVariant), maxLines: 1, overflow: TextOverflow.ellipsis),
      ]),
    );
  }
}

/// Grid of stat tiles: 2 across on phones, more on wide screens.
class StatGrid extends StatelessWidget {
  final List<Widget> tiles;
  const StatGrid({super.key, required this.tiles});

  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.symmetric(horizontal: 16),
        child: LayoutBuilder(builder: (context, c) {
          final cols = c.maxWidth > 560 ? (tiles.length == 5 ? 5 : 4) : 2;
          final w = (c.maxWidth - 8 * (cols - 1)) / cols;
          // An odd count in two columns would leave a gap at the end: the first tile
          // (the total) takes the full row instead.
          final wideFirst = cols == 2 && tiles.length.isOdd;
          return Wrap(spacing: 8, runSpacing: 8, children: [
            for (var i = 0; i < tiles.length; i++) SizedBox(width: wideFirst && i == 0 ? c.maxWidth : w, child: tiles[i]),
          ]);
        }),
      );
}

/// Small coloured chip for a status word.
class StatusChip extends StatelessWidget {
  final String text;
  final Color color;
  final IconData? icon;
  const StatusChip(this.text, {super.key, required this.color, this.icon});

  @override
  Widget build(BuildContext context) => Container(
        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
        decoration: BoxDecoration(color: color.withValues(alpha: 0.16), borderRadius: BorderRadius.circular(Corners.s)),
        child: Row(mainAxisSize: MainAxisSize.min, children: [
          if (icon != null) ...[Icon(icon, size: 14, color: color), const SizedBox(width: 4)],
          Text(text, style: Theme.of(context).textTheme.labelMedium!.copyWith(color: Color.lerp(color, Theme.of(context).colorScheme.onSurface, 0.3))),
        ]),
      );
}

/// Batch status word and colour. Values from the backend Batch model.
(String, Color, IconData) batchStatus(ColorScheme cs, String s) => switch (s) {
      'pending' => ('Waiting', cs.outline, Icons.schedule_rounded),
      'downloading' => ('Downloading', cs.tertiary, Icons.cloud_download_rounded),
      'extracting' => ('Extracting', cs.tertiary, Icons.unarchive_rounded),
      'splitting_frames' => ('Splitting frames', cs.tertiary, Icons.movie_rounded),
      'inferencing' => ('Running model', cs.tertiary, Icons.auto_awesome_rounded),
      'processing' => ('Processing', cs.tertiary, Icons.sync_rounded),
      'ready' => ('Ready', cs.primary, Icons.check_circle_rounded),
      'in_progress' => ('In progress', cs.inProgress, Icons.edit_rounded),
      'completed' => ('Completed', cs.verified, Icons.task_alt_rounded),
      'failed' => ('Failed', cs.error, Icons.error_rounded),
      _ => (s.replaceAll('_', ' '), cs.outline, Icons.circle_outlined),
    };

bool batchBusy(String s) => const {'pending', 'downloading', 'extracting', 'splitting_frames', 'inferencing', 'processing'}.contains(s);

String roleText(String r) => switch (r) {
      'data_annotator' => 'Annotator',
      'data_admin' => 'Data admin',
      'ml_engineer' => 'ML engineer',
      'super_admin' => 'Super admin',
      _ => r,
    };

/// Image from the server: presigned R2 URL when given, else the authenticated /serve/ URL.
/// Decoded at a small size for grids.
class NetImage extends StatelessWidget {
  final int imageId;
  final String? presigned;
  final int decodeWidth;
  final BoxFit fit;
  const NetImage({super.key, required this.imageId, this.presigned, this.decodeWidth = 360, this.fit = BoxFit.cover});

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    final api = AppScope.of(context).api;
    if (api == null) return ColoredBox(color: cs.surfaceContainerHighest);
    final dpr = MediaQuery.devicePixelRatioOf(context);
    return Image.network(
      api.imageUrl(imageId, presigned),
      headers: api.imageHeaders(presigned),
      fit: fit,
      cacheWidth: (decodeWidth * dpr).round(),
      gaplessPlayback: true,
      frameBuilder: (_, child, frame, sync) => sync
          ? child
          : AnimatedOpacity(
              opacity: frame == null ? 0 : 1,
              duration: motion(context, Motion.effectsMs),
              child: child,
            ),
      loadingBuilder: (_, child, p) => p == null ? child : ColoredBox(color: cs.surfaceContainerHighest, child: child),
      errorBuilder: (_, _, _) => ColoredBox(
        color: cs.surfaceContainerHighest,
        child: Center(child: Icon(Icons.broken_image_rounded, color: cs.onSurfaceVariant)),
      ),
    );
  }
}

/// Centered message for empty lists and failures. [onRetry] adds a button.
class Message extends StatelessWidget {
  final IconData icon;
  final String title;
  final String? body;
  final VoidCallback? onRetry;
  final String retryLabel;
  const Message({super.key, required this.icon, required this.title, this.body, this.onRetry, this.retryLabel = 'Try again'});

  factory Message.error(Object e, {VoidCallback? onRetry}) =>
      Message(icon: Icons.cloud_off_rounded, title: 'Could not load this', body: errText(e), onRetry: onRetry);

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    final tt = Theme.of(context).textTheme;
    return Padding(
      padding: const EdgeInsets.all(32),
      child: Column(mainAxisSize: MainAxisSize.min, children: [
        SizedBox.square(
          dimension: 72,
          child: CustomPaint(
            painter: ShapeFill(MaterialShapes.cookie9Sided, cs.secondaryContainer),
            child: Icon(icon, color: cs.onSecondaryContainer, size: 30),
          ),
        ),
        const SizedBox(height: 16),
        Text(title, style: tt.titleLarge, textAlign: TextAlign.center),
        if (body != null) ...[
          const SizedBox(height: 6),
          Text(body!, style: tt.bodyMedium!.copyWith(color: cs.onSurfaceVariant), textAlign: TextAlign.center),
        ],
        if (onRetry != null) ...[
          const SizedBox(height: 20),
          FilledButton.tonal(onPressed: onRetry, child: Text(retryLabel)),
        ],
      ]),
    );
  }
}

class ShapeFill extends CustomPainter {
  final RoundedPolygon shape;
  final Color color;
  ShapeFill(this.shape, this.color);

  @override
  void paint(Canvas canvas, Size size) => canvas.drawPath(shapePath(shape, Offset.zero & size), Paint()..color = color);

  @override
  bool shouldRepaint(ShapeFill o) => o.color != color || o.shape != shape;
}

/// Sliver that fills the rest of the screen with a loader, an error, or nothing.
Widget loadingSliver() =>
    const SliverFillRemaining(hasScrollBody: false, child: Center(child: ExpressiveLoader(size: 64, contained: true)));

Widget messageSliver(Widget m) => SliverFillRemaining(hasScrollBody: false, child: Center(child: m));

/// Material confirm dialog. Returns true when the action was chosen.
Future<bool> confirm(BuildContext context, String title, String body, String action, {bool danger = false}) async {
  final cs = Theme.of(context).colorScheme;
  final ok = await showDialog<bool>(
    context: context,
    builder: (ctx) => AlertDialog(
      title: Text(title),
      content: Text(body),
      actions: [
        TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Cancel')),
        FilledButton(
          style: FilledButton.styleFrom(
            minimumSize: const Size(64, 44),
            backgroundColor: danger ? cs.error : null,
            foregroundColor: danger ? cs.onError : null,
          ),
          onPressed: () => Navigator.pop(ctx, true),
          child: Text(action),
        ),
      ],
    ),
  );
  return ok ?? false;
}

/// Dialog with one text field. Returns the text, or null when cancelled.
Future<String?> promptText(
  BuildContext context, {
  required String title,
  required String label,
  String initial = '',
  String action = 'Save',
  String? body,
  int maxLines = 1,
  bool allowEmpty = false,
}) {
  final c = TextEditingController(text: initial);
  return showDialog<String>(
    context: context,
    builder: (ctx) => StatefulBuilder(
      builder: (ctx, set) => AlertDialog(
        title: Text(title),
        content: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
          if (body != null) ...[Text(body), const SizedBox(height: 16)],
          TextField(
            controller: c,
            autofocus: true,
            maxLines: maxLines,
            minLines: 1,
            onChanged: (_) => set(() {}),
            decoration: InputDecoration(labelText: label),
          ),
        ]),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('Cancel')),
          FilledButton(
            style: FilledButton.styleFrom(minimumSize: const Size(64, 44)),
            onPressed: !allowEmpty && c.text.trim().isEmpty ? null : () => Navigator.pop(ctx, c.text.trim()),
            child: Text(action),
          ),
        ],
      ),
    ),
  );
}

/// Run a server action with a snackbar on success or failure. Returns true on success.
Future<bool> act(BuildContext context, Future<void> Function() f, {String? done}) async {
  final app = AppScope.read(context);
  try {
    await f();
    if (done != null) app.showToast(done);
    return true;
  } catch (e) {
    app.showToast(errText(e), error: true);
    return false;
  }
}

/// "3 min ago" style text for an ISO timestamp.
String timeAgo(String iso) {
  final t = DateTime.tryParse(iso);
  if (t == null) return '';
  final d = DateTime.now().difference(t.toLocal());
  if (d.inMinutes < 1) return 'just now';
  if (d.inHours < 1) return '${d.inMinutes} min ago';
  if (d.inDays < 1) return '${d.inHours} h ago';
  if (d.inDays < 30) return '${d.inDays} d ago';
  return shortDate(iso);
}

/// "12 Mar 2026" for an ISO timestamp.
String shortDate(String iso) {
  final t = DateTime.tryParse(iso)?.toLocal();
  if (t == null) return '';
  const m = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return '${t.day} ${m[t.month - 1]} ${t.year}';
}

/// Seconds as "42 s", "3.5 min" or "2.1 h".
String duration(double s) {
  if (s <= 0) return 'N/A';
  if (s < 60) return '${s.toStringAsFixed(s < 10 ? 1 : 0)} s';
  if (s < 3600) return '${(s / 60).toStringAsFixed(1)} min';
  return '${(s / 3600).toStringAsFixed(1)} h';
}
