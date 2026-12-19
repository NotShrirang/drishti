// AI Verification: the AI admin page for admins. Port of the web page AIAdmin.jsx.
//
// At the top: what the AI admin does right now, and the switch of the judge model.
// Then one card with the image it checks now: when its result comes in, the boxes turn
// green, red or yellow one by one, and the card slides into the results list below.
// The list grows while the AI works. A tap opens the image on the annotate screen, with
// the AI panel there. Settings (modes and rules), Check again, Undo AI changes and
// Apply all verified sit behind the buttons in the top bar.

import 'dart:async';

import 'package:material_ui/material_ui.dart';

import '../../data/api.dart';
import '../../main.dart';
import '../theme.dart';
import '../widgets/page.dart';
import 'ai_sheet.dart';
import 'ai_verification_parts.dart';
import 'notifications_screen.dart';

class AIVerificationScreen extends StatefulWidget {
  const AIVerificationScreen({super.key});

  @override
  State<AIVerificationScreen> createState() => _AIVerificationScreenState();
}

/// Where the card is in its cycle.
///   checking: the AI is on this image, boxes grey.
///   reveal:   the result came in, colours come in box by box.
///   hold:     all colours shown, a short pause to read them.
///   slide:    the card moves down into the list.
///   idle:     the latest checked image, nothing moves.
enum _Phase { idle, checking, reveal, hold, slide }

/// The image on the card.
class _Shot {
  final int image, batch;
  final int? decision;
  final String filename;
  final String? url;
  final double width, height;
  final List<AIBox> boxes;

  /// The decision with its details. Null while the AI still checks the image.
  final J? detail;
  const _Shot({
    required this.image,
    required this.batch,
    required this.decision,
    required this.filename,
    required this.url,
    required this.width,
    required this.height,
    required this.boxes,
    required this.detail,
  });

  /// From an "open" step of the live feed: the AI starts on this image.
  factory _Shot.open(J e) {
    final d = e.o('data');
    return _Shot(
      image: e.i('image'),
      batch: e.i('batch'),
      decision: null,
      filename: d.s('filename'),
      url: d.ns('image_url'),
      width: d.d('width'),
      height: d.d('height'),
      // No result yet: every box is grey.
      boxes: d.l('boxes').map((b) => AIBox(AIBox.of(b).corners, '')).toList(),
      detail: null,
    );
  }

  factory _Shot.of(J d, {String? url}) => _Shot(
        image: d.i('image'),
        batch: d.i('batch'),
        decision: d.i('id'),
        filename: d.s('filename'),
        url: url ?? d.ns('image_url'),
        width: d.d('width'),
        height: d.d('height'),
        boxes: d.l('box_states').map(AIBox.of).toList(),
        detail: d,
      );
}

/// Verdict filters, like the web. The value goes to ?verdict= as it is.
const _verdicts = [
  ('', 'All'),
  ('verified', 'Verified'),
  ('flagged', 'Flagged'),
  ('unsure,needs_human', 'Recheck'),
  ('similar', 'Similar'),
];

class _AIVerificationScreenState extends State<AIVerificationScreen> with TickerProviderStateMixin {
  // Status of the judge, the worker and the projects.
  J? _status;
  Object? _statusError;
  bool _cached = false;
  bool _switching = false;

  // The results list.
  List<J> _rows = const [];
  J _counts = J.of(null);
  int _page = 1;
  bool _hasMore = false, _rowsLoaded = false, _loadingOlder = false;
  Object? _rowsError;

  /// Goes up when a filter changes, so an answer for the old filter is dropped.
  int _gen = 0;
  String _verdict = '', _mode = '';
  int? _batch;

  /// Rows that just slid in from the card. They grow into the list once.
  final Set<int> _fresh = {};

  /// Box counts (correct, wrong, not sure) of results the card showed.
  final Map<int, (int, int, int)> _tally = {};

  // The live feed.
  int _after = 0;
  bool _livePolling = false, _starting = false;

  /// Images the AI opened and has no result for yet, oldest first.
  final Map<int, J> _opened = {};

  /// Results waiting for their turn on the card.
  final List<int> _queue = [];
  _Shot? _shot;
  _Phase _phase = _Phase.idle;

  /// Goes up when the card shows something new, so the old card fades out and the new
  /// one fades in. It stays the same from "checking" to "reveal" of one image.
  int _round = 0;
  ModalRoute<Object?>? _route;

  /// 0 to 1 over the boxes of the card: how far the colours have come in.
  late final AnimationController _reveal = AnimationController(vsync: this);
  late final AnimationController _slide =
      AnimationController(vsync: this, duration: const Duration(milliseconds: Motion.spatialMs));

