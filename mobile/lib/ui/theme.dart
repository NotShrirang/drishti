// Material 3 Expressive theme.
//
// - Colour: the phone's wallpaper colours on Android 12+ (Material You), else a
//   scheme made from the Drishti logo blue. A fixed colour can be picked in Settings.
//   Status colours are harmonised with it.
// - Type: Google Sans Flex. Big text uses its roundness axis, which is the
//   Expressive look.
// - Shape: pill buttons that square up when pressed, large rounded containers.
// - Motion: springs from the Material token set.
// - Surfaces: frosted glass on Android 17 (API 37) and later, solid elsewhere.

import 'dart:ui' as ui;

import 'package:dynamic_color/dynamic_color.dart';
import 'package:flutter/physics.dart';
import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';

const Color drishtiBlue = Color(0xFF1F5C99);

// ---------------------------------------------------------------------------
// Device: Android API level decides glass or solid surfaces.
// ---------------------------------------------------------------------------

abstract final class Device {
  static int sdk = 0;

  /// Android 17 is API level 37.
  static bool get glass => sdk >= 37;

  static Future<void> init() async {
    try {
      sdk = await const MethodChannel('drishti/device').invokeMethod<int>('sdkInt') ?? 0;
    } catch (_) {
      sdk = 0; // not Android, or the channel is missing: solid surfaces
    }
  }
}

// ---------------------------------------------------------------------------
// Colour
// ---------------------------------------------------------------------------

/// The fixed app colours a person can pick in Settings, by the key saved in the config.
/// "wallpaper" (not in this map) means the phone's Material You colours.
const themeAccents = <String, (String, Color)>{
  'blue': ('Drishti blue', drishtiBlue),
  'teal': ('Teal', Color(0xFF00897B)),
  'green': ('Green', Color(0xFF3B8A3E)),
  'amber': ('Amber', Color(0xFFE09B00)),
  'rose': ('Rose', Color(0xFFC2185B)),
  'purple': ('Purple', Color(0xFF6A4FB3)),
};

/// [accent]: "wallpaper" uses the phone's colours when it has them (Android 12+) and the
/// Drishti blue when not. Any other key is a fixed colour from [themeAccents].
ColorScheme schemeFor(Brightness b, ColorScheme? dynamic, {String accent = 'wallpaper'}) {
  final fixed = themeAccents[accent]?.$2;
  if (fixed == null && dynamic != null) return dynamic.harmonized();
  return ColorScheme.fromSeed(
    seedColor: fixed ?? drishtiBlue,
    brightness: b,
    dynamicSchemeVariant: DynamicSchemeVariant.tonalSpot,
  );
}

/// Status colours. Fixed hues, nudged towards the scheme so they sit well with any wallpaper.
extension StatusColors on ColorScheme {
  Color get inProgress => const Color(0xFFE8A317).harmonizeWith(primary);
  Color get verified => const Color(0xFF2E9E6B).harmonizeWith(primary);
  Color get selectionMark => const Color(0xFFFFC233).harmonizeWith(primary);

  Color status(String s) => switch (s) {
        'being_annotated' => inProgress,
        'annotated' => primary,
        'verified' => verified,
        'skipped' => tertiary,
        _ => outline,
      };
}

/// Fallback colours from the PyQt tool, for classes with no colour in the backend.
const _fallback = [
  Color(0xFFFF0000), Color(0xFF00FF00), Color(0xFF0000FF), Color(0xFFFFFF00), Color(0xFFFF00FF),
  Color(0xFF00FFFF), Color(0xFFFF8000), Color(0xFF8000FF), Color(0xFF00FF80), Color(0xFFFF0080),
];

Color parseColor(String hex, int classId) {
  final h = hex.trim().replaceFirst('#', '');
  if (h.length == 6) {
    final v = int.tryParse(h, radix: 16);
    if (v != null) return Color(0xFF000000 | v);
  }
  return _fallback[classId % 10];
}

