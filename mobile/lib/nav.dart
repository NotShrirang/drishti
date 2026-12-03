// App-wide navigation and snackbars.
//
// Every screen after login is a route on one Navigator, so each one has a real back
// button and Android's back gesture works everywhere. Snackbars go through one
// ScaffoldMessenger: when the visible screen has a floating action button, Flutter
// lifts the button above the snackbar by itself.

import 'package:material_ui/material_ui.dart';

import 'ui/theme.dart';

final GlobalKey<NavigatorState> navKey = GlobalKey<NavigatorState>();
final GlobalKey<ScaffoldMessengerState> messengerKey = GlobalKey<ScaffoldMessengerState>();

/// The navigator of the visible bottom-bar tab. Set by the signed-in shell.
NavigatorState? Function()? tabNavigator;

/// Push a screen with the Material shared-axis transition on the expressive spring.
/// It opens inside the current tab, under the bottom bar. [root] opens it above
/// everything instead, covering the bar (annotate does this).
Future<T?> push<T>(Widget screen, {ThemeData? theme, bool root = false}) {
  final nav = root ? navKey.currentState : (tabNavigator?.call() ?? navKey.currentState);
  if (nav == null) return Future.value();
  return nav.push<T>(SpringRoute<T>(builder: (_) => theme == null ? screen : Theme(data: theme, child: screen)));
}

/// Shared-axis page route: the new page slides in from the right and fades in, the old
/// page slides a little to the left and fades out. Reversed on back. The forward move
/// rides the expressive spring, so it settles with a tiny overshoot.
class SpringRoute<T> extends PageRoute<T> {
  final WidgetBuilder builder;
  SpringRoute({required this.builder});

  @override
  Color? get barrierColor => null;
  @override
  String? get barrierLabel => null;
  @override
  bool get maintainState => true;
  @override
  bool get opaque => true;
  @override
  Duration get transitionDuration => const Duration(milliseconds: Motion.spatialMs);
  @override
  Duration get reverseTransitionDuration => const Duration(milliseconds: 320);

  @override
  Widget buildPage(BuildContext context, Animation<double> animation, Animation<double> secondaryAnimation) =>
      Material(type: MaterialType.transparency, child: builder(context));

  @override
  Widget buildTransitions(BuildContext context, Animation<double> a, Animation<double> b, Widget child) {
    if (calm(context)) return child;
    final reverse = a.status == AnimationStatus.reverse;
    final inT = reverse ? Curves.easeInCubic.transform(a.value) : Motion.spatial.transform(a.value);
    final outT = Curves.easeOutCubic.transform(b.value);
    final w = MediaQuery.sizeOf(context).width;
    // Incoming: 30% of the width to 0, fading in early. Outgoing (b): 0 to -8%, fading a bit.
    return Transform.translate(
      offset: Offset((1 - inT) * w * 0.3 - outT * w * 0.08, 0),
      child: Opacity(
        opacity: (a.value * 2).clamp(0.0, 1.0) * (1 - 0.35 * outT),
        child: child,
      ),
    );
  }
}

/// How far floating action buttons move up while a snackbar shows, so the button sits
/// above the snackbar. Pages animate their FAB to this on a spring.
final ValueNotifier<double> snackLift = ValueNotifier(0);
ScaffoldFeatureController<SnackBar, SnackBarClosedReason>? _current;

/// Show a floating snackbar on whatever screen is on top. [action] adds a text button.
/// [above] lifts it over custom floating controls (the annotate toolbar), which the
/// Scaffold does not know about. A Scaffold FAB is lifted by Flutter itself.
void showSnack(String text, {bool error = false, String? actionLabel, VoidCallback? onAction, Duration? duration, double above = 0}) {
  final m = messengerKey.currentState;
  final ctx = messengerKey.currentContext;
  if (m == null || ctx == null) return;
  final cs = Theme.of(ctx).colorScheme;
  final tt = Theme.of(ctx).textTheme;
  final fg = error ? cs.onErrorContainer : cs.onInverseSurface;
  final w = MediaQuery.sizeOf(ctx).width;
  final side = ((w - 560) / 2).clamp(16.0, double.infinity);
  m.hideCurrentSnackBar();
  final c = m.showSnackBar(SnackBar(
    behavior: SnackBarBehavior.floating,
    margin: EdgeInsets.fromLTRB(side, 0, side, 16 + above),
    backgroundColor: error ? cs.errorContainer : cs.inverseSurface,
    duration: duration ?? Duration(seconds: error ? 6 : 3),
    showCloseIcon: error,
    closeIconColor: fg,
    content: Row(children: [
      Icon(error ? Icons.error_rounded : Icons.check_circle_rounded, color: fg, size: 20),
      const SizedBox(width: 12),
      Expanded(child: Text(text, style: tt.bodyMedium!.copyWith(color: fg))),
    ]),
    action: actionLabel == null
        ? null
        : SnackBarAction(
            label: actionLabel,
            textColor: error ? cs.error : cs.inversePrimary,
            onPressed: onAction ?? () {},
          ),
  ));
  _current = c;
  // Snackbar height: about 48 for one line, 68 for two (roughly 40 characters a line on a
  // phone), plus a 12 gap. Lift the FAB by that; drop it back when this snackbar closes.
  snackLift.value = (text.length > 40 || error ? 68.0 : 48.0) + 12 + 16;
  c.closed.then((_) {
    if (identical(_current, c)) snackLift.value = 0;
  });
}