  Timer? _timer;
  int _tick = 0;
  bool _awake = true;
  late final AppLifecycleListener _life;

  @override
  void initState() {
    super.initState();
    _life = AppLifecycleListener(onStateChange: (s) => _awake = s == AppLifecycleState.resumed);
    _loadStatus(first: true);
    _loadRows(first: true);
    _timer = Timer.periodic(const Duration(seconds: 2), (_) => _onTick());
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    _route = ModalRoute.of(context);
  }

  @override
  void dispose() {
    _timer?.cancel();
    _life.dispose();
    _reveal.dispose();
    _slide.dispose();
    super.dispose();
  }

  bool get _judgeOn => _status?.o('judge').b('wanted') ?? false;

  /// Poll the list while the AI can be working.
  bool get _busy => _judgeOn || (_status?.i('queue') ?? 0) > 0;

  /// Only poll while this page is on screen and the app is in front.
  void _onTick() {
    if (!mounted || !_awake) return;
    if (!(_route?.isCurrent ?? true)) return;
    if (!AppScope.read(context).isAdmin) return;
    _tick++;
    if (_judgeOn) _pollLive();
    if (_tick.isEven) {
      _loadStatus();
      if (_busy) _loadRows();
    }
  }

  // ---------------------------------------------------------------- loading

  Future<void> _loadStatus({bool first = false}) async {
    final app = AppScope.read(context);
    try {
      final (d, c) = first ? await app.fetch('/ai-admin/status/') : (await app.req((a) => a.get('/ai-admin/status/')), false);
      if (!mounted) return;
      setState(() {
        _status = J.of(d);
        _cached = c;
        _statusError = null;
      });
    } catch (e) {
      if (mounted && _status == null) setState(() => _statusError = e);
    }
  }

  Map<String, Object?> _query(int page) => {'verdict': _verdict, 'mode': _mode, 'batch': _batch, 'page': page};

  /// Results held back for the card. They join the list when the card slides in.
  Set<int> get _held => {
        ..._queue,
        if (_shot?.decision != null && (_phase == _Phase.reveal || _phase == _Phase.hold || _phase == _Phase.slide)) _shot!.decision!,
      };

  /// Load the newest page and put new results on top. Older pages already loaded stay.
  Future<void> _loadRows({bool first = false}) async {
    final app = AppScope.read(context);
    final gen = _gen;
    try {
      final q = _query(1);
      final (d0, _) = first ? await app.fetch('/ai-admin/decisions/', q) : (await app.req((a) => a.get('/ai-admin/decisions/', q)), false);
      if (!mounted || gen != _gen) return;
      final d = J.of(d0);
      final results = d.l('results');
      final ids = results.map((r) => r.i('id')).toSet();
      final oldest = results.isEmpty ? 1 << 50 : results.last.i('id');
      final held = _held;
      setState(() {
        _rows = [
          ...results.where((r) => !held.contains(r.i('id'))),
          ..._rows.where((r) => !ids.contains(r.i('id')) && r.i('id') < oldest),
        ];
        _counts = d.o('counts');
        if (_page == 1) _hasMore = d.b('has_more');
        _rowsLoaded = true;
        _rowsError = null;
      });
      if (_shot == null && _rows.isNotEmpty && _queue.isEmpty && _opened.isEmpty) _showStill(_rows.first.i('id'));
    } catch (e) {
      if (mounted && gen == _gen && !_rowsLoaded) setState(() => _rowsError = e);
    }
  }

  Future<void> _loadOlder() async {
    final app = AppScope.read(context);
    final gen = _gen;
    setState(() => _loadingOlder = true);
    try {
      final d = J.of(await app.req((a) => a.get('/ai-admin/decisions/', _query(_page + 1))));
      if (!mounted || gen != _gen) return;
      final have = _rows.map((r) => r.i('id')).toSet();
      setState(() {
        _rows = [..._rows, ...d.l('results').where((r) => !have.contains(r.i('id')))];
        _page++;
        _hasMore = d.b('has_more');
      });
    } catch (e) {
      app.showToast(errText(e), error: true);
    } finally {
      if (mounted) setState(() => _loadingOlder = false);
    }
  }

  void _setFilter(void Function() change) {
    setState(() {
      change();
      _gen++;
      _rows = const [];
      _page = 1;
      _hasMore = false;
      _rowsLoaded = false;
      _rowsError = null;
    });
    _loadRows();
  }

  Future<void> _refresh() => Future.wait([_loadStatus(), _loadRows()]);