/// Black or white, whichever reads better on [bg].
Color onColor(Color bg) => bg.computeLuminance() > 0.45 ? const Color(0xFF111418) : Colors.white;

// ---------------------------------------------------------------------------
// Type: Google Sans Flex on the Material 3 type scale.
// ---------------------------------------------------------------------------

const _family = 'GoogleSansFlex';

/// One Google Sans Flex style. [rond] is the roundness axis: 0 is plain, 100 is fully rounded.
TextStyle gsf(double size, double height, {double weight = 400, double rond = 0, double tracking = 0, Color? color}) =>
    TextStyle(
      fontFamily: _family,
      fontSize: size,
      height: height / size,
      letterSpacing: tracking,
      color: color,
      fontWeight: FontWeight.values[((weight / 100).round() - 1).clamp(0, 8)],
      fontVariations: [FontVariation('wght', weight), FontVariation('ROND', rond), FontVariation('opsz', size.clamp(6, 144))],
    );

TextTheme _textTheme(ColorScheme cs) => TextTheme(
      displayLarge: gsf(57, 64, weight: 475, rond: 100, tracking: -0.25),
      displayMedium: gsf(45, 52, weight: 475, rond: 100),
      displaySmall: gsf(36, 44, weight: 500, rond: 100),
      headlineLarge: gsf(32, 40, weight: 500, rond: 100),
      headlineMedium: gsf(28, 36, weight: 500, rond: 100),
      headlineSmall: gsf(24, 32, weight: 500, rond: 80),
      titleLarge: gsf(22, 28, weight: 500, rond: 60),
      titleMedium: gsf(16, 24, weight: 550, rond: 30, tracking: 0.15),
      titleSmall: gsf(14, 20, weight: 550, rond: 30, tracking: 0.1),
      bodyLarge: gsf(16, 24, tracking: 0.25),
      bodyMedium: gsf(14, 20, tracking: 0.2),
      bodySmall: gsf(12, 16, tracking: 0.3),
      labelLarge: gsf(14, 20, weight: 600, rond: 30, tracking: 0.1),
      labelMedium: gsf(12, 16, weight: 600, rond: 30, tracking: 0.4),
      labelSmall: gsf(11, 16, weight: 600, rond: 30, tracking: 0.4),
    ).apply(bodyColor: cs.onSurface, displayColor: cs.onSurface);

/// The Expressive "emphasized" version of a style: heavier and fully rounded.
TextStyle emphasized(TextStyle s, {double weight = 700}) => s.copyWith(
      fontWeight: FontWeight.values[((weight / 100).round() - 1).clamp(0, 8)],
      fontVariations: [
        FontVariation('wght', weight),
        const FontVariation('ROND', 100),
        FontVariation('opsz', (s.fontSize ?? 14).clamp(6, 144)),
      ],
    );

TextStyle tabular(TextStyle s) => s.copyWith(fontFeatures: const [FontFeature.tabularFigures()]);

// ---------------------------------------------------------------------------
// Shape: the Expressive corner scale.
// ---------------------------------------------------------------------------

abstract final class Corners {
  static const xs = 4.0, s = 8.0, m = 12.0, l = 16.0, lPlus = 20.0, xl = 28.0, xlPlus = 32.0, xxl = 48.0;
}

/// Pill at rest, rounded square while pressed. This is the Expressive button shape morph.
WidgetStateProperty<OutlinedBorder> morphingShape({double pressed = Corners.m}) =>
    WidgetStateProperty.resolveWith((states) => states.contains(WidgetState.pressed)
        ? RoundedRectangleBorder(borderRadius: BorderRadius.circular(pressed))
        : const StadiumBorder());

