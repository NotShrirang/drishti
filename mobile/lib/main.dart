import 'package:dynamic_color/dynamic_color.dart';
import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';

import 'app_state.dart';
import 'data/store.dart';
import 'nav.dart';
import 'notify.dart';
import 'ui/screens/login_screen.dart';
import 'ui/screens/notifications_screen.dart';
import 'ui/screens/shell.dart';
import 'ui/theme.dart';
import 'ui/widgets/overlays.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  await Future.wait([initStorage(), Device.init(), PhoneNotes.init()]);
  SystemChrome.setEnabledSystemUIMode(SystemUiMode.edgeToEdge);
  final state = AppState();
  PhoneNotes.onTap = (p) => openPhoneNote(state, p);
  runApp(DrishtiApp(state: state));
  // The app was started by a tap on one of its notifications: open it once home shows.
  final start = PhoneNotes.launchPayload;
  if (start != null && state.signedIn) {
    WidgetsBinding.instance.addPostFrameCallback((_) {
      Future<void>.delayed(const Duration(milliseconds: 800), () => openPhoneNote(state, start));
    });
  }
}

class DrishtiApp extends StatelessWidget {
  final AppState state;
  const DrishtiApp({super.key, required this.state});

  @override
  Widget build(BuildContext context) {
    // Material You: use the wallpaper colours when the phone offers them (Android 12+),
    // unless a fixed colour was picked in Settings.
    return DynamicColorBuilder(builder: (lightDynamic, darkDynamic) {
      // AppScope sits above the app, so every screen on the navigator can reach the state.
      return AppScope(
        state: state,
        child: ValueListenableBuilder<String>(
          valueListenable: state.accent,
          builder: (_, accent, _) {
            final light = buildTheme(schemeFor(Brightness.light, lightDynamic, accent: accent));
            final dark = buildTheme(schemeFor(Brightness.dark, darkDynamic, accent: accent));
            return Themes(
              light: light,
              dark: dark,
              hasWallpaper: lightDynamic != null,
              child: ValueListenableBuilder<String>(
                valueListenable: state.theme,
                builder: (_, mode, _) => MaterialApp(
                  title: 'Drishti',
                  debugShowCheckedModeBanner: false,
                  navigatorKey: navKey,
                  scaffoldMessengerKey: messengerKey,
                  theme: light,
                  darkTheme: dark,
                  themeMode: switch (mode) {
                    'light' => ThemeMode.light,
                    'dark' => ThemeMode.dark,
                    _ => ThemeMode.system,
                  },
                  themeAnimationDuration: const Duration(milliseconds: Motion.slowMs),
                  themeAnimationCurve: Curves.easeInOutCubic,
                  // App-wide layers on top of every screen: the "sign in again" prompt.
                  builder: (context, child) => _Overlays(child: child!),
                  home: const _Root(),
                ),
              ),
            );
          },
        ),
      );
    });
  }
}

/// Both themes, so the annotate screen can always be dark: photos read best on dark.
class Themes extends InheritedWidget {
  final ThemeData light, dark;

  /// The phone offers wallpaper colours (Material You, Android 12+).
  final bool hasWallpaper;
  const Themes({super.key, required this.light, required this.dark, this.hasWallpaper = false, required super.child});

  static Themes of(BuildContext context) => context.dependOnInheritedWidgetOfExactType<Themes>()!;

  @override
  bool updateShouldNotify(Themes old) => old.light != light || old.dark != dark || old.hasWallpaper != hasWallpaper;
}

/// Gives every screen access to the one AppState. Widgets that call [of] rebuild
/// whenever the state notifies.
class AppScope extends InheritedNotifier<AppState> {
  const AppScope({super.key, required AppState state, required super.child}) : super(notifier: state);

  static AppState of(BuildContext context) => context.dependOnInheritedWidgetOfExactType<AppScope>()!.notifier!;

  /// For initState and callbacks, where no rebuild link is wanted.
  static AppState read(BuildContext context) => context.getInheritedWidgetOfExactType<AppScope>()!.notifier!;
}

class _Overlays extends StatelessWidget {
  final Widget child;
  const _Overlays({required this.child});

  @override
  Widget build(BuildContext context) {
    final app = AppScope.of(context);
    return AnnotatedRegion<SystemUiOverlayStyle>(
      value: (Theme.of(context).brightness == Brightness.dark ? SystemUiOverlayStyle.light : SystemUiOverlayStyle.dark)
          .copyWith(
        statusBarColor: Colors.transparent,
        systemNavigationBarColor: Colors.transparent,
        systemNavigationBarContrastEnforced: false,
      ),
      child: Stack(children: [
        child,
        if (app.downtime != null) DowntimeNote(key: ValueKey(app.downtime!.id), downtime: app.downtime!),
        if (app.needRelogin) const ReloginLayer(),
      ]),
    );
  }
}

/// First route: login when signed out or adding an account, home when signed in.
/// Crossfades between them.
class _Root extends StatelessWidget {
  const _Root();

  @override
  Widget build(BuildContext context) {
    final app = AppScope.of(context);
    return AnimatedSwitcher(
      duration: motion(context, Motion.spatialMs),
      switchInCurve: Motion.spatial,
      switchOutCurve: Curves.easeIn,
      layoutBuilder: (cur, prev) => Stack(fit: StackFit.expand, children: [...prev, ?cur]),
      transitionBuilder: (c, a) => SharedAxis(animation: a, direction: 1, distance: 64, child: c),
      child: app.signedIn && !app.addingAccount ? Shell(key: shellKey) : const LoginScreen(key: ValueKey('login')),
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