  Future<void> _toggleJudge(bool on) async {
    final app = AppScope.read(context);
    setState(() => _switching = true);
    try {
      final d = await app.req((a) => a.post('/ai-admin/judge/', {'on': on}));
      if (mounted) setState(() => _status = J.of(d));
    } catch (e) {
      app.showToast(errText(e), error: true);
    } finally {
      if (mounted) setState(() => _switching = false);
    }
  }

  // ---------------------------------------------------------------- the live card

  /// Read the steps of the AI since the last poll. "open" puts an image on the card,
  /// "verdict" queues its result for the colour reveal.
  Future<void> _pollLive() async {
    if (_livePolling) return;
    _livePolling = true;
    final app = AppScope.read(context);
    try {
      final d = J.of(await app.req((a) => a.get('/ai-admin/live/', {'after': _after > 0 ? _after : null})));
      if (!mounted) return;
      final seeding = _after == 0;
      final now = DateTime.tryParse(d.s('server_time'));
      int? latest;
      for (final e in d.l('events')) {
        final image = e.i('image');
        switch (e.s('kind')) {
          case 'open':
            final at = DateTime.tryParse(e.s('at'));
            // On the first poll, an old step without a result is a stopped check. Skip it.
            if (seeding && now != null && at != null && now.difference(at).inMinutes >= 3) break;
            _opened.remove(image);
            _opened[image] = e;
          case 'verdict':
            _opened.remove(image);
            final decision = e.o('data').ni('decision');
            if (decision == null) break; // not checked, or the image changed meanwhile
            if (seeding) {
              latest = decision;
            } else {
              _queue.add(decision);
            }
        }
      }
      while (_opened.length > 30) {
        _opened.remove(_opened.keys.first);
      }
      // Keep the card close to what happens now. Dropped results show up in the list.
      while (_queue.length > 3) {
        _queue.removeAt(0);
      }
      if (d.i('last') > _after) _after = d.i('last');
      if (seeding && _opened.isEmpty && latest != null && _shot == null) _showStill(latest);
      _pump();
    } catch (_) {
      // The next poll tries again. The status line shows when the server is gone.
    } finally {
      _livePolling = false;
    }
  }

  /// Put the next thing on the card when it is free.
  void _pump() {
    if (!mounted || _starting) return;
    if (_phase == _Phase.reveal || _phase == _Phase.hold || _phase == _Phase.slide) return;
    if (_queue.isNotEmpty) {
      _play(_queue.removeAt(0));
      return;
    }
    // Stay on the image being checked. Several images can be checked at once.
    if (_phase == _Phase.checking && _opened.containsKey(_shot?.image)) return;
    if (_opened.isEmpty) {
      // The checked image ended without a result to show (not checked, or the image
      // changed). Clear the card; the latest result comes back with the next list poll.
      if (_phase == _Phase.checking) {
        setState(() {
          _shot = null;
          _phase = _Phase.idle;
        });
      }
      return;
    }
    final e = _opened.values.last;
    setState(() {
      _shot = _Shot.open(e);
      _phase = _Phase.checking;
      _round++;
      _reveal.value = 0;
    });
  }

  /// Show a result with no movement: the latest checked image.
  Future<void> _showStill(int decision) async {
    if (_starting) return;
    _starting = true;
    try {
      final d = J.of(await AppScope.read(context).req((a) => a.get('/ai-admin/decisions/$decision/')));
      if (!mounted || _phase != _Phase.idle || _shot?.decision == decision) return;
      _tally[decision] = _count(d);
      setState(() {
        _shot = _Shot.of(d);
        _round++;
        _reveal.value = 1;
      });
    } catch (_) {
      // Gone, for example after Check again. The card stays empty.
    } finally {
      _starting = false;
    }
  }

  (int, int, int) _count(J d) {
    var good = 0, wrong = 0, unsure = 0;
    for (final b in d.l('box_states')) {
      switch (b.b('ignored') ? 'good' : b.s('state')) {
        case 'good':
          good++;
        case 'wrong':
          wrong++;
        case 'unsure':
          unsure++;
      }
    }
    return (good, wrong, unsure);
  }