/// Morph between two Material shapes. Uses [MaterialShapeBorder], whose lerp is a
/// true shape morph (and is cached by Flutter).
class ShapeMorph {
  final MaterialShapeBorder from, to;
  ShapeMorph(RoundedPolygon a, RoundedPolygon b)
      : from = MaterialShapeBorder(shape: a),
        to = MaterialShapeBorder(shape: b);

  /// Outline at [t] (0 = first shape, 1 = second), fitted into [rect].
  Path path(double t, Rect rect) => ShapeBorder.lerp(from, to, t.clamp(0.0, 1.0))!.getOuterPath(rect);
}

/// Outline of one Material shape fitted into [rect].
Path shapePath(RoundedPolygon shape, Rect rect) => MaterialShapeBorder(shape: shape).getOuterPath(rect);

// ---------------------------------------------------------------------------
// Motion
// ---------------------------------------------------------------------------

/// A Material spring as a [Curve], so implicit animations can use the spring tokens.
/// Expressive springs overshoot a little and settle. That bounce is intended.
class SpringCurve extends Curve {
  final SpringDescription spring;

  /// Seconds the spring needs to settle. The animation duration should match.
  final double settle;
  const SpringCurve(this.spring, this.settle);

  @override
  double transformInternal(double t) => SpringSimulation(spring, 0, 1, 0).x(t * settle);
}

/// Fully visible after the first [end] of the animation. Safe on top of a spring that
/// overshoots past 1: a plain [Interval] fails its range check there in debug builds.
class EarlyFade extends Curve {
  final double end;
  const EarlyFade(this.end);

  @override
  double transform(double t) => (t / end).clamp(0.0, 1.0);
}

abstract final class Motion {
  static const spatial = SpringCurve(Springs.expressiveDefaultSpatial, 0.5);
  static const spatialFast = SpringCurve(Springs.expressiveFastSpatial, 0.35);
  static const spatialSlow = SpringCurve(Springs.expressiveSlowSpatial, 0.65);
  static const effects = SpringCurve(Springs.expressiveDefaultEffects, 0.3);
  static const spatialMs = 500, fastMs = 350, slowMs = 650, effectsMs = 300;
}

/// True when the phone asks for reduced motion ("Remove animations" in Android settings).
bool calm(BuildContext context) => MediaQuery.maybeDisableAnimationsOf(context) ?? false;

Duration motion(BuildContext context, int ms) => calm(context) ? Duration.zero : Duration(milliseconds: ms);

// ---------------------------------------------------------------------------
// Theme
// ---------------------------------------------------------------------------

