import 'dart:math' as math;

import 'package:material_ui/material_ui.dart';

import '../../data/api.dart';
import '../../main.dart';
import '../theme.dart';
import '../widgets/brand.dart';

class LoginScreen extends StatefulWidget {
  const LoginScreen({super.key});

  @override
  State<LoginScreen> createState() => _LoginScreenState();
}

class _LoginScreenState extends State<LoginScreen> with SingleTickerProviderStateMixin {
  late final TextEditingController _user, _pw, _server;
  bool _showPw = false, _advanced = false;

  // One sequence: the shape blooms and the mark focuses, then the text and form follow.
  late final AnimationController _intro = AnimationController(vsync: this, duration: const Duration(milliseconds: 1600));

  @override
  void initState() {
    super.initState();
    final app = AppScope.read(context);
    final cfg = app.cfg;
    // Adding another account: the last username belongs to an account already signed in.
    _user = TextEditingController(text: app.addingAccount ? '' : cfg.lastUsername);
    _pw = TextEditingController();
    _server = TextEditingController(text: cfg.serverUrl);
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (calm(context)) {
      _intro.value = 1;
    } else if (_intro.value == 0 && !_intro.isAnimating) {
      _intro.forward();
    }
  }

  @override
  void dispose() {
    _intro.dispose();
    _user.dispose();
    _pw.dispose();
    _server.dispose();
    super.dispose();
  }

  void _submit() {
    FocusScope.of(context).unfocus();
    AppScope.read(context).login(_server.text, _user.text, _pw.text);
  }

  Widget _reveal(double start, Widget child) {
    final a = CurvedAnimation(parent: _intro, curve: Interval(start, math.min(1, start + 0.4)));
    return AnimatedBuilder(
      animation: a,
      child: child,
      builder: (_, c) {
        final s = Motion.spatial.transform(a.value);
        return Opacity(
          opacity: a.value,
          child: Transform.translate(offset: Offset(0, 24 * (1 - s)), child: c),
        );
      },
    );
  }

  @override
  Widget build(BuildContext context) {
    final app = AppScope.of(context);
    final cs = Theme.of(context).colorScheme;
    final tt = Theme.of(context).textTheme;
    final normalized = normalizeBaseUrl(_server.text);
    final adding = app.addingAccount;
    return PopScope(
      // Back while adding an account goes back to the account in use.
      canPop: !adding,
      onPopInvokedWithResult: (didPop, _) {
        if (!didPop && adding) app.cancelAddAccount();
      },
      child: Scaffold(
      body: SafeArea(
        child: Center(
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 460),
            child: ListView(
              padding: EdgeInsets.fromLTRB(24, adding ? 8 : 48, 24, 24),
              children: [
                if (adding)
                  Align(
                    alignment: Alignment.centerLeft,
                    child: Padding(
                      padding: const EdgeInsets.only(bottom: 16),
                      child: IconButton(
                        tooltip: 'Cancel',
                        style: IconButton.styleFrom(backgroundColor: cs.surfaceContainerHigh),
                        icon: const Icon(Icons.close_rounded),
                        onPressed: app.cancelAddAccount,
                      ),
                    ),
                  ),
                Align(alignment: Alignment.centerLeft, child: _BloomHero(intro: _intro)),
                const SizedBox(height: 32),
                _reveal(
                  0.35,
                  Text(adding ? 'Add account' : 'Drishti', style: emphasized(tt.displayMedium!, weight: 650)),
                ),
                const SizedBox(height: 8),
                _reveal(
                  0.42,
                  Text(
                    adding
                        ? 'Sign in with another account. You stay signed in to ${app.session?.user.shortName ?? 'the current one'}, '
                            'and you can switch any time by swiping your picture up or down.'
                        : 'Sign in to annotate the images assigned to you. Work saves on this phone and syncs when you are online.',
                    style: tt.bodyLarge!.copyWith(color: cs.onSurfaceVariant),
                  ),
                ),
                const SizedBox(height: 36),
                _reveal(
                  0.5,
                  Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                    TextField(
                      controller: _user,
                      textInputAction: TextInputAction.next,
                      autocorrect: false,
                      enableSuggestions: false,
                      autofillHints: const [AutofillHints.username],
                      decoration: const InputDecoration(labelText: 'Username', prefixIcon: Icon(Icons.person_rounded)),
                    ),
                    const SizedBox(height: 12),
                    TextField(
                      controller: _pw,
                      obscureText: !_showPw,
                      textInputAction: TextInputAction.go,
                      autofillHints: const [AutofillHints.password],
                      onSubmitted: (_) => _submit(),
                      decoration: InputDecoration(
                        labelText: 'Password',
                        prefixIcon: const Icon(Icons.lock_rounded),
                        suffixIcon: IconButton(
                          tooltip: _showPw ? 'Hide password' : 'Show password',
                          icon: Icon(_showPw ? Icons.visibility_off_rounded : Icons.visibility_rounded),
                          onPressed: () => setState(() => _showPw = !_showPw),
                        ),
                      ),
                    ),
                    AnimatedSize(
                      duration: motion(context, Motion.spatialMs),
                      curve: Motion.spatial,
                      child: app.loginError == null
                          ? const SizedBox(width: double.infinity)
                          : Padding(padding: const EdgeInsets.only(top: 12), child: _ErrorCard(app.loginError!)),
                    ),
                    const SizedBox(height: 24),
                    FilledButton(
                      onPressed: app.loginBusy ? null : _submit,
                      child: AnimatedSwitcher(
                        duration: motion(context, Motion.fastMs),
                        child: app.loginBusy
                            ? ExpressiveLoader(key: const ValueKey('busy'), size: 32, color: cs.onSurfaceVariant)
                            : const Text('Sign in', key: ValueKey('idle')),
                      ),
                    ),
                    const SizedBox(height: 12),
                    Align(
                      alignment: Alignment.centerLeft,
                      child: TextButton.icon(
                        onPressed: () => setState(() => _advanced = !_advanced),
                        icon: AnimatedRotation(
                          turns: _advanced ? 0.5 : 0,
                          duration: motion(context, Motion.spatialMs),
                          curve: Motion.spatial,
                          child: const Icon(Icons.expand_more_rounded),
                        ),
                        label: const Text('Advanced'),
                      ),
                    ),
                    AnimatedSize(
                      duration: motion(context, Motion.spatialMs),
                      curve: Motion.spatial,
                      alignment: Alignment.topCenter,
                      child: !_advanced
                          ? const SizedBox(width: double.infinity)
                          : Card(
                              color: cs.surfaceContainer,
                              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(Corners.lPlus)),
                              child: Padding(
                                padding: const EdgeInsets.all(16),
                                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                                  Text('Server', style: tt.titleSmall),
                                  const SizedBox(height: 12),
                                  TextField(
                                    controller: _server,
                                    keyboardType: TextInputType.url,
                                    autocorrect: false,
                                    onChanged: (_) => setState(() {}),
                                    decoration: const InputDecoration(
                                      labelText: 'Server address',
                                      hintText: '10.0.0.5:8000',
                                      prefixIcon: Icon(Icons.dns_rounded),
                                    ),
                                  ),
                                  const SizedBox(height: 10),
                                  Text(
                                    normalized.isEmpty
                                        ? 'Ask your admin for the address of the Drishti server.'
                                        : 'The app will use $normalized',
                                    style: tt.bodySmall!.copyWith(color: cs.onSurfaceVariant),
                                  ),
                                ]),
                              ),
                            ),
                    ),
                  ]),
                ),
              ],
            ),
          ),
        ),
      ),
    ),
    );
  }
}