  /// The main moment: colours come in box by box, a short pause, then the card slides
  /// into the list and the result row grows in on top.
  Future<void> _play(int decision) async {
    _starting = true;
    final app = AppScope.read(context);
    try {
      final d = J.of(await app.req((a) => a.get('/ai-admin/decisions/$decision/')));
      if (!mounted) return;
      final still = calm(context);
      _tally[decision] = _count(d);
      // Same image as the checking card: keep its link, so the picture does not load again.
      final url = _shot?.image == d.i('image') ? _shot!.url : null;
      final shot = _Shot.of(d, url: url);
      final n = shot.boxes.length;
      setState(() {
        if (_shot?.image != shot.image || _phase != _Phase.checking) _round++;
        _shot = shot;
        _phase = _Phase.reveal;
        _slide.value = 0;
        _reveal.value = still || n == 0 ? 1 : 0;
      });
      if (!still && n > 0) {
        // About a quarter second per box, at most 3 seconds for the whole image.
        final per = (3000 / n).clamp(80, 260).round();
        _reveal.duration = Duration(milliseconds: per * n);
        await _reveal.forward(from: 0);
      }
      if (!mounted) return;
      setState(() => _phase = _Phase.hold);
      await Future<void>.delayed(const Duration(milliseconds: 1200));
      if (!mounted) return;
      setState(() => _phase = _Phase.slide);
      if (!calm(context)) await _slide.forward(from: 0);
      if (!mounted) return;
      _land(d);
    } catch (_) {
      if (mounted) setState(() => _phase = _Phase.idle);
    } finally {
      _starting = false;
      if (mounted) {
        if (_phase == _Phase.slide) {
          // The card left. Until something new comes, the result it just placed fades
          // back in, still. The old card keeps its slide state while it fades out.
          setState(() {
            _phase = _Phase.idle;
            _round++;
          });
        }
        _pump();
      }
    }
  }

  bool _fits(J d) {
    if (_mode.isNotEmpty && d.s('mode') != _mode) return false;
    if (_batch != null && d.i('batch') != _batch) return false;
    if (_verdict == 'similar') return d.s('source') == 'similarity';
    return _verdict.isEmpty || _verdict.split(',').contains(d.s('verdict'));
  }

  /// Put the result from the card into the list, in id order.
  void _land(J d) {
    final id = d.i('id');
    if (!_fits(d) || _rows.any((r) => r.i('id') == id)) return;
    final at = _rows.indexWhere((r) => r.i('id') < id);
    setState(() {
      _rows = [..._rows]..insert(at < 0 ? _rows.length : at, d);
      _fresh.add(id);
    });
    Future<void>.delayed(const Duration(seconds: 2), () => _fresh.remove(id));
  }

  // ---------------------------------------------------------------- actions

  Future<void> _open(int batch, int image) async {
    await openImageById(AppScope.read(context), batch, image);
    if (mounted) _refresh();
  }

  void _settings() {
    final s = _status;
    if (s == null) return;
    showAISettings(context, s, (fresh) {
      if (mounted) setState(() => _status = fresh);
    });
  }

  void _job(AIJob job) {
    final s = _status;
    if (s == null) return;
    showAIJob(context, job, s.l('projects'), () {
      if (!mounted) return;
      // Check again and Undo can remove or change results: start the list again.
      _setFilter(() {});
      _loadStatus();
    });
  }

