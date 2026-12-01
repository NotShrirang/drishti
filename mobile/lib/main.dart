import 'package:dynamic_color/dynamic_color.dart';
import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';

import 'app_state.dart';
import 'data/store.dart';
import 'ui/screens/annotate_screen.dart';
import 'ui/screens/images_screen.dart';
import 'ui/screens/login_screen.dart';
import 'ui/screens/work_screen.dart';
import 'ui/theme.dart';
import 'ui/widgets/overlays.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  await Future.wait([initStorage(), Device.init()]);
  SystemChrome.setEnabledSystemUIMode(SystemUiMode.edgeToEdge);
  runApp(DrishtiApp(state: AppState()));
}

class DrishtiApp extends StatelessWidget {
  final AppState state;
  const DrishtiApp({super.key, required this.state});

  @override
  Widget build(BuildContext context) {
    // Material You: use the wallpaper colours when the phone offers them (Android 12+).
    return DynamicColorBuilder(builder: (lightDynamic, darkDynamic) {
      final light = buildTheme(schemeFor(Brightness.light, lightDynamic));
      final dark = buildTheme(schemeFor(Brightness.dark, darkDynamic));
      return Themes(
        light: light,
        dark: dark,
        child: ValueListenableBuilder<String>(
          valueListenable: state.theme,
          builder: (_, mode, home) => MaterialApp(
            title: 'Drishti',
            debugShowCheckedModeBanner: false,
            theme: light,
            darkTheme: dark,
            themeMode: switch (mode) {
              'light' => ThemeMode.light,
              'dark' => ThemeMode.dark,
              _ => ThemeMode.system,
            },
            // Colour changes between light and dark fade over the spring's effects timing.
            themeAnimationDuration: const Duration(milliseconds: Motion.slowMs),
            themeAnimationCurve: Curves.easeInOutCubic,
            home: home,
          ),
          child: AppScope(state: state, child: const _Root()),
        ),
      );
    });
  }
}

/// Both themes, so the annotate screen can always be dark: photos read best on dark.
class Themes extends InheritedWidget {
  final ThemeData light, dark;
  const Themes({super.key, required this.light, required this.dark, required super.child});

  static Themes of(BuildContext context) => context.dependOnInheritedWidgetOfExactType<Themes>()!;

  @override
  bool updateShouldNotify(Themes old) => old.light != light || old.dark != dark;
}

/// Gives every screen access to the one AppState. Widgets that call [of] rebuild
/// whenever the state notifies.
class AppScope extends InheritedNotifier<AppState> {
  const AppScope({super.key, required AppState state, required super.child}) : super(notifier: state);

  static AppState of(BuildContext context) => context.dependOnInheritedWidgetOfExactType<AppScope>()!.notifier!;

  /// For initState and callbacks, where no rebuild link is wanted.
  static AppState read(BuildContext context) => context.getInheritedWidgetOfExactType<AppScope>()!.notifier!;
}

class _Root extends StatelessWidget {
  const _Root();

  @override
  Widget build(BuildContext context) {
    final app = AppScope.of(context);
    final annotate = app.screen == Screen.annotate;
    final dark = annotate || Theme.of(context).brightness == Brightness.dark;
    final child = switch (app.screen) {
      Screen.login => const LoginScreen(),
      Screen.work => const WorkScreen(),
      Screen.images => const ImagesScreen(),
      Screen.annotate => Theme(data: Themes.of(context).dark, child: const AnnotateScreen()),
    };
    return AnnotatedRegion<SystemUiOverlayStyle>(
      value: (dark ? SystemUiOverlayStyle.light : SystemUiOverlayStyle.dark).copyWith(
        statusBarColor: Colors.transparent,
        systemNavigationBarColor: Colors.transparent,
        systemNavigationBarContrastEnforced: false,
      ),
      child: Stack(children: [
        // Material shared axis: the new screen comes from the side you are heading to.
        AnimatedSwitcher(
          duration: motion(context, Motion.spatialMs),
          reverseDuration: motion(context, 250),
          switchInCurve: Motion.spatial,
          switchOutCurve: Curves.easeIn,
          layoutBuilder: (cur, prev) => Stack(fit: StackFit.expand, children: [...prev, ?cur]),
          transitionBuilder: (c, a) => SharedAxis(animation: a, direction: app.navDirection, distance: 64, child: c),
          child: KeyedSubtree(key: ValueKey(app.screen), child: child),
        ),
        const ToastLayer(),
        if (app.needRelogin) const ReloginLayer(),
      ]),
    );
  }
}

/// Horizontal shared-axis transition. The incoming child moves on the spring, which
/// may overshoot slightly. Opacity is clamped, because it must stay within 0 to 1.
class SharedAxis extends StatelessWidget {
  final Animation<double> animation;
  final int direction;
  final double distance;
  final Widget child;
  const SharedAxis({super.key, required this.animation, required this.direction, required this.child, this.distance = 64});

  @override
  Widget build(BuildContext context) {
    return AnimatedBuilder(
      animation: animation,
      child: child,
      builder: (context, child) {
        final incoming = animation.status == AnimationStatus.forward || animation.status == AnimationStatus.completed;
        final t = animation.value;
        final c = t.clamp(0.0, 1.0);
        final dx = (incoming ? (1 - t) : -(1 - c)) * distance * direction;
        final opacity = incoming ? const Interval(0.2, 0.7).transform(c) : const Interval(0.5, 1).transform(c);
        return Opacity(opacity: opacity, child: Transform.translate(offset: Offset(dx, 0), child: child));
      },
    );
  }
}
