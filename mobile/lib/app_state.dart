// App state and all non-drawing logic. Port of desktop/src/app.rs.

import 'dart:async';
import 'dart:ui' as ui;

import 'package:flutter/services.dart';
import 'package:flutter/widgets.dart';

import 'data/api.dart';
import 'data/backend.dart';
import 'data/models.dart';
import 'data/store.dart';
import 'nav.dart';
import 'notify.dart';

class ListState {
  final MyWorkBatch mb;
  List<ClassLabel> classes;
  String? filter;

  /// Batch Detail filters other than status (assignee, class, quality...).
  Map<String, String> extra = const {};

  /// The list was opened by tapping an image in Batch Detail, not from the list screen.
  /// Leaving annotate then also closes the list.
  bool fromDetail = false;

  /// The image the user had open last in this batch. "Continue" opens it again.
  int? lastImage;

  /// Set for one page request: ask the server for the page that holds this image.
  int? around;
  int page = 1;
  ImagePage? data;
  Set<int> cached = {};
  bool loading = false;
  bool fromCache = false;
  String? error;
  int total, completed;

  ListState(this.mb, this.classes) : total = mb.total, completed = mb.completed;
  BatchSummary get batch => mb.batch;
}

sealed class AfterPage {
  const AfterPage();
}

class OpenFirst extends AfterPage {
  const OpenFirst();
}

class OpenLast extends AfterPage {
  const OpenLast();
}

/// Open the image at this index once the page arrives.
class OpenAt extends AfterPage {
  final int index;
  const OpenAt(this.index);
}

/// Open this image once the page arrives. If it is not on the page, the next image after
/// it. If the list is in another order, the image at [fallback].
class OpenId extends AfterPage {
  final int id, fallback;
  const OpenId(this.id, this.fallback);
}

/// The same page was reloaded under a status filter. Open the first image not seen before.
class OpenFirstNew extends AfterPage {
  final Set<int> seen;
  const OpenFirstNew(this.seen);
}

const _undoLimit = 100;
const _autosaveDelay = Duration(milliseconds: 1500);
const _idleCutoffSecs = 60.0;

class AppState extends ChangeNotifier with WidgetsBindingObserver {
  Config cfg = Config.load();

  /// True while the annotate screen is open. The screens push and pop themselves.
  bool annotating = false;

  bool get signedIn => session != null;

  String get role => session?.user.role ?? '';

  /// super_admin, ml_engineer and data_admin. Same rule as hasAdminAccess() in the webapp.
  bool get isAdmin => const {'super_admin', 'ml_engineer', 'data_admin'}.contains(role);

  /// Analytics is for ML engineers and super admins only, like the webapp.
  bool get canSeeAnalytics => role == 'ml_engineer' || role == 'super_admin';

  // ----- login -----
  bool loginBusy = false;
  String? loginError;

  // ----- session -----
  Session? session;
  Backend? backend;

  /// Every account signed in on this phone. The active one is [session].
  List<Session> get accounts => cfg.accounts;

  /// True while the login screen is shown to add one more account.
  bool addingAccount = false;

  /// Bumps on every account switch. The shell uses it to start over on Home.
  int accountEpoch = 0;

  /// +1 when the last switch went to the next account, -1 to the previous one. The
  /// avatar slides in that direction.
  int switchDir = 1;

  // ----- my work -----
  MyWork? work;
  bool workFromCache = false, workLoading = false;
  String? workError;
  Map<int, int> offlineCounts = {};
  final Map<int, DownloadProgress> downloads = {};
  int cacheSize = 0;

  // ----- image list -----
  ListState? list;

  // ----- annotate -----
  int index = 0;
  int? imageId;
  ImageDetail? detail;
  List<Annotation> boxes = [];
  bool dirty = false, modifiedSinceOpen = false;
  final List<List<Annotation>> _undo = [], _redo = [];
  List<Annotation> clipboard = [];
  ui.Image? image;
  bool imageLoading = false;
  String? imageError;
  bool imageErrorOffline = false;
  final Map<int, ImageLoad> _mem = {};
  final Set<int> _inflight = {};
  int? selected;
  bool boxesVisible = true, labelsVisible = true;
  int? currentClass;
  AfterPage? _afterPage;
  double _activeSecs = 0;
  DateTime? _lastActivity;
  Timer? _autosave;

  /// True while a finger is drawing, moving or resizing. Auto save waits for it.
  bool canvasBusy = false;

  /// Increments whenever a new image is shown. The canvas uses it to reset zoom.
  int imageSeq = 0;

  /// Last save time, for the "Saved" indicator.
  DateTime? savedAt;

  // ----- overlays -----
  bool needRelogin = false, reloginBusy = false;
  String? reloginError;
  String? hint;
  Timer? _hintTimer;