ThemeData buildTheme(ColorScheme cs) {
  final text = _textTheme(cs);
  final glass = Device.glass;
  return ThemeData(
    useMaterial3: true,
    colorScheme: cs,
    fontFamily: _family,
    textTheme: text,
    scaffoldBackgroundColor: cs.surface,
    splashFactory: InkSparkle.splashFactory,
    visualDensity: VisualDensity.standard,
    iconButtonTheme: const IconButtonThemeData(variant: StyleVariant.material3Expressive),
    elevatedButtonTheme: const ElevatedButtonThemeData(variant: StyleVariant.material3Expressive),
    filledButtonTheme: FilledButtonThemeData(
      style: ButtonStyle(
        shape: morphingShape(),
        minimumSize: const WidgetStatePropertyAll(Size(64, 56)),
        padding: const WidgetStatePropertyAll(EdgeInsets.symmetric(horizontal: 24)),
        textStyle: WidgetStatePropertyAll(text.titleMedium),
        animationDuration: const Duration(milliseconds: 220),
      ),
    ),
    outlinedButtonTheme: OutlinedButtonThemeData(
      style: ButtonStyle(
        shape: morphingShape(),
        minimumSize: const WidgetStatePropertyAll(Size(64, 48)),
        textStyle: WidgetStatePropertyAll(text.labelLarge),
        animationDuration: const Duration(milliseconds: 220),
      ),
    ),
    textButtonTheme: TextButtonThemeData(
      style: ButtonStyle(
        shape: morphingShape(pressed: Corners.s),
        textStyle: WidgetStatePropertyAll(text.labelLarge),
        animationDuration: const Duration(milliseconds: 220),
      ),
    ),
    floatingActionButtonTheme: FloatingActionButtonThemeData(
      backgroundColor: cs.primaryContainer,
      foregroundColor: cs.onPrimaryContainer,
      elevation: 3,
      focusElevation: 3,
      hoverElevation: 4,
      highlightElevation: 3,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(Corners.l)),
      largeSizeConstraints: const BoxConstraints.tightFor(width: 80, height: 80),
      extendedTextStyle: text.titleMedium,
      extendedSizeConstraints: const BoxConstraints(minHeight: 56),
    ),
    cardTheme: CardThemeData(
      elevation: 0,
      color: cs.surfaceContainerLow,
      margin: EdgeInsets.zero,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(Corners.xl)),
      clipBehavior: Clip.antiAlias,
    ),
    chipTheme: ChipThemeData(
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(Corners.s)),
      labelStyle: text.labelLarge,
      showCheckmark: true,
    ),
    inputDecorationTheme: InputDecorationTheme(
      filled: true,
      fillColor: cs.surfaceContainerHighest.withValues(alpha: 0.5),
      contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 18),
      border: OutlineInputBorder(
        borderRadius: BorderRadius.circular(Corners.l),
        borderSide: BorderSide.none,
      ),
      enabledBorder: OutlineInputBorder(
        borderRadius: BorderRadius.circular(Corners.l),
        borderSide: BorderSide.none,
      ),
      focusedBorder: OutlineInputBorder(
        borderRadius: BorderRadius.circular(Corners.l),
        borderSide: BorderSide(color: cs.primary, width: 2),
      ),
      errorBorder: OutlineInputBorder(
        borderRadius: BorderRadius.circular(Corners.l),
        borderSide: BorderSide(color: cs.error, width: 1.5),
      ),
    ),
    switchTheme: SwitchThemeData(
      thumbIcon: WidgetStateProperty.resolveWith((s) => s.contains(WidgetState.selected)
          ? const Icon(Icons.check_rounded)
          : const Icon(Icons.close_rounded)),
    ),
    bottomSheetTheme: BottomSheetThemeData(
      // With glass, sheets draw their own frosted background (see GlassSheet).
      backgroundColor: glass ? Colors.transparent : cs.surfaceContainerLow,
      surfaceTintColor: Colors.transparent,
      showDragHandle: !glass,
      elevation: glass ? 0 : 1,
      shape: const RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(Corners.xl))),
      clipBehavior: Clip.antiAlias,
    ),
    dialogTheme: DialogThemeData(
      backgroundColor: cs.surfaceContainerHigh,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(Corners.xl)),
    ),
    snackBarTheme: SnackBarThemeData(
      behavior: SnackBarBehavior.floating,
      backgroundColor: cs.inverseSurface,
      contentTextStyle: text.bodyMedium?.copyWith(color: cs.onInverseSurface),
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(Corners.l)),
    ),
    popupMenuTheme: PopupMenuThemeData(
      color: glass ? cs.surfaceContainer.withValues(alpha: 0.82) : cs.surfaceContainer,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(Corners.l)),
      textStyle: text.bodyLarge,
    ),
    appBarTheme: AppBarTheme(
      backgroundColor: glass ? Colors.transparent : cs.surface,
      surfaceTintColor: Colors.transparent,
      scrolledUnderElevation: glass ? 0 : 3,
      titleTextStyle: text.titleLarge,
    ),
    dividerTheme: DividerThemeData(color: cs.outlineVariant, thickness: 1, space: 1),
    progressIndicatorTheme: ProgressIndicatorThemeData(
      linearTrackColor: cs.secondaryContainer,
      circularTrackColor: cs.secondaryContainer,
      linearMinHeight: 6,
      borderRadius: BorderRadius.circular(3),
    ),
    pageTransitionsTheme: const PageTransitionsTheme(builders: {
      TargetPlatform.android: PredictiveBackPageTransitionsBuilder(),
    }),
  );
}