  Future<void> _pickBatch() async {
    final s = _status;
    if (s == null) return;
    final picked = await showModalBottomSheet<int>(
      context: context,
      isScrollControlled: true,
      useSafeArea: true,
      useRootNavigator: true,
      builder: (ctx) => GlassSheet(
        child: ConstrainedBox(
          constraints: BoxConstraints(maxHeight: MediaQuery.sizeOf(ctx).height * 0.7),
          child: ListView(shrinkWrap: true, padding: const EdgeInsets.fromLTRB(12, 0, 12, 24), children: [
            ListTile(
              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(Corners.l)),
              leading: const Icon(Icons.all_inclusive_rounded),
              title: const Text('All batches'),
              selected: _batch == null,
              onTap: () => Navigator.pop(ctx, 0),
            ),
            for (final p in s.l('projects'))
              for (final b in p.l('batches'))
                ListTile(
                  shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(Corners.l)),
                  leading: const Icon(Icons.inventory_2_rounded),
                  title: Text(b.s('name')),
                  subtitle: Text('${p.s('name')}, ${aiModeWord(b.s('mode'))}'),
                  selected: _batch == b.i('id'),
                  onTap: () => Navigator.pop(ctx, b.i('id')),
                ),
          ]),
        ),
      ),
    );
    if (picked == null) return;
    final next = picked == 0 ? null : picked;
    if (next != _batch) _setFilter(() => _batch = next);
  }

  // ---------------------------------------------------------------- build

  String? _batchName(int id) {
    for (final p in _status?.l('projects') ?? const <J>[]) {
      for (final b in p.l('batches')) {
        if (b.i('id') == id) return b.s('name');
      }
    }
    return null;
  }

  @override
  Widget build(BuildContext context) {
    final app = AppScope.of(context);
    final s = _status;
    if (!app.isAdmin) {
      return DrishtiPage(
        title: 'AI Verification',
        slivers: [
          messageSliver(const Message(
            icon: Icons.lock_rounded,
            title: 'Admins only',
            body: 'Data admins, ML engineers and super admins can use the AI admin.',
          )),
        ],
      );
    }
    return DrishtiPage(
      title: 'AI Verification',
      subtitle: 'The AI admin checks annotated images and marks every box.',
      onRefresh: _refresh,
      maxWidth: 900,
      actions: [
        IconButton(
          tooltip: 'Projects and batches',
          onPressed: s == null ? null : _settings,
          icon: const Icon(Icons.tune_rounded),
        ),
        PopupMenuButton<AIJob>(
          tooltip: 'More',
          enabled: s != null,
          icon: const Icon(Icons.more_vert_rounded),
          onSelected: _job,
          itemBuilder: (_) => const [
            PopupMenuItem(value: AIJob.recheck, child: ListTile(leading: Icon(Icons.refresh_rounded), title: Text('Check again'))),
            PopupMenuItem(value: AIJob.undo, child: ListTile(leading: Icon(Icons.undo_rounded), title: Text('Undo AI changes'))),
            PopupMenuItem(
                value: AIJob.applyVerified, child: ListTile(leading: Icon(Icons.done_all_rounded), title: Text('Apply all verified'))),
          ],
        ),
      ],
      slivers: [
        if (_cached) const SliverToBoxAdapter(child: OfflineNote()),
        if (s == null && _statusError == null)
          loadingSliver()
        else if (s == null)
          messageSliver(Message.error(_statusError!, onRetry: () => _loadStatus(first: true)))
        else ...[
          SliverToBoxAdapter(child: _StatusPanel(status: s, switching: _switching, onSwitch: _toggleJudge)),
          SliverToBoxAdapter(child: _cardSlot()),
          const SliverToBoxAdapter(child: SectionTitle('Results')),
          SliverToBoxAdapter(child: _filters()),
          ..._list(),
        ],
      ],
    );
  }

  Widget _cardSlot() {
    final shot = _shot;
    return AnimatedSize(
      duration: motion(context, Motion.spatialMs),
      curve: Motion.spatial,
      alignment: Alignment.topCenter,
      child: shot == null
          ? const SizedBox(width: double.infinity)
          : Padding(
              padding: const EdgeInsets.fromLTRB(16, 12, 16, 0),
              child: AnimatedSwitcher(
                duration: motion(context, Motion.effectsMs),
                child: KeyedSubtree(key: ValueKey(_round), child: _card(shot)),
              ),
            ),
    );
  }

  Widget _card(_Shot shot) {
    final cs = Theme.of(context).colorScheme;
    final tt = Theme.of(context).textTheme;
    final detail = shot.detail;
    // Kept at build time: an old card that fades out keeps the state it left in.
    final phase = _phase, round = _round;
    final (word, icon) = switch (phase) {
      _Phase.checking => ('Checking now', Icons.visibility_rounded),
      _Phase.reveal || _Phase.hold || _Phase.slide => ('Just checked', Icons.auto_awesome_rounded),
      _Phase.idle => ('Last checked', Icons.history_rounded),
    };
    final batchName = detail?.s('batch_name') ?? _batchName(shot.batch) ?? '';
    return AnimatedBuilder(
      animation: Listenable.merge([_reveal, _slide]),
      builder: (context, _) {
        final shown = _reveal.value * shot.boxes.length;
        // A card that slid out stays out, even when the next card starts its own slide.
        final t = phase != _Phase.slide ? 0.0 : (round == _round ? Curves.easeInCubic.transform(_slide.value) : 1.0);
        // The counts grow with the colours.
        var good = 0, wrong = 0, unsure = 0;
        for (var i = 0; i < shot.boxes.length && i < shown.ceil(); i++) {
          switch (shot.boxes[i].state) {
            case 'good':
              good++;
            case 'wrong':
              wrong++;
            case 'unsure':
              unsure++;
          }
        }
        final settled = detail != null && _reveal.value >= 1;
        final (vWord, vColor) = detail == null ? ('', aiNone) : aiVerdictLook(detail.s('verdict'), detail.s('source'));
        return Opacity(
          opacity: 1 - t,
          child: Transform.translate(
            offset: Offset(0, 120 * t),
            child: Transform.scale(
              scale: 1 - 0.12 * t,
              alignment: Alignment.bottomCenter,
              child: Card.filled(
                margin: EdgeInsets.zero,
                color: cs.surfaceContainerLow,
                clipBehavior: Clip.antiAlias,
                child: InkWell(
                  onTap: () => _open(shot.batch, shot.image),
                  child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                    Padding(
                      padding: const EdgeInsets.fromLTRB(16, 12, 16, 10),
                      child: Row(children: [
                        StatusChip(word, color: phase == _Phase.checking ? aiBlue : cs.primary, icon: icon),
                        const SizedBox(width: 10),
                        Expanded(
                          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                            Text(shot.filename, style: tt.titleSmall, maxLines: 1, overflow: TextOverflow.ellipsis),
                            if (batchName.isNotEmpty)
                              Text(batchName,
                                  style: tt.bodySmall!.copyWith(color: cs.onSurfaceVariant), maxLines: 1, overflow: TextOverflow.ellipsis),
                          ]),
                        ),
                        if (phase == _Phase.checking)
                          const SizedBox.square(dimension: 18, child: CircularProgressIndicator(strokeWidth: 2)),
                      ]),
                    ),
                    ConstrainedBox(
                      constraints: const BoxConstraints(maxHeight: 300),
                      child: Center(
                        child: AIBoxesImage(
                          imageId: shot.image,
                          url: shot.url,
                          width: shot.width,
                          height: shot.height,
                          boxes: shot.boxes,
                          shown: detail == null ? 0 : shown,
                        ),
                      ),
                    ),
                    Padding(
                      padding: const EdgeInsets.fromLTRB(16, 10, 16, 12),
                      child: Row(children: [
                        if (detail != null) AITally(good: good, wrong: wrong, unsure: unsure)
                        else
                          Text('${shot.boxes.length} ${shot.boxes.length == 1 ? 'box' : 'boxes'}',
                              style: tt.labelMedium!.copyWith(color: cs.onSurfaceVariant)),
                        const Spacer(),
                        AnimatedOpacity(
                          opacity: settled ? 1 : 0,
                          duration: motion(context, Motion.effectsMs),
                          child: detail == null ? const SizedBox.shrink() : StatusChip(vWord, color: vColor),
                        ),
                      ]),
                    ),
                  ]),
                ),
              ),
            ),
          ),
        );
      },
    );
  }

  Widget _filters() {
    final cs = Theme.of(context).colorScheme;
    final c = _counts;
    int count(String v) {
      if (v.isEmpty) return c.i('total');
      return v.split(',').fold(0, (sum, k) => sum + c.i(k));
    }

    final batchName = _batch == null ? null : _batchName(_batch!);
    return SizedBox(
      height: 56,
      child: ListView(
        scrollDirection: Axis.horizontal,
        padding: const EdgeInsets.fromLTRB(16, 4, 16, 8),
        children: [
          for (final (v, label) in _verdicts) ...[
            FilterChip(
              label: Text(c.m.isEmpty || v == 'similar' ? label : '$label ${count(v)}'),
              selected: _verdict == v,
              avatar: v.isEmpty ? null : _Dot(aiVerdictLook(v.split(',').first, v == 'similar' ? 'similarity' : '').$2),
              onSelected: (_) {
                if (_verdict != v) _setFilter(() => _verdict = v);
              },
            ),
            const SizedBox(width: 8),
          ],
          Container(width: 1, margin: const EdgeInsets.symmetric(horizontal: 4, vertical: 8), color: cs.outlineVariant),
          const SizedBox(width: 8),
          for (final (v, label) in const [('shadow', 'Test run'), ('live', 'Live')]) ...[
            FilterChip(
              label: Text(label),
              selected: _mode == v,
              onSelected: (on) => _setFilter(() => _mode = on ? v : ''),
            ),
            const SizedBox(width: 8),
          ],
          FilterChip(
            label: Text(batchName ?? 'All batches', overflow: TextOverflow.ellipsis),
            avatar: const Icon(Icons.inventory_2_rounded, size: 18),
            selected: _batch != null,
            onSelected: (_) => _pickBatch(),
          ),
        ],
      ),
    );
  }

  List<Widget> _list() {
    final cs = Theme.of(context).colorScheme;
    final tt = Theme.of(context).textTheme;
    if (!_rowsLoaded && _rowsError == null) {
      return const [SliverToBoxAdapter(child: Padding(padding: EdgeInsets.all(32), child: Center(child: CircularProgressIndicator())))];
    }
    if (_rowsError != null) {
      return [SliverToBoxAdapter(child: Message.error(_rowsError!, onRetry: () => _setFilter(() {})))];
    }
    if (_rows.isEmpty) {
      return [
        SliverToBoxAdapter(
          child: _counts.i('total') > 0
              ? const Message(icon: Icons.filter_alt_off_rounded, title: 'No image has this result')
              : const Message(
                  icon: Icons.smart_toy_rounded,
                  title: 'Nothing checked yet',
                  body: 'Turn the judge model on, then set a batch to Test run under Projects and batches.',
                ),
        ),
      ];
    }
    return [
      SliverPadding(
        padding: const EdgeInsets.symmetric(horizontal: 16),
        sliver: SliverList.builder(
          itemCount: _rows.length,
          findChildIndexCallback: (key) {
            final i = _rows.indexWhere((r) => ValueKey(r.i('id')) == key);
            return i < 0 ? null : i;
          },
          itemBuilder: (_, i) {
            final r = _rows[i];
            final id = r.i('id');
            final (word, color) = aiVerdictLook(r.s('verdict'), r.s('source'));
            final tally = _tally[id];
            final tag = aiTagWord(r.s('ai_status'));
            final row = Padding(
              padding: const EdgeInsets.only(bottom: 2),
              child: Material(
                color: cs.surfaceContainerLow,
                borderRadius: groupRadius(i, _rows.length),
                clipBehavior: Clip.antiAlias,
                child: ListTile(
                  contentPadding: const EdgeInsets.fromLTRB(16, 6, 12, 6),
                  onTap: () => _open(r.i('batch'), r.i('image')),
                  leading: Semantics(
                    label: word,
                    excludeSemantics: true,
                    child: Container(
                      width: 14,
                      height: 14,
                      decoration: BoxDecoration(color: color, shape: BoxShape.circle),
                    ),
                  ),
                  minLeadingWidth: 14,
                  title: Text(r.s('filename'), maxLines: 1, overflow: TextOverflow.ellipsis),
                  subtitle: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    Text(
                      [
                        r.s('batch_name'),
                        word,
                        r.s('mode') == 'live' ? 'Live' : 'Test run',
                        if (r.b('applied') && !r.b('reverted')) 'applied',
                        if (r.b('reverted')) 'undone',
                      ].where((x) => x.isNotEmpty).join(', '),
                      maxLines: 2,
                      overflow: TextOverflow.ellipsis,
                    ),
                    if (tally != null || tag != null)
                      Padding(
                        padding: const EdgeInsets.only(top: 6),
                        child: Wrap(spacing: 10, runSpacing: 6, crossAxisAlignment: WrapCrossAlignment.center, children: [
                          if (tally != null) AITally(good: tally.$1, wrong: tally.$2, unsure: tally.$3),
                          if (tag != null) StatusChip(tag, color: aiBlue, icon: Icons.auto_awesome_rounded),
                        ]),
                      ),
                  ]),
                  trailing: Text(timeAgo(r.s('created_at')), style: tt.bodySmall!.copyWith(color: cs.onSurfaceVariant)),
                ),
              ),
            );
            return KeyedSubtree(key: ValueKey(id), child: _fresh.contains(id) ? _GrowIn(child: row) : row);
          },
        ),
      ),
      if (_hasMore)
        SliverToBoxAdapter(
          child: Padding(
            padding: const EdgeInsets.all(12),
            child: Center(
              child: TextButton(
                onPressed: _loadingOlder ? null : _loadOlder,
                child: Text(_loadingOlder ? 'Loading...' : 'Load older'),
              ),
            ),
          ),
        ),
    ];
  }
}