  AppState() {
    WidgetsBinding.instance.addObserver(this);
    final s = cfg.session;
    if (s != null) _startSession(s);
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  void _set() => notifyListeners();

  // -------------------------------------------------------------------------
  // Lifecycle: never lose work when the app goes to the background.
  // -------------------------------------------------------------------------

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.paused || state == AppLifecycleState.detached) {
      saveCurrent(withTime: true);
    } else if (state == AppLifecycleState.resumed) {
      _lastActivity = DateTime.now();
      backend?.kickSync();
      if (signedIn && !annotating) refreshWork();
      if (signedIn) checkNotes();
    }
  }

  // -------------------------------------------------------------------------
  // Session
  // -------------------------------------------------------------------------

  void _startSession(Session s) {
    final b = Backend(s);
    _wasOnline = true;
    b.onChanged = _onBackendChanged;
    b.onSynced = _onSynced;
    b.onRejected = (id, err) => showToast('The server refused a change for image $id ($err). It is kept under "Not sent" on My Work.', error: true);
    b.onConflict = (id) {
      if (id == imageId) {
        showToast('Someone else changed the boxes of this image. Open Merge conflict to pick a version.', error: true);
      } else {
        showToast('Someone else changed the boxes of an image you edited. It is marked in the image list.', error: true);
      }
      _set();
    };
    b.onUnauthorized = () {
      needRelogin = true;
      _set();
    };
    backend = b;
    session = s;
    work = null;
    workError = null;
    downloads.clear();
    downtime = null;
    _downtimeTimer?.cancel();
    notes = null;
    _downtimeTimer = Timer.periodic(const Duration(seconds: 60), (_) {
      _checkDowntime();
      checkNotes();
    });
    Timer(const Duration(seconds: 3), () {
      _checkDowntime();
      checkNotes(first: true);
    });
    _set(); // the root swaps the login screen for home
    refreshWork();
    b.store.cacheSize().then((v) {
      cacheSize = v;
      _set();
    });
  }

  bool _wasOnline = true;

  /// Runs when the backend goes online or offline, or the outbox changes.
  void _onBackendChanged() {
    final now = online;
    if (now && !_wasOnline) {
      // Back online: the outbox sends by itself. Refresh what is on screen.
      showToast('Back online. Syncing your work.');
      refreshWork();
      onlineAgain.value++;
      if (list != null && !annotating) requestPage();
      if (annotating && imageErrorOffline) retryImage();
    }
    _wasOnline = now;
    _set();
  }

  /// Change the server address after login. Checks the new address with the current
  /// login first, so the offline data and unsynced work stay with the right account.
  /// Returns null on success, else a message for the user.
  Future<String?> changeServer(String input, {bool force = false}) async {
    final s = session, b = backend;
    if (s == null || b == null) return 'Not signed in.';
    final (result, base) = await checkServer(input, s.token, s.user.id);
    if (base.isEmpty) return 'Enter a server address.';
    switch (result) {
      case ServerCheck.sameUser:
        break;
      case ServerCheck.unreachable when force:
        break;
      case ServerCheck.unreachable:
        return 'unreachable';
      case ServerCheck.otherUser:
        return 'This server does not know your login. Log out, then sign in on the new server.';
      case ServerCheck.notDrishti:
        return 'That address answered, but it is not a Drishti server. Check the address.';
    }
    final ns = s.copyWith(server: base);
    session = ns;
    cfg
      ..session = ns
      ..serverUrl = base
      ..putAccount(ns);
    cfg.save();
    b.setServer(base);
    showToast('Now using $base');
    refreshWork();
    return null;
  }

  Future<void> login(String server, String username, String password) async {
    if (username.trim().isEmpty || password.isEmpty) {
      loginError = 'Enter your username and password.';
      _set();
      return;
    }
    loginBusy = true;
    loginError = null;
    _set();
    try {
      var s = await signIn(server, username.trim(), password);
      loginBusy = false;
      // Signing in again to an account that is already on the phone: keep its data folder.
      final known = accounts.where((a) => a.key == s.key).firstOrNull;
      if (known != null) s = Session(server: s.server, token: s.token, user: s.user, storeKey: known.storeKey);
      final adding = session != null;
      if (adding) _leaveSession();
      addingAccount = false;
      cfg
        ..lastUsername = username.trim()
        ..serverUrl = s.server
        ..session = s
        ..putAccount(s);
      cfg.save();
      if (adding) {
        switchDir = 1;
        accountEpoch++;
        showToast('Signed in as ${s.user.shortName}. Swipe your picture up or down to switch accounts.');
      }
      _startSession(s);
    } catch (e) {
      loginBusy = false;
      loginError = '$e';
      _set();
    }
  }

  /// Log in again after the token expired. Must be the same user, so the outbox stays valid.
  Future<void> relogin(String password) async {
    final cur = session;
    if (cur == null) return;
    reloginBusy = true;
    reloginError = null;
    _set();
    try {
      final fresh = await signIn(cur.server, cur.user.username, password);
      reloginBusy = false;
      // Keep the original storeKey, so the cache and outbox stay in place.
      final s = cur.copyWith(token: fresh.token);
      if (fresh.user.id != cur.user.id) {
        reloginError = 'That is a different user. Use Log out to switch users.';
        _set();
        return;
      }
      backend?.setToken(s.token);
      cfg
        ..session = s
        ..putAccount(s);
      cfg.save();
      session = s;
      needRelogin = false;
      refreshWork();
      showToast('Signed in again. Sync resumed.');
    } catch (e) {
      reloginBusy = false;
      reloginError = '$e';
      _set();
    }
  }

  /// Stop working as the current account: save, stop its sync, close every screen.
  /// Its data and unsent work stay on the phone for the next time it is used.
  void _leaveSession() {
    saveCurrent(withTime: true);
    backend?.shutdown();
    backend = null;
    _downtimeTimer?.cancel();
    downtime = null;
    notes = null;
    list = null;
    _resetAnnotate();
    work = null;
    needRelogin = false;
    reloginError = null;
    loginError = null;
    annotating = false;
    navKey.currentState?.popUntil((r) => r.isFirst);
  }

  // -------------------------------------------------------------------------
  // Planned server downtime: ask once a minute, show a note while one is coming or running.
  // -------------------------------------------------------------------------

  /// The planned stop of the server that is coming up or running, or null.
  Downtime? downtime;
  Timer? _downtimeTimer;

  Future<void> _checkDowntime() async {
    final b = backend;
    if (b == null || needRelogin) return;
    final Downtime? d;
    try {
      d = await b.api.downtime();
    } catch (_) {
      // Server away, or an older server without this endpoint. Keep the last answer:
      // the note goes on counting down by itself.
      return;
    }
    if (backend != b) return; // signed out or switched account while waiting
    final old = downtime;
    downtime = d;
    if (old != null && d == null) {
      // The server answered and has nothing planned any more.
      if (old.untilStart > 0) {
        showToast('The planned server maintenance was cancelled.');
      } else {
        showToast(old.notes.isEmpty
            ? 'Server maintenance is finished. Your changes are syncing.'
            : 'Server maintenance is finished. What is new:\n${old.notes}');
        refreshWork();
      }
    }
    if (old != null || d != null) _set();
  }

  // -------------------------------------------------------------------------
  // Notifications (the bell): asked once a minute with the downtime check.
  // -------------------------------------------------------------------------

  /// The bell's list, or null before the first answer.
  NotificationList? notes;
  bool _checkingNotes = false;

  int get unreadNotes => notes?.unread ?? 0;

  /// Ask the server for the bell. New unread messages also go to the phone's
  /// notification shade, when that is turned on. [first]: the first check after sign in,
  /// which also asks Android for the permission, once per install.
  Future<void> checkNotes({bool first = false}) async {
    final b = backend;
    final s = session;
    if (b == null || s == null || needRelogin || _checkingNotes) return;
    _checkingNotes = true;
    try {
      final n = await b.run((a) => a.notifications());
      if (backend != b) return; // signed out or switched account while waiting
      notes = n;
      _set();
      final newest = n.items.isEmpty ? 0 : n.items.map((e) => e.id).reduce((x, y) => x > y ? x : y);
      final seen = cfg.seenNote[s.key];
      if (seen == null) {
        // First check for this account on this phone: old messages are not news.
        cfg.seenNote[s.key] = newest;
        cfg.save();
      } else if (newest > seen) {
        cfg.seenNote[s.key] = newest;
        cfg.save();
        final fresh = n.items.where((e) => e.id > seen && !e.read).toList();
        if (cfg.phoneNotes && fresh.isNotEmpty) unawaited(PhoneNotes.show(fresh, s.key));
      }
      if (first && cfg.phoneNotes && !cfg.askedNotes) {
        cfg.askedNotes = true;
        cfg.save();
        unawaited(PhoneNotes.ask());
      }
    } catch (_) {
      // Server away, or an older server without the bell. Try again next minute.
    } finally {
      _checkingNotes = false;
    }
  }

  /// Mark these messages, or all of them, as read. They also leave the shade.
  Future<void> readNotes({List<int>? ids, bool all = false}) async {
    final old = notes;
    if (old != null) {
      // Show it at once. The server's answer replaces this.
      final mark = all ? null : ids?.toSet();
      final items = [for (final n in old.items) (mark == null || mark.contains(n.id)) ? n.asRead() : n];
      notes = NotificationList(unread: items.where((n) => !n.read).length, items: items);
      _set();
    }
    if (all) {
      unawaited(PhoneNotes.clearAll());
    } else {
      for (final id in ids ?? const <int>[]) {
        unawaited(PhoneNotes.clear(id));
      }
    }
    try {
      final b = backend;
      if (b == null) return;
      final n = await b.run((a) => a.readNotifications(ids: ids, all: all));
      if (backend == b) {
        notes = n;
        _set();
      }
    } catch (_) {
      // Stays read here. The server marks it the next time.
    }
  }

  void setPhoneNotes(bool v) {
    cfg.phoneNotes = v;
    if (v) cfg.askedNotes = true;
    cfg.save();
    if (v) unawaited(PhoneNotes.ask());
    _set();
  }

  /// Sign out of the current account only. If other accounts are signed in, the app
  /// moves to the next one; otherwise it shows the login screen.
  void logout() {
    final cur = session;
    _leaveSession();
    if (cur != null) cfg.accounts.removeWhere((a) => a.key == cur.key);
    final next = cfg.accounts.firstOrNull;
    session = null;
    cfg.session = next;
    cfg.save();
    if (next != null) {
      accountEpoch++;
      showToast('Signed out of ${cur?.user.shortName ?? 'that account'}. Now using ${next.user.shortName}.');
      _startSession(next);
    } else {
      _set(); // the root shows the login screen because session is null
    }
  }

  /// Use another signed-in account. Done on the phone only: each account keeps its own
  /// token, downloads and unsent work, so nothing has to be fetched to switch.
  void switchAccount(Session s, {int dir = 1}) {
    final cur = session;
    if (cur != null && cur.key == s.key) return;
    if (!accounts.any((a) => a.key == s.key)) return;
    HapticFeedback.mediumImpact();
    _leaveSession();
    switchDir = dir;
    accountEpoch++;
    cfg
      ..session = s
      ..serverUrl = s.server
      ..lastUsername = s.user.username;
    cfg.save();
    _startSession(s);
    showToast('Switched to ${s.user.shortName}');
  }

  /// Next (+1) or previous (-1) account in the list, wrapping around. For the swipe on
  /// the avatar. Does nothing with only one account.
  void switchBy(int delta) {
    final cur = session;
    if (cur == null || accounts.length < 2) return;
    final i = accounts.indexWhere((a) => a.key == cur.key);
    final n = accounts.length;
    switchAccount(accounts[((i < 0 ? 0 : i) + delta) % n], dir: delta);
  }

  /// Remove an account that is not in use from this phone.
  void removeAccount(Session s) {
    if (session?.key == s.key) return logout();
    cfg.accounts.removeWhere((a) => a.key == s.key);
    cfg.save();
    _set();
  }

  /// Show the login screen to add one more account. The current one stays signed in.
  void startAddAccount() {
    loginError = null;
    addingAccount = true;
    _set();
  }

  void cancelAddAccount() {
    addingAccount = false;
    loginError = null;
    _set();
  }

  /// Bumps each time the app comes back online. Admin screens listen to it to reload.
  final ValueNotifier<int> onlineAgain = ValueNotifier(0);

  /// Light, dark or follow the phone. A separate notifier, so only the app root rebuilds.
  late final ValueNotifier<String> theme = ValueNotifier(cfg.theme);

  void setTheme(String v) {
    cfg.theme = v;
    cfg.save();
    theme.value = v;
    _set();
  }

  /// The app's colour: the wallpaper's (Material You) or a fixed one. Also only rebuilds the root.
  late final ValueNotifier<String> accent = ValueNotifier(cfg.accent);

  void setAccent(String v) {
    cfg.accent = v;
    cfg.save();
    accent.value = v;
    _set();
  }

  void setAutoSave(bool v) {
    cfg.autoSave = v;
    cfg.save();
    _set();
  }

  /// Run a server call for the admin screens. Throws on failure; use [errText] for the message.
  Future<T> req<T>(Future<T> Function(Api a) f) {
    final b = backend;
    if (b == null) return Future.error(const NetworkError('signed out'));
    return b.run(f);
  }

  Api? get api => backend?.api;

  /// GET for a screen. Saves the answer on the phone; when the server is not reachable,
  /// returns the last saved answer instead. Returns (data, fromCache).
  Future<(dynamic, bool)> fetch(String path, [Map<String, Object?>? query]) async {
    final b = backend;
    if (b == null) throw const NetworkError('signed out');
    final key = '$path?${(query ?? const {}).entries.where((e) => e.value != null).map((e) => '${e.key}=${e.value}').join('&')}';
    try {
      final data = await b.run((a) => a.get(path, query));
      unawaited(b.store.saveView(key, data));
      return (data, false);
    } on NetworkError {
      final cached = await b.store.loadView(key);
      if (cached == null) rethrow;
      return (cached, true);
    }
  }

  bool get online => backend?.online ?? false;
  int get pendingCount => backend?.outbox.items.length ?? 0;
  List<FailedItem> get failed => backend?.outbox.failed ?? const [];

  // -------------------------------------------------------------------------
  // Toasts and hints
  // -------------------------------------------------------------------------

  void showToast(String text, {bool error = false, String? actionLabel, VoidCallback? onAction}) {
    // On annotate, rise above the class strip and toolbar in portrait.
    final ctx = navKey.currentContext;
    final portrait = ctx == null || MediaQuery.sizeOf(ctx).height > MediaQuery.sizeOf(ctx).width;
    showSnack(text, error: error, actionLabel: actionLabel, onAction: onAction, above: annotating && portrait ? 150 : 0);
  }

  /// Short status line on the annotate screen ("Undo", "Copied 2 boxes").
  void showHint(String text) {
    hint = text;
    _hintTimer?.cancel();
    _hintTimer = Timer(const Duration(milliseconds: 2200), () {
      hint = null;
      _set();
    });
    _set();
  }

  // -------------------------------------------------------------------------
  // My Work
  // -------------------------------------------------------------------------

  Future<void> refreshWork() async {
    final b = backend;
    if (b == null) return;
    workLoading = true;
    _set();
    final (w, fromCache, err) = await b.myWork();
    if (b != backend) return;
    workLoading = false;
    if (w != null) {
      work = w;
      workError = null;
    } else {
      workError = err;
    }
    workFromCache = fromCache;
    _set();
    if (w != null) {
      final counts = <int, int>{};
      for (final mb in w.batches) {
        counts[mb.batch.id] = await b.store.countCached(mb.batch.id);
      }
      offlineCounts = counts;
      _set();
    }
  }

  Future<void> downloadBatch(int batchId) async {
    final b = backend;
    if (b == null || (downloads[batchId] != null && !downloads[batchId]!.finished)) return;
    downloads[batchId] = const DownloadProgress(0, 0, 0);
    _set();
    await for (final p in b.downloadBatch(batchId)) {
      if (b != backend) return;
      downloads[batchId] = p;
      if (p.finished) {
        if (p.error != null) {
          showToast('Download stopped: ${p.error}', error: true);
        } else {
          showToast('${p.done - p.failed} images are now on this phone.');
        }
        cacheSize = await b.store.cacheSize();
        refreshWork();
      }
      _set();
    }
  }

  void cancelDownload(int batchId) => backend?.cancelDownload(batchId);

  /// Images opened while annotating are kept too, so measure again before showing the size.
  Future<void> refreshCacheSize() async {
    final b = backend;
    if (b == null) return;
    cacheSize = await b.store.cacheSize();
    _set();
  }

  Future<void> clearCache() async {
    final b = backend;
    if (b == null) return;
    await b.store.clearCache();
    cacheSize = 0;
    offlineCounts = {};
    showToast('Downloaded images removed from this phone.');
    refreshWork();
  }

  void clearFailed() {
    backend?.outbox.clearFailed();
    _set();
  }

  // -------------------------------------------------------------------------
  // Image list
  // -------------------------------------------------------------------------

  /// Load a batch's image list. The caller pushes the list screen right after.
  Future<void> openBatch(MyWorkBatch mb) async {
    final b = backend;
    if (b == null) return;
    // Open the list on the page where the user stopped last time.
    final last = b.store.lastImage(mb.batch.id);
    list = ListState(mb, const [])
      ..lastImage = last?.$1
      ..around = last?.$1
      ..page = last == null || last.$2 < 1 ? 1 : last.$2;
    _resetAnnotate(keepClipboard: true);
    _set();
    final cachedClasses = (await b.store.loadBatch(mb.batch.id))?.classLabels.toList() ?? [];
    cachedClasses.sort((a, c) => a.classId.compareTo(c.classId));
    if (list?.batch.id == mb.batch.id && list!.classes.isEmpty) list!.classes = cachedClasses;
    requestPage();
    final d = await b.batch(mb.batch.id);
    final l = list;
    if (d != null && l != null && l.batch.id == d.id) {
      l.classes = [...d.classLabels]..sort((a, c) => a.classId.compareTo(c.classId));
      _set();
    }
  }

  /// Open annotate at one image of a filtered Batch Detail grid. [position] is the image's
  /// place in the grid (server order is by id, the same as here), so the right page of
  /// 100 is loaded and the image opened in it. The caller pushes the annotate screen.
  void openFromDetail({
    required BatchSummary batch,
    required List<ClassLabel> classes,
    required String? status,
    required Map<String, String> extra,
    required int position,
    int? imageId,
  }) {
    final mb = MyWorkBatch(batch: batch, total: batch.totalImages, completed: batch.annotatedImages + batch.verifiedImages);
    final l = ListState(mb, [...classes]..sort((a, c) => a.classId.compareTo(c.classId)))
      ..filter = status
      ..extra = extra
      ..fromDetail = true
      // With the image id, the server finds the page. The position is the fallback.
      ..around = imageId
      ..page = position ~/ pageSize + 1;
    list = l;
    _resetAnnotate(keepClipboard: true);
    annotating = true;
    imageLoading = true;
    index = position % pageSize;
    _afterPage = imageId == null ? OpenAt(position % pageSize) : OpenId(imageId, position % pageSize);
    _set();
    requestPage();
  }

  /// Called when the list screen is popped.
  void closeBatch() {
    list = null;
    _set();
    refreshWork();
  }

  /// The status chips on the list screen. [flagged] is the "Flagged" chip: images a
  /// reviewer sent back. It replaces the status filter.
  void setFilter(String? f, {bool flagged = false}) {
    final l = list;
    if (l == null) return;
    final extra = flagged ? const {'review': 'flagged'} : const <String, String>{};
    if (l.filter == f && l.extra.length == extra.length && l.extra['review'] == extra['review']) return;
    l.filter = f;
    l.extra = extra;
    l.page = 1;
    l.around = null;
    requestPage();
  }

  void goToPage(int page) {
    final l = list;
    if (l == null) return;
    l.page = page;
    l.around = null;
    requestPage();
  }

  /// Where "Continue" should start on the page in memory: the image the user had open
  /// last. If it has left the list (for example it got verified), the next one after it.
  /// -1 when that image is not on this page.
  int get continueIndex {
    final l = list;
    final last = l?.lastImage;
    final items = pageItems;
    if (last == null || items.isEmpty) return -1;
    final i = items.indexWhere((it) => it.id == last);
    if (i >= 0) return i;
    // Only when this page is the one around that image.
    return items.first.id < last && last < items.last.id ? items.indexWhere((it) => it.id > last) : -1;
  }

  /// "Continue": the index to open on the current page. Loads the page that holds the
  /// last image first, when that is another page.
  Future<int> continueTarget() async {
    final l = list;
    if (l == null) return 0;
    var i = continueIndex;
    if (i < 0 && l.lastImage != null) {
      l.around = l.lastImage;
      await requestPage();
      if (list != l) return 0;
      i = continueIndex;
    }
    if (i >= 0) return i;
    final open = pageItems.indexWhere((it) => !isDone(it.status));
    return open < 0 ? 0 : open;
  }

  Future<void> requestPage() async {
    final b = backend, l = list;
    if (b == null || l == null) return;
    l.loading = true;
    l.error = null;
    _set();
    final (filter, page, extra, around) = (l.filter, l.page, l.extra, l.around);
    final (p, fromCache, err) = await b.page(l.batch.id, filter, page, extra, around);
    // Stale answer for a page we already left.
    if (list != l || l.filter != filter || l.page != page || l.extra != extra || l.around != around) return;
    if (around != null) {
      // The server picked the page that holds the image.
      l.around = null;
      if (p != null && !fromCache && p.page > 0) l.page = p.page;
    }
    l.loading = false;
    l.fromCache = fromCache;
    l.data = p;
    l.error = p == null ? err : null;
    l.cached = {for (final i in p?.results ?? <ImageListItem>[]) if (b.store.isCached(i.id)) i.id};
    _set();

    final after = _afterPage;
    _afterPage = null;
    if (annotating) {
      final n = pageItems.length;
      if (n == 0) {
        // Nothing left on this page (for example a filter emptied it). Close annotate.
        navKey.currentState?.maybePop();
        return;
      }
      switch (after) {
        case OpenFirst():
          openIndex(0);
        case OpenLast():
          openIndex(n - 1);
        case OpenAt(:final index):
          openIndex(index.clamp(0, n - 1));
        case OpenId(:final id, :final fallback):
          var i = pageItems.indexWhere((it) => it.id == id);
          if (i < 0 && pageItems.first.id < id && id < pageItems.last.id) {
            i = pageItems.indexWhere((it) => it.id > id);
          }
          openIndex(i < 0 ? fallback.clamp(0, n - 1) : i);
        case OpenFirstNew(:final seen):
          final i = pageItems.indexWhere((it) => !seen.contains(it.id));
          openIndex(i < 0 ? 0 : i);
        case null:
          break;
      }
    }
  }

  List<ImageListItem> get pageItems => list?.data?.results ?? const [];
  int get batchId => list?.batch.id ?? 0;
  List<ClassLabel> get classes => list?.classes ?? const [];

  // -------------------------------------------------------------------------
  // Annotate: loading images
  // -------------------------------------------------------------------------

  void _resetAnnotate({bool keepClipboard = false}) {
    _autosave?.cancel();
    final old = image;
    image = null;
    _clearAI();
    if (old != null) _disposeLater(old);
    for (final m in _mem.values) {
      m.image?.dispose();
    }
    _mem.clear();
    _inflight.clear();
    imageId = null;
    detail = null;
    boxes = [];
    _undo.clear();
    _redo.clear();
    if (!keepClipboard) clipboard = [];
    selected = null;
    dirty = false;
    imageLoading = false;
    imageError = null;
  }

  /// Free a GPU image once the slide-out animation that still shows it has finished.
  void _disposeLater(ui.Image img) => Timer(const Duration(milliseconds: 900), img.dispose);

  /// Start annotating at index [i] of the current page. The caller pushes the annotate screen.
  void enterAnnotate(int i) {
    annotating = true;
    imageId = null;
    openIndex(i);
  }

  /// Direction of the last image change: +1 next, -1 previous. Drives the image slide.
  int imageDirection = 1;

  /// Switch to the image at [i] on the current page. Saves the current one first.
  void openIndex(int i) {
    final items = pageItems;
    if (i < 0 || i >= items.length) return;
    final id = items[i].id;
    if (imageId == id && !imageLoading) {
      index = i;
      _set();
      return;
    }
    saveCurrent(withTime: true);
    imageDirection = i >= index ? 1 : -1;
    index = i;
    imageId = id;
    _clearAI();
    // Remember where the user is, for "Continue".
    final l = list;
    if (l != null) {
      l.lastImage = id;
      backend?.store.saveLastImage(l.batch.id, id, l.page);
    }
    imageError = null;
    imageErrorOffline = false;
    selected = null;
    _autosave?.cancel();

    final pre = _mem.remove(id);
    if (pre != null && pre.image != null && pre.detail != null) {
      _apply(pre.detail!, pre.image!);
    } else {
      pre?.image?.dispose();
      imageLoading = true;
      final old = image;
      image = null;
      if (old != null) _disposeLater(old);
      detail = null;
      boxes = [];
      _load(id, current: true);
    }
    _prefetchAround(i);
    // Keep only nearby images in memory. Each one can be many megabytes.
    final keep = {for (var k = (i - 2).clamp(0, items.length); k < (i + 3).clamp(0, items.length); k++) items[k].id};
    _mem.removeWhere((k, v) {
      if (keep.contains(k)) return false;
      v.image?.dispose();
      return true;
    });
    _set();
  }

  void _prefetchAround(int i) {
    final items = pageItems;
    for (final j in [i + 1, i - 1, i + 2]) {
      if (j >= 0 && j < items.length) {
        final id = items[j].id;
        if (!_mem.containsKey(id)) _load(id, current: false);
      }
    }
  }

  Future<void> _load(int id, {required bool current}) async {
    final b = backend;
    if (b == null || !_inflight.add(id)) return;
    final bid = batchId;
    final r = await b.loadImage(id, bid);
    _inflight.remove(id);
    if (b != backend) {
      r.image?.dispose();
      return;
    }
    if (imageId == id && annotating) {
      if (r.detail != null && r.image != null) {
        _apply(r.detail!, r.image!);
      } else {
        imageLoading = false;
        imageError = r.error ?? 'Could not load this image.';
        imageErrorOffline = r.offline;
        if (r.detail != null) {
          detail = r.detail;
          boxes = r.detail!.annotations.map((a) => a.copy()).toList();
        }
        r.image?.dispose();
      }
      _set();
    } else if (r.detail != null && r.image != null && annotating) {
      _mem[id]?.image?.dispose();
      _mem[id] = r;
    } else {
      r.image?.dispose();
    }
  }

  void retryImage() {
    final id = imageId;
    if (id == null) return;
    imageError = null;
    imageLoading = true;
    _set();
    _load(id, current: true);
  }

  void _apply(ImageDetail d, ui.Image img) {
    final old = image;
    image = img;
    if (old != null && old != img) _disposeLater(old);
    boxes = d.annotations.map((a) => a.copy()).toList();
    _undo.clear();
    _redo.clear();
    dirty = false;
    modifiedSinceOpen = false;
    imageLoading = false;
    selected = null;
    imageSeq++;
    _activeSecs = 0;
    _lastActivity = DateTime.now();

    final l = list;
    if (d.classLabels.isNotEmpty && l != null) {
      final c = [...d.classLabels]..sort((a, b) => a.classId.compareTo(b.classId));
      if (!_sameClasses(c, l.classes)) l.classes = c;
    }
    // Same as the webapp: opening an untouched image marks it "being annotated".
    if (d.status == 'inferred') {
      backend?.outbox.pushStatus(d.id, batchId, 'being_annotated');
      backend?.kickSync();
      d.status = 'being_annotated';
      _updateRow(d.id, (r) => r.status = 'being_annotated');
    }
    detail = d;
    _clearAI();
    unawaited(loadAI());
  }

  bool _sameClasses(List<ClassLabel> a, List<ClassLabel> b) {
    if (a.length != b.length) return false;
    for (var i = 0; i < a.length; i++) {
      if (a[i] != b[i]) return false;
    }
    return true;
  }

  void _updateRow(int id, void Function(ImageListItem) f) {
    final r = list?.data?.results.where((r) => r.id == id).firstOrNull;
    if (r != null) f(r);
  }

  void _onSynced(int id, ImageDetail? d) {
    // The open image's next save builds on what the server has now.
    if (d != null && imageId == id && detail != null && d.boxesHash != null) detail!.boxesHash = d.boxesHash;
    // A saved change can make the AI admin's colours stale. Ask again.
    if (d != null && imageId == id && ai != null) unawaited(loadAI());
    // Update the row with the server's view, unless newer local edits are waiting.
    if (d == null || (backend?.outbox.hasPending(id) ?? false)) return;
    _updateRow(id, (r) {
      r.status = d.status;
      r.verificationStatus = d.verificationStatus;
      r.annotationCount = d.annotations.length;
      r.annotatedByName = d.annotatedByName;
      if (d.isClassification) r.classId = d.classId;
    });
    if (list != null) list!.cached.add(id);
    _set();
  }

  // -------------------------------------------------------------------------
  // Annotate: editing
  // -------------------------------------------------------------------------

  void _trackActivity() {
    final now = DateTime.now();
    final last = _lastActivity;
    if (last != null) {
      final e = now.difference(last).inMilliseconds / 1000.0;
      if (e < _idleCutoffSecs) _activeSecs += e;
    }
    _lastActivity = now;
  }

  /// Call before every change to the boxes.
  void pushUndo() {
    _undo.add(boxes.map((b) => b.copy()).toList());
    if (_undo.length > _undoLimit) _undo.removeAt(0);
    _redo.clear();
  }

  /// Call after every change to the boxes.
  void markChanged() {
    dirty = true;
    modifiedSinceOpen = true;
    _trackActivity();
    if (cfg.autoSave) _scheduleAutosave();
    _set();
  }

  void _scheduleAutosave() {
    _autosave?.cancel();
    _autosave = Timer(_autosaveDelay, () {
      if (canvasBusy) {
        _scheduleAutosave();
      } else if (saveCurrent(withTime: false)) {
        _set();
      }
    });
  }

  bool get canUndo => _undo.isNotEmpty;
  bool get canRedo => _redo.isNotEmpty;

  void undo() {
    if (_undo.isEmpty) return showHint('Nothing to undo');
    _redo.add(boxes);
    boxes = _undo.removeLast();
    selected = null;
    markChanged();
    showHint('Undone');
  }

  void redo() {
    if (_redo.isEmpty) return showHint('Nothing to redo');
    _undo.add(boxes);
    boxes = _redo.removeLast();
    selected = null;
    markChanged();
    showHint('Redone');
  }

  void select(int? i) {
    if (selected == i) return;
    selected = i;
    if (i != null) HapticFeedback.selectionClick();
    _set();
  }

  /// [r] is a normalised rect (0-1). Adds a box of class [ci].
  void addBox(Rect r, int ci) {
    if (ci < 0 || ci >= classes.length) return;
    final c = classes[ci];
    pushUndo();
    boxes = [
      ...boxes,
      Annotation(
        classLabel: c.id,
        classId: c.classId,
        className: c.name,
        classColor: c.color,
        xCenter: r.center.dx,
        yCenter: r.center.dy,
        width: r.width,
        height: r.height,
      ),
    ];
    selected = boxes.length - 1;
    currentClass = ci;
    HapticFeedback.lightImpact();
    markChanged();
  }

  /// Tap on a class chip. With a box selected it relabels the box. Either way it
  /// becomes the class for new boxes.
  void pickClass(int ci) {
    currentClass = ci;
    final s = selected;
    if (s != null) {
      setBoxClass(s, ci);
    } else {
      HapticFeedback.selectionClick();
      _set();
    }
  }

  void setBoxClass(int idx, int ci) {
    if (ci < 0 || ci >= classes.length || idx < 0 || idx >= boxes.length) return;
    final c = classes[ci];
    if (boxes[idx].classLabel == c.id) return;
    pushUndo();
    final b = boxes[idx].copy()
      ..classLabel = c.id
      ..classId = c.classId
      ..className = c.name
      ..classColor = c.color
      // A relabelled box is a new judgement. Old QA flags no longer apply.
      ..qualityStatus = '';
    boxes = [...boxes]..[idx] = b;
    HapticFeedback.selectionClick();
    markChanged();
  }

  void deleteSelected() {
    final i = selected;
    if (i == null || i >= boxes.length) return;
    pushUndo();
    boxes = [...boxes]..removeAt(i);
    selected = null;
    HapticFeedback.mediumImpact();
    markChanged();
    showHint('Box deleted');
  }

  void clearAll() {
    if (boxes.isEmpty) return;
    pushUndo();
    boxes = [];
    selected = null;
    markChanged();
    showHint('All boxes removed. Undo brings them back.');
  }

  /// Copy the selected box, or all boxes when none is selected.
  void copyBoxes() {
    final s = selected;
    if (s != null && s < boxes.length) {
      clipboard = [boxes[s].copy()];
      showHint('Copied 1 box (${boxes[s].className})');
    } else if (boxes.isNotEmpty) {
      clipboard = boxes.map((b) => b.copy()).toList();
      showHint('Copied ${boxes.length} ${boxes.length == 1 ? 'box' : 'boxes'}');
    } else {
      showHint('No boxes to copy');
    }
  }

  /// Paste replaces the current boxes, like the desktop app.
  void pasteBoxes() {
    if (clipboard.isEmpty) return showHint('Nothing copied yet');
    final valid = {for (final c in classes) c.id};
    final pasted = clipboard.where((b) => valid.isEmpty || valid.contains(b.classLabel)).map((b) => b.copy()).toList();
    if (pasted.isEmpty) return showHint('The copied boxes use classes that are not in this batch');
    pushUndo();
    boxes = pasted;
    selected = null;
    markChanged();
    showHint('Pasted ${pasted.length} ${pasted.length == 1 ? 'box' : 'boxes'}');
  }

  void toggleBoxes() {
    boxesVisible = !boxesVisible;
    if (!boxesVisible) selected = null;
    _set();
  }

  void toggleLabels() {
    labelsVisible = !labelsVisible;
    _set();
  }

  /// Save the current image to the local outbox. The sync loop sends it.
  /// [withTime] is true for manual save and navigation, false for auto save.
  bool saveCurrent({required bool withTime}) {
    final id = imageId, d = detail, b = backend;
    if (id == null || d == null || b == null || imageLoading) return false;
    // A classified image has no boxes to save. Its class is saved by [classify].
    if (d.isClassification) return false;
    final wasDone = isDone(d.status);
    _trackActivity();
    final sendTime = withTime && _activeSecs > 0.5;
    // Save when there are edits, or to report time spent on an image edited earlier.
    if (!(dirty || (sendTime && modifiedSinceOpen))) return false;
    // The backend only accepts "annotated" or "being_annotated" here, and keeps "verified" as is.
    b.outbox.pushSave(id, batchId, boxes.map((a) => a.toSave()).toList(), 'annotated', sendTime ? _activeSecs : 0,
        baseHash: d.boxesHash);
    b.kickSync();
    if (sendTime) {
      _activeSecs = 0;
      modifiedSinceOpen = false;
    }
    dirty = false;
    _autosave?.cancel();
    savedAt = DateTime.now();

    if (d.status != 'verified' && d.status != 'skipped') d.status = 'annotated';
    d.annotations = boxes.map((a) => a.copy()).toList();
    final n = boxes.length;
    _updateRow(id, (r) {
      if (r.status != 'verified' && r.status != 'skipped') r.status = 'annotated';
      r.annotationCount = n;
    });
    final l = list;
    if (!wasDone && l != null) l.completed = (l.completed + 1).clamp(0, l.total);
    return true;
  }

  /// True when the open image belongs to a classification batch: one class, no boxes.
  bool get isClassification => detail?.isClassification ?? list?.batch.isClassification ?? false;

  /// Classification: set the class of the open image, or clear it with null.
  /// It goes through the outbox like a box save, so it also works offline.
  bool classify(int? classId) {
    final id = imageId, d = detail, b = backend;
    if (id == null || d == null || b == null || imageLoading) return false;
    final wasDone = isDone(d.status);
    _trackActivity();
    b.outbox.pushClassify(id, batchId, classId, _activeSecs > 0.5 ? _activeSecs : 0);
    b.kickSync();
    _activeSecs = 0;
    savedAt = DateTime.now();
    d.classId = classId;
    d.status = statusAfterClassify(d.status, classId != null);
    _updateRow(id, (r) {
      r.classId = classId;
      r.status = d.status;
    });
    final l = list;
    final nowDone = isDone(d.status);
    if (l != null && wasDone != nowDone) l.completed = (l.completed + (nowDone ? 1 : -1)).clamp(0, l.total);
    HapticFeedback.selectionClick();
    _set();
    return true;
  }

  /// Classification: a tap on class [ci] of [classes]. Sets it and opens the next image.
  void classifyAndNext(int ci) {
    if (ci < 0 || ci >= classes.length) return;
    if (!classify(classes[ci].classId)) return;
    if (hasNext) {
      nextImage();
    } else {
      showHint('Saved. This is the last image.');
    }
  }

  /// Manual save. Always marks the image as annotated, even with no edits, so an
  /// annotator can confirm that the model's boxes are right.
  void manualSave() {
    if (detail == null || imageLoading) return;
    dirty = true;
    if (saveCurrent(withTime: true)) {
      HapticFeedback.mediumImpact();
      showHint(online ? 'Saved' : 'Saved on this phone. It will sync when the server is back.');
    }
  }

  void rectify() {
    final id = imageId;
    if (id == null) return;
    saveCurrent(withTime: true);
    backend?.outbox.pushRectify(id, batchId);
    backend?.kickSync();
    detail?.verificationStatus = 'rectified';
    _updateRow(id, (r) => r.verificationStatus = 'rectified');
    showHint('Marked as fixed');
  }

  // -------------------------------------------------------------------------
  // Reviewer actions (admins). These need the server, so they do not go through the outbox.
  // -------------------------------------------------------------------------

  /// Save the open image and wait (up to 8 s) until the outbox has sent it, so a review
  /// action never lands before the boxes it is about.
  Future<void> _flushCurrent() async {
    saveCurrent(withTime: true);
    final id = imageId, b = backend;
    if (id == null || b == null) return;
    b.kickSync();
    for (var i = 0; i < 80 && b.outbox.hasPending(id); i++) {
      await Future.delayed(const Duration(milliseconds: 100));
    }
    if (b.outbox.hasPending(id)) throw const NetworkError('the boxes for this image are not sent yet');
    if (b.outbox.conflictFor(id) != null) {
      throw const HttpError(409, 'someone else changed the boxes. Solve the merge conflict first');
    }
  }

  // -------------------------------------------------------------------------
  // AI admin results on the open image. Admins see them on every checked image,
  // annotators only on images the AI admin sent back to them. Online only: without the
  // server the screen works as before, just without the colours.
  // -------------------------------------------------------------------------

  AIOverlay? ai;
  bool aiVisible = true;
  bool aiBusy = false;
  int _aiSeq = 0;

  /// True when the boxes are coloured by the AI admin's results. Only while the boxes are
  /// the ones it checked: after an edit the colours would point at the wrong boxes.
  bool get aiColours => aiVisible && (ai?.current ?? false) && !dirty && !modifiedSinceOpen && conflict == null;

  /// The AI result of a box on the canvas, or null.
  AIBox? aiBoxOf(Annotation a) => aiColours ? ai!.boxById(a.id) : null;

  /// The AI result of the selected box, or null.
  AIBox? get aiSelected {
    final s = selected;
    return s == null || s >= boxes.length ? null : aiBoxOf(boxes[s]);
  }

  void toggleAIColours() {
    aiVisible = !aiVisible;
    _set();
  }

  Future<void> loadAI() async {
    final id = imageId, b = backend;
    if (id == null || b == null || !b.online || isClassification) return;
    final seq = ++_aiSeq;
    try {
      final o = await b.run((a) => a.aiOverlay(id));
      // An answer for another image is never shown on this one.
      if (seq != _aiSeq || imageId != id) return;
      ai = o.isEmpty ? null : o;
      _set();
    } catch (_) {
      // The colours are an extra. The screen works without them.
    }
  }

  void _clearAI() {
    _aiSeq++;
    ai = null;
    aiBusy = false;
  }

  /// Accept, ignore or take back a result: the same actions as on the AI Verification
  /// page. [changesBoxes]: the server's boxes change, so they are loaded again.
  Future<bool> aiAct(Map<String, dynamic> body, {bool changesBoxes = false}) async {
    final o = ai, id = imageId;
    if (o?.decision == null || id == null || aiBusy) return false;
    if (changesBoxes && (dirty || (backend?.outbox.hasPending(id) ?? false))) {
      showToast('Save your changes first. Then you can apply or take back fixes.', error: true);
      return false;
    }
    aiBusy = true;
    _set();
    try {
      await req((a) => a.aiAct(o!.decision!, body));
      if (changesBoxes) await _reloadBoxes(id);
      await loadAI();
      HapticFeedback.mediumImpact();
      return true;
    } catch (e) {
      showToast(errText(e), error: true);
      return false;
    } finally {
      aiBusy = false;
      _set();
    }
  }

  /// The server changed the boxes of the open image (an AI fix was applied or taken back).
  Future<void> _reloadBoxes(int id) async {
    final fresh = await req((a) => a.imageDetail(id));
    if (imageId != id) return;
    unawaited(backend?.store.saveImageDetail(fresh));
    final d = detail;
    if (d != null) {
      d
        ..annotations = fresh.annotations
        ..boxesHash = fresh.boxesHash
        ..status = fresh.status
        ..verificationStatus = fresh.verificationStatus
        ..flagReason = fresh.flagReason
        ..aiStatus = fresh.aiStatus;
    }
    // The undo history is about boxes that no longer exist on the server. An AI change
    // is taken back with "Take back" or "Revert", so the server keeps track of it.
    _undo.clear();
    _redo.clear();
    boxes = fresh.annotations.map((a) => a.copy()).toList();
    selected = null;
    _updateRow(id, (r) {
      r.annotationCount = fresh.annotations.length;
      r.status = fresh.status;
      r.verificationStatus = fresh.verificationStatus;
    });
  }

  /// An annotator says the AI admin is wrong about a box or a fix.
  Future<bool> aiTicket({int? box, int? fix, required String reason}) async {
    final id = imageId;
    if (id == null || reason.trim().isEmpty) return false;
    aiBusy = true;
    _set();
    try {
      await req((a) => a.aiTicket(id, box: box, fix: fix, reason: reason.trim()));
      await loadAI();
      showHint('Ticket sent. A data admin will look at it.');
      return true;
    } catch (e) {
      showToast(errText(e), error: true);
      return false;
    } finally {
      aiBusy = false;
      _set();
    }
  }

  // -------------------------------------------------------------------------
  // Merge conflict: a save was refused because someone else changed the boxes.
  // -------------------------------------------------------------------------

  /// The conflict of the open image, or null.
  ConflictItem? get conflict {
    final id = imageId;
    return id == null ? null : backend?.outbox.conflictFor(id);
  }

  int get conflictCount => backend?.outbox.conflicts.length ?? 0;
  bool hasConflict(int imageId) => backend?.outbox.conflictFor(imageId) != null;

  /// My boxes of the open image's conflict, ready to draw.
  List<Annotation> conflictMine(ConflictItem c) => annotationsFromSave(c.mine.boxes, c.server.classLabels);

  /// The user's answer. "mine": send my boxes again, over the server's. "theirs": take the
  /// server's boxes and forget mine. "both": put both sets on the image, to clean up and save.
  void resolveConflict(String choice) {
    final c = conflict, b = backend, d = detail;
    if (c == null || b == null || d == null) return;
    final server = c.server;
    final id = d.id;
    b.outbox.dropConflict(id);
    d.boxesHash = server.boxesHash;
    switch (choice) {
      case 'theirs':
        b.outbox.dropSave(id);
        boxes = server.annotations.map((a) => a.copy()).toList();
        d.annotations = boxes.map((a) => a.copy()).toList();
        dirty = false;
        selected = null;
        showHint('Took the server\'s boxes');
      case 'both':
        pushUndo();
        boxes = [...server.annotations.map((a) => a.copy()), ...conflictMine(c)];
        selected = null;
        dirty = true;
        modifiedSinceOpen = true;
        showHint('Both versions are on the image. Delete the doubles, then save.');
      default:
        // A newer save made after the conflict already holds the latest edits.
        final waiting = b.outbox.pendingSave(id);
        if (waiting != null) {
          b.outbox.rebase(id, server.boxesHash);
        } else {
          b.outbox.pushSave(id, d.batch == 0 ? batchId : d.batch, c.mine.boxes, c.mine.status, c.mine.timeSpent,
              baseHash: server.boxesHash);
          boxes = conflictMine(c);
        }
        b.kickSync();
        showHint('Your boxes are sent again');
    }
    _set();
  }

  void _applyReview(ImageDetail d) {
    final cur = detail;
    if (cur == null || cur.id != d.id) return;
    cur
      ..status = d.status
      ..verificationStatus = d.verificationStatus
      ..flagReason = d.flagReason
      ..flaggedByName = d.flaggedByName
      ..verifiedByName = d.verifiedByName;
    _updateRow(d.id, (r) {
      r.status = d.status;
      r.verificationStatus = d.verificationStatus;
      r.flagReason = d.flagReason;
    });
    _set();
  }

  /// Mark the open image as verified. Returns true on success.
  Future<bool> verify() async {
    final id = imageId;
    if (id == null) return false;
    try {
      await _flushCurrent();
      final d = await req((a) => a.post('/images/$id/verify/'));
      _applyReview(ImageDetail.fromJson((d as Map).cast<String, dynamic>()));
      HapticFeedback.mediumImpact();
      showHint('Verified');
      return true;
    } catch (e) {
      showToast(errText(e), error: true);
      return false;
    }
  }

  /// Verify, then go to the next image on this page that is annotated and not verified.
  Future<void> verifyAndNext() async {
    if (!await verify()) return;
    final items = pageItems;
    for (var k = 1; k <= items.length; k++) {
      final j = (index + k) % items.length;
      if (items[j].status == 'annotated' && items[j].verificationStatus != 'verified') {
        openIndex(j);
        return;
      }
    }
    showHint('Every annotated image on this page is verified');
  }

  /// Skip the open image: there is nothing to annotate in it. It leaves the work lists of
  /// the annotators and the reviewers. Then go to the next image.
  Future<void> skipAndNext() async {
    final id = imageId;
    if (id == null) return;
    try {
      await _flushCurrent();
      final d = await req((a) => a.post('/images/$id/skip/'));
      _applyReview(ImageDetail.fromJson((d as Map).cast<String, dynamic>()));
      HapticFeedback.mediumImpact();
      showHint('Skipped');
      nextImage();
    } catch (e) {
      showToast(errText(e), error: true);
    }
  }

  /// Undo a skip. The image goes back into the work lists.
  Future<void> unskip() async {
    final id = imageId;
    if (id == null) return;
    try {
      final d = await req((a) => a.post('/images/$id/unskip/'));
      _applyReview(ImageDetail.fromJson((d as Map).cast<String, dynamic>()));
      showHint('Back in the work lists');
    } catch (e) {
      showToast(errText(e), error: true);
    }
  }

  /// Flag the open image with a reason the annotator will see.
  Future<void> flag(String reason) async {
    final id = imageId;
    if (id == null) return;
    try {
      await _flushCurrent();
      final d = await req((a) => a.post('/images/$id/flag/', {'reason': reason}));
      _applyReview(ImageDetail.fromJson((d as Map).cast<String, dynamic>()));
      showHint('Flagged. The annotator will see your note.');
    } catch (e) {
      showToast(errText(e), error: true);
    }
  }

  /// Move the open image to Trash and open the next one.
  Future<void> deleteImage() async {
    final id = imageId;
    if (id == null) return;
    try {
      await req((a) => a.delete('/images/$id/'));
    } catch (e) {
      showToast(errText(e), error: true);
      return;
    }
    // Forget unsent edits for it: the image is gone.
    dirty = false;
    _autosave?.cancel();
    list?.data?.results.removeWhere((r) => r.id == id);
    final n = pageItems.length;
    showToast('Image moved to Trash');
    if (n == 0) {
      navKey.currentState?.maybePop();
      return;
    }
    imageId = null;
    openIndex(index.clamp(0, n - 1));
  }

  bool get hasNext => index + 1 < pageItems.length || (list?.data?.hasNext ?? false);
  bool get hasPrev => index > 0 || (list?.page ?? 1) > 1;

  void nextImage() {
    final n = pageItems.length;
    if (index + 1 < n) {
      openIndex(index + 1);
    } else if (list?.data?.hasNext ?? false) {
      saveCurrent(withTime: true);
      imageDirection = 1;
      // With a status filter, finished images drop out of the server's list, so the next
      // images are now on this same page number. Reload it instead of skipping ahead.
      // The same happens without a filter when an image was skipped.
      final f = list!.filter;
      final shifted = pageItems.any((i) => f != null ? i.status != f : i.status == 'skipped');
      if (shifted) {
        _afterPage = OpenFirstNew({for (final i in pageItems) i.id});
      } else {
        list!.page += 1;
        _afterPage = const OpenFirst();
      }
      _showLoadingForPageChange();
      requestPage();
    } else {
      showHint('This is the last image');
    }
  }

  void prevImage() {
    if (index > 0) {
      openIndex(index - 1);
    } else if ((list?.page ?? 1) > 1) {
      saveCurrent(withTime: true);
      imageDirection = -1;
      list!.page -= 1;
      _afterPage = const OpenLast();
      _showLoadingForPageChange();
      requestPage();
    } else {
      showHint('This is the first image');
    }
  }

  void _showLoadingForPageChange() {
    imageLoading = true;
    final old = image;
    image = null;
    if (old != null) _disposeLater(old);
    imageId = null;
    detail = null;
    boxes = [];
    _set();
  }

  /// Called when the annotate screen is popped.
  void leaveAnnotate() {
    if (!annotating) return;
    saveCurrent(withTime: true);
    _resetAnnotate(keepClipboard: true);
    annotating = false;
    _set();
    // Opened straight from Batch Detail: there is no list screen to go back to.
    if (list?.fromDetail ?? false) {
      list = null;
      _set();
      return;
    }
    // Statuses changed while annotating. Reload so the list (and any filter) is correct.
    if (list != null) requestPage();
  }
}