/// Lists read best at phone width. On wide screens (landscape, tablets) the content is
/// centred at this width instead of stretching edge to edge.
const double readingWidth = 720;

/// Side padding that centres [readingWidth] content on the current screen.
double gutter(BuildContext context) => ((MediaQuery.sizeOf(context).width - readingWidth) / 2).clamp(0.0, double.infinity);

/// Wraps slivers so they sit in the centred reading column.
Widget readingColumn(BuildContext context, List<Widget> slivers) => SliverPadding(
      padding: EdgeInsets.symmetric(horizontal: gutter(context)),
      sliver: SliverMainAxisGroup(slivers: slivers),
    );

// ---------------------------------------------------------------------------
// Glass: frosted surface on Android 17, solid Material surface elsewhere.
// ---------------------------------------------------------------------------

class Glass extends StatelessWidget {
  final Widget child;
  final Color color;
  final BorderRadius radius;
  final double blur;

  /// How see-through the glass tint is (only used with glass on).
  final double tint;
  final EdgeInsetsGeometry? padding;
  final List<BoxShadow>? shadow;

  const Glass({
    super.key,
    required this.child,
    required this.color,
    this.radius = BorderRadius.zero,
    this.blur = 28,
    this.tint = 0.62,
    this.padding,
    this.shadow,
  });

  @override
  Widget build(BuildContext context) {
    final inner = padding == null ? child : Padding(padding: padding!, child: child);
    if (!Device.glass) {
      return DecoratedBox(
        decoration: BoxDecoration(color: color, borderRadius: radius, boxShadow: shadow),
        child: ClipRRect(borderRadius: radius, child: inner),
      );
    }
    final light = Theme.of(context).brightness == Brightness.light;
    return DecoratedBox(
      decoration: BoxDecoration(borderRadius: radius, boxShadow: shadow),
      child: ClipRRect(
        borderRadius: radius,
        child: BackdropFilter(
          filter: ui.ImageFilter.blur(sigmaX: blur, sigmaY: blur, tileMode: TileMode.clamp),
          child: DecoratedBox(
            decoration: BoxDecoration(
              borderRadius: radius,
              // A faint light edge on top sells the glass. Tinted with the surface colour.
              gradient: LinearGradient(
                begin: Alignment.topCenter,
                end: Alignment.bottomCenter,
                colors: [
                  Color.lerp(color, Colors.white, light ? 0.35 : 0.08)!.withValues(alpha: tint + 0.08),
                  color.withValues(alpha: tint),
                ],
              ),
              border: Border.all(color: Colors.white.withValues(alpha: light ? 0.55 : 0.10), width: 1),
            ),
            child: inner,
          ),
        ),
      ),
    );
  }
}

/// Bottom sheet body. With glass on it brings its own frosted background and drag handle.
class GlassSheet extends StatelessWidget {
  final Widget child;
  const GlassSheet({super.key, required this.child});

  @override
  Widget build(BuildContext context) {
    if (!Device.glass) return child;
    final cs = Theme.of(context).colorScheme;
    return Glass(
      color: cs.surfaceContainerLow,
      radius: const BorderRadius.vertical(top: Radius.circular(Corners.xl)),
      tint: 0.72,
      child: Column(mainAxisSize: MainAxisSize.min, children: [
        Padding(
          padding: const EdgeInsets.only(top: 16, bottom: 22),
          child: Container(
            width: 32,
            height: 4,
            decoration: BoxDecoration(color: cs.onSurfaceVariant.withValues(alpha: 0.4), borderRadius: BorderRadius.circular(2)),
          ),
        ),
        Flexible(child: child),
      ]),
    );
  }
}