/// A circle that blooms into the Material "cookie" shape on a spring, with the Drishti
/// mark focusing inside it.
class _BloomHero extends StatelessWidget {
  final AnimationController intro;
  const _BloomHero({required this.intro});

  static final _morph = ShapeMorph(MaterialShapes.circle, MaterialShapes.cookie12Sided);

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    final bloom = CurvedAnimation(parent: intro, curve: const Interval(0, 0.6));
    final focus = CurvedAnimation(parent: intro, curve: const Interval(0.15, 0.65));
    final dot = CurvedAnimation(parent: intro, curve: const Interval(0.5, 0.85));
    return AnimatedBuilder(
      animation: intro,
      builder: (_, _) {
        final b = Motion.spatialSlow.transform(bloom.value);
        return SizedBox.square(
          dimension: 112,
          child: CustomPaint(
            painter: _BloomPainter(_morph, b, cs.primaryContainer),
            child: Center(
              child: CustomPaint(
                size: const Size.square(60),
                painter: MarkPainter(
                  focus: Motion.spatial.transform(focus.value),
                  dot: Motion.spatial.transform(dot.value),
                  color: cs.onPrimaryContainer,
                ),
              ),
            ),
          ),
        );
      },
    );
  }
}

class _BloomPainter extends CustomPainter {
  final ShapeMorph morph;
  final double t;
  final Color color;
  _BloomPainter(this.morph, this.t, this.color);

  @override
  void paint(Canvas canvas, Size size) {
    // Size grows from 60% on the spring, and the outline morphs from circle to cookie.
    final s = size.shortestSide * (0.6 + 0.4 * t);
    canvas.save();
    canvas.translate(size.width / 2, size.height / 2);
    canvas.rotate((1 - t) * -0.6);
    canvas.drawPath(morph.path(t, Rect.fromCenter(center: Offset.zero, width: s, height: s)), Paint()..color = color);
    canvas.restore();
  }

  @override
  bool shouldRepaint(_BloomPainter o) => o.t != t || o.color != color;
}

class _ErrorCard extends StatelessWidget {
  final String text;
  const _ErrorCard(this.text);

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    return Container(
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(color: cs.errorContainer, borderRadius: BorderRadius.circular(Corners.l)),
      child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Icon(Icons.error_rounded, color: cs.onErrorContainer, size: 20),
        const SizedBox(width: 12),
        Expanded(
          child: Text(text, style: Theme.of(context).textTheme.bodyMedium!.copyWith(color: cs.onErrorContainer)),
        ),
      ]),
    );
  }
}
