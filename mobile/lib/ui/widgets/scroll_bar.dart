import 'package:material_ui/material_ui.dart';

import '../theme.dart';

/// Pinned top app bar. At rest it is transparent and the page shows a large headline.
/// Once content scrolls under it, the bar fills in (frosted glass on Android 17,
/// the tonal "scrolled under" colour elsewhere) and the small title fades in.
class ScrollBarSliver extends StatelessWidget {
  final ScrollController controller;
  final String title;
  final Widget? leading;
  final List<Widget> actions;

  /// Scroll offset where the small title is fully shown.
  final double titleAt;
  const ScrollBarSliver({
    super.key,
    required this.controller,
    required this.title,
    this.leading,
    this.actions = const [],
    this.titleAt = 72,
  });

  @override
  Widget build(BuildContext context) {
    final top = MediaQuery.paddingOf(context).top;
    return SliverPersistentHeader(
      pinned: true,
      delegate: _Delegate(this, top + 64),
    );
  }
}

class _Delegate extends SliverPersistentHeaderDelegate {
  final ScrollBarSliver w;
  final double height;
  _Delegate(this.w, this.height);

  @override
  double get minExtent => height;
  @override
  double get maxExtent => height;

  @override
  Widget build(BuildContext context, double shrinkOffset, bool overlapsContent) {
    final cs = Theme.of(context).colorScheme;
    final tt = Theme.of(context).textTheme;
    return ListenableBuilder(
      listenable: w.controller,
      builder: (context, _) {
        // During a page switch two scroll views can share the controller for a moment.
        // `offset` asserts there is only one, so read the newest position.
        final off = w.controller.hasClients ? w.controller.positions.last.pixels : 0.0;
        final under = off > 1;
        final titleT = ((off - w.titleAt * 0.4) / (w.titleAt * 0.6)).clamp(0.0, 1.0);
        final bar = SafeArea(
          bottom: false,
          child: SizedBox(
            height: 64,
            child: Row(children: [
              ?w.leading,
              Expanded(
                child: Opacity(
                  opacity: titleT,
                  child: Transform.translate(
                    offset: Offset(0, 8 * (1 - titleT)),
                    child: Text(w.title, style: tt.titleLarge, maxLines: 1, overflow: TextOverflow.ellipsis),
                  ),
                ),
              ),
              ...w.actions,
            ]),
          ),
        );
        if (Device.glass) {
          return Stack(fit: StackFit.expand, children: [
            AnimatedOpacity(
              duration: motion(context, Motion.effectsMs),
              opacity: under ? 1 : 0,
              child: Glass(color: cs.surfaceContainer, tint: 0.7, child: const SizedBox.expand()),
            ),
            bar,
          ]);
        }
        return AnimatedContainer(
          duration: motion(context, Motion.effectsMs),
          color: under ? cs.surfaceContainer : cs.surface,
          child: bar,
        );
      },
    );
  }

  @override
  bool shouldRebuild(_Delegate old) => old.w != w || old.height != height;
}