/// What the AI admin does right now in one line, the judge model switch, and alerts.
class _StatusPanel extends StatelessWidget {
  final J status;
  final bool switching;
  final ValueChanged<bool> onSwitch;
  const _StatusPanel({required this.status, required this.switching, required this.onSwitch});

  /// One sentence about now, and a tone for its dot. Same words as the web page.
  (String, Color) _summary(ColorScheme cs) {
    final judge = status.o('judge');
    final worker = status.o('worker');
    final projects = status.l('projects');
    final on = projects.where((p) => p.s('mode') != 'off').toList();
    final day = status.o('last_day').i('checked');
    final checked = '$day ${day == 1 ? 'image' : 'images'} checked in the last 24 hours.';
    final queue = status.i('queue');
    if (!worker.b('alive')) return ('The AI admin is not running on the server. Nothing is checked.', cs.error);
    switch (judge.s('status')) {
      case 'failed':
        return ('The judge model did not start. Turn it off and on again. The reason is below.', cs.error);
      case 'off' || 'stopping':
        return ('The AI admin is off. Turn the judge model on to start.', cs.outline);
      case 'waiting':
        return ('The judge model waits for a free GPU. $queue images wait.', aiUnsure);
      case 'ready':
        break;
      default:
        return ('The judge model is starting. This takes a few minutes.', aiBlue);
    }
    if (on.isEmpty) return ('The judge model is on, but no batch is switched on. Set a batch to Test run.', cs.outline);
    final names = on.map((p) {
      final batches = p.l('batches');
      final active = batches.where((b) => b.s('mode') != 'off').length;
      final some = active < batches.length ? '$active of ${batches.length} batches' : '';
      final mode = switch (p.s('mode')) { 'mixed' => '', 'live' => 'live', _ => 'test run' };
      final what = [some, mode].where((x) => x.isNotEmpty).join(', ');
      return '${p.s('name')} (${what.isEmpty ? 'test run and live' : what})';
    }).join(', ');
    if (queue > 0) {
      return ('Checking $names. $queue images wait, about ${status.d('per_minute')} per minute. $checked', aiBlue);
    }
    return ('All caught up on $names. No image waits. $checked', aiGood);
  }

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    final tt = Theme.of(context).textTheme;
    final judge = status.o('judge');
    final (text, tone) = _summary(cs);
    final (word, color) = switch (judge.s('status')) {
      'ready' => ('On', aiGood),
      'waiting' => ('Waiting for a GPU', aiUnsure),
      'starting' => ('Starting', aiBlue),
      'stopping' => ('Stopping', cs.outline),
      'failed' => ('Failed', cs.error),
      _ => ('Off', cs.outline),
    };
    final message = judge.s('message');
    // The summary line above already says when the worker is down, so that alert is not
    // shown a second time.
    final alerts = status.l('alerts').where((a) => !(a.s('text').contains('worker is not running') && !status.o('worker').b('alive'))).toList();
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 16),
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Material(
          color: cs.surfaceContainerLow,
          borderRadius: BorderRadius.circular(Corners.xl),
          child: Padding(
            padding: const EdgeInsets.fromLTRB(20, 16, 12, 12),
            child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
              Semantics(
                liveRegion: true,
                child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Container(
                    width: 10,
                    height: 10,
                    margin: const EdgeInsets.only(top: 6, right: 12),
                    decoration: BoxDecoration(color: tone, shape: BoxShape.circle),
                  ),
                  Expanded(child: Text(text, style: tt.bodyLarge)),
                ]),
              ),
              const SizedBox(height: 8),
              Row(children: [
                Expanded(
                  child: Wrap(spacing: 10, runSpacing: 6, crossAxisAlignment: WrapCrossAlignment.center, children: [
                    Text('Judge model', style: tt.titleSmall),
                    StatusChip(word, color: color),
                  ]),
                ),
                Switch(
                  value: judge.b('wanted'),
                  onChanged: switching ? null : onSwitch,
                ),
              ]),
              if (message.isNotEmpty) ...[
                const SizedBox(height: 4),
                Container(
                  constraints: const BoxConstraints(maxHeight: 120),
                  padding: const EdgeInsets.all(12),
                  decoration: BoxDecoration(color: cs.surfaceContainerHighest, borderRadius: BorderRadius.circular(Corners.m)),
                  child: SingleChildScrollView(child: Text(message, style: tt.bodySmall)),
                ),
              ],
            ]),
          ),
        ),
        for (final a in alerts)
          Padding(
            padding: const EdgeInsets.only(top: 8),
            child: Container(
              padding: const EdgeInsets.all(14),
              decoration: BoxDecoration(
                color: a.s('level') == 'error' ? cs.errorContainer : cs.tertiaryContainer,
                borderRadius: BorderRadius.circular(Corners.l),
              ),
              child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Icon(Icons.warning_amber_rounded, color: a.s('level') == 'error' ? cs.onErrorContainer : cs.onTertiaryContainer),
                const SizedBox(width: 10),
                Expanded(
                  child: Text(a.s('text'),
                      style: tt.bodyMedium!.copyWith(color: a.s('level') == 'error' ? cs.onErrorContainer : cs.onTertiaryContainer)),
                ),
              ]),
            ),
          ),
      ]),
    );
  }
}

class _Dot extends StatelessWidget {
  final Color color;
  const _Dot(this.color);

  @override
  Widget build(BuildContext context) =>
      Container(width: 10, height: 10, decoration: BoxDecoration(color: color, shape: BoxShape.circle));
}

/// A row that grows into the list once, as the card lands in it.
class _GrowIn extends StatelessWidget {
  final Widget child;
  const _GrowIn({required this.child});

  @override
  Widget build(BuildContext context) => TweenAnimationBuilder<double>(
        tween: Tween(begin: 0, end: 1),
        duration: motion(context, Motion.spatialMs),
        curve: Motion.spatial,
        builder: (_, t, c) => ClipRect(
          child: Align(
            alignment: Alignment.topCenter,
            heightFactor: t.clamp(0.0, 1.0),
            child: Opacity(
              opacity: t.clamp(0.0, 1.0),
              child: Transform.translate(offset: Offset(0, -24 * (1 - t)), child: c),
            ),
          ),
        ),
        child: child,
      );
}
