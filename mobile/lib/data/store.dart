// Everything that lives on the phone: config, saved session, cached server data,
// cached image files, and the offline outbox (changes waiting to be sent).
//
// Layout inside the app's private support folder:
//   config.json
//   data/<server>/u<user_id>/
//       my_work.json
//       batches/<batch_id>.json
//       pages/b<batch>_<filter>_p<page>.json
//       images/<image_id>.json     (image detail with boxes)
//       images/<image_id>.img      (raw image file)
//       outbox.json                (unsynced changes)
//       failed.json                (changes the server rejected)

import 'dart:convert';
import 'dart:io';

import 'package:path_provider/path_provider.dart';

import 'models.dart';

const int pageSize = 100;

/// Set at build time: flutter build apk --dart-define=DRISHTI_SERVER=http://10.0.0.5:8000/api
const String defaultServer = String.fromEnvironment('DRISHTI_SERVER', defaultValue: 'http://192.168.1.10:8000/api');

int nowSecs() => DateTime.now().millisecondsSinceEpoch ~/ 1000;

late Directory _root;

Future<void> initStorage() async {
  _root = await getApplicationSupportDirectory();
}

/// Write to a temp file and rename, so a crash never leaves a half written file.
void _writeAtomicSync(File f, List<int> bytes) {
  f.parent.createSync(recursive: true);
  final tmp = File('${f.path}.tmp');
  tmp.writeAsBytesSync(bytes, flush: true);
  tmp.renameSync(f.path);
}

Future<void> _writeAtomic(File f, List<int> bytes) async {
  await f.parent.create(recursive: true);
  final tmp = File('${f.path}.${DateTime.now().microsecondsSinceEpoch}.tmp');
  await tmp.writeAsBytes(bytes, flush: true);
  await tmp.rename(f.path);
}

dynamic _readJsonSync(File f) {
  try {
    return jsonDecode(f.readAsStringSync());
  } catch (_) {
    return null;
  }
}

Future<dynamic> _readJson(File f) async {
  try {
    return jsonDecode(await f.readAsString());
  } catch (_) {
    return null;
  }
}

Map<String, dynamic>? _asMap(dynamic v) => v is Map ? v.cast<String, dynamic>() : null;

// ---------------------------------------------------------------------------
// Config + session
// ---------------------------------------------------------------------------

class Config {
  String serverUrl;
  String lastUsername;
  bool autoSave;

  /// "system", "light" or "dark".
  String theme;

  /// The app's colour: "wallpaper" (Material You) or a key of [themeAccents].
  String accent;

  /// Show new bell messages as phone notifications.
  bool phoneNotes;

  /// Android's notification permission was asked once already. It is not asked again.
  bool askedNotes;

  /// Per account key: the newest bell message already seen, so it never shows twice.
  Map<String, int> seenNote;

  /// The account in use now.
  Session? session;

  /// Every account signed in on this phone, in the order they were added. Includes
  /// [session]. Switching accounts only changes [session]; nothing is sent to the server.
  List<Session> accounts;

  Config({
    this.serverUrl = defaultServer,
    this.lastUsername = '',
    this.autoSave = true,
    this.theme = 'system',
    this.accent = 'wallpaper',
    this.phoneNotes = true,
    this.askedNotes = false,
    Map<String, int>? seenNote,
    this.session,
    List<Session>? accounts,
  })  : accounts = accounts ?? [],
        seenNote = seenNote ?? {};

  static File get _file => File('${_root.path}/config.json');

  static Config load() {
    final j = _asMap(_readJsonSync(_file));
    if (j == null) return Config();
    final s = _asMap(j['session']);
    final session = s == null ? null : Session.fromJson(s);
    final accounts = [
      for (final a in (j['accounts'] is List ? j['accounts'] as List : const []))
        if (_asMap(a) case final m?) Session.fromJson(m),
    ];
    // Config files from before multiple accounts only have the one session.
    if (session != null && !accounts.any((a) => a.key == session.key)) accounts.add(session);
    return Config(
      serverUrl: (j['server_url'] as String?) ?? defaultServer,
      lastUsername: (j['last_username'] as String?) ?? '',
      autoSave: (j['auto_save'] as bool?) ?? true,
      theme: (j['theme'] as String?) ?? 'system',
      accent: (j['accent'] as String?) ?? 'wallpaper',
      phoneNotes: (j['phone_notes'] as bool?) ?? true,
      askedNotes: (j['asked_notes'] as bool?) ?? false,
      seenNote: {
        for (final e in (_asMap(j['seen_note']) ?? const {}).entries)
          if (e.value is num) e.key: (e.value as num).toInt(),
      },
      session: session,
      accounts: accounts,
    );
  }

  /// Add the account, or replace the saved copy of it (new token or address).
  void putAccount(Session s) {
    final i = accounts.indexWhere((a) => a.key == s.key);
    if (i < 0) {
      accounts.add(s);
    } else {
      accounts[i] = s;
    }
  }

  /// The app folder is private to this app on Android, so the token is safe here.
  void save() => _writeAtomicSync(
        _file,
        utf8.encode(jsonEncode({
          'server_url': serverUrl,
          'last_username': lastUsername,
          'auto_save': autoSave,
          'theme': theme,
          'accent': accent,
          'phone_notes': phoneNotes,
          'asked_notes': askedNotes,
          'seen_note': seenNote,
          'session': session?.toJson(),
          'accounts': [for (final a in accounts) a.toJson()],
        })),
      );
}

// ---------------------------------------------------------------------------
// Per user data store
// ---------------------------------------------------------------------------

String _sanitize(String s) => s.replaceAll(RegExp(r'[^A-Za-z0-9.\-]'), '_');

class Store {
  final Directory root;

  Store(String server, int userId) : root = Directory('${_root.path}/data/${_sanitize(server)}/u$userId') {
    for (final sub in ['images', 'pages', 'batches']) {
      Directory('${root.path}/$sub').createSync(recursive: true);
    }
  }

  File _f(String rel) => File('${root.path}/$rel');

  // ----- my work -----
  // ----- where the user stopped -----

  /// The image the user had open last in a batch, and the list page it was on, or null.
  /// The page is only a fallback for offline use. Online, the server finds the page.
  (int image, int page)? lastImage(int batch) {
    final v = _asMap(_readJsonSync(_f('last_images.json')))?['$batch'];
    return v is List && v.length == 2 && v[0] is int && v[1] is int ? (v[0] as int, v[1] as int) : null;
  }

  void saveLastImage(int batch, int image, int page) {
    final all = _asMap(_readJsonSync(_f('last_images.json'))) ?? <String, dynamic>{};
    final old = all['$batch'];
    if (old is List && old.length == 2 && old[0] == image && old[1] == page) return;
    all['$batch'] = [image, page];
    _writeAtomicSync(_f('last_images.json'), utf8.encode(jsonEncode(all)));
  }

  Future<void> saveMyWork(MyWork w) => _writeAtomic(_f('my_work.json'), utf8.encode(jsonEncode(w.toJson())));
  Future<MyWork?> loadMyWork() async {
    final j = _asMap(await _readJson(_f('my_work.json')));
    return j == null ? null : MyWork.fromJson(j);
  }

  // ----- batch detail -----
  Future<void> saveBatch(BatchDetail b) =>
      _writeAtomic(_f('batches/${b.id}.json'), utf8.encode(jsonEncode(b.toJson())));
  Future<BatchDetail?> loadBatch(int id) async {
    final j = _asMap(await _readJson(_f('batches/$id.json')));
    return j == null ? null : BatchDetail.fromJson(j);
  }

  // ----- image list pages -----
  File _pageFile(int batch, String? filter, int page) => _f('pages/b${batch}_${filter ?? 'all'}_p$page.json');

  Future<void> savePage(int batch, String? filter, int page, ImagePage p) =>
      _writeAtomic(_pageFile(batch, filter, page), utf8.encode(jsonEncode(p.toJson())));

  Future<ImagePage?> loadPage(int batch, String? filter, int page) async {
    final j = _asMap(await _readJson(_pageFile(batch, filter, page)));
    return j == null ? null : ImagePage.fromJson(j);
  }

  Future<List<ImageListItem>?> _allCachedItems(int batch) async {
    final first = await loadPage(batch, null, 1);
    if (first == null) return null;
    final pages = ((first.totalCount + pageSize - 1) ~/ pageSize).clamp(1, 1 << 20);
    final all = [...first.results];
    for (var p = 2; p <= pages; p++) {
      final pg = await loadPage(batch, null, p);
      if (pg != null) all.addAll(pg.results);
    }
    return all;
  }

  /// Offline fallback when a filtered page was never fetched: build it from cached "all" pages.
  Future<ImagePage?> buildPageOffline(int batch, String? filter, int page) async {
    var all = await _allCachedItems(batch);
    if (all == null) return null;
    if (filter != null) all = all.where((i) => i.status == filter).toList();
    final start = (page - 1) * pageSize;
    return ImagePage(
      results: all.skip(start).take(pageSize).toList(),
      totalCount: all.length,
      page: page,
      pageSize: pageSize,
      hasNext: start + pageSize < all.length,
      hasPrevious: page > 1,
    );
  }

  Future<int> countCached(int batch) async {
    final all = await _allCachedItems(batch);
    if (all == null) return 0;
    return all.where((i) => isCached(i.id)).length;
  }

  // ----- image detail + bytes -----
  Future<void> saveImageDetail(ImageDetail d) =>
      _writeAtomic(_f('images/${d.id}.json'), utf8.encode(jsonEncode(d.toJson())));
  Future<ImageDetail?> loadImageDetail(int id) async {
    final j = _asMap(await _readJson(_f('images/$id.json')));
    return j == null ? null : ImageDetail.fromJson(j);
  }

  File imageFile(int id) => _f('images/$id.img');
  bool hasImageFile(int id) => imageFile(id).existsSync();
  Future<void> saveImageBytes(int id, List<int> bytes) => _writeAtomic(imageFile(id), bytes);

  /// Fully usable offline means we have both the detail JSON and the image file.
  bool isCached(int id) => hasImageFile(id) && _f('images/$id.json').existsSync();

  /// Delete cached server data and image files. Keeps the outbox and the failed list.
  Future<void> clearCache() async {
    for (final sub in ['images', 'pages', 'batches', 'views']) {
      final d = Directory('${root.path}/$sub');
      if (await d.exists()) await d.delete(recursive: true);
      await d.create(recursive: true);
    }
    final w = _f('my_work.json');
    if (await w.exists()) await w.delete();
  }

  Future<int> cacheSize() async {
    var n = 0;
    try {
      await for (final e in Directory('${root.path}/images').list()) {
        if (e is File) n += await e.length();
      }
    } catch (_) {}
    return n;
  }

  // ----- last copy of any admin view (batches, users, models...) for offline reading -----
  File _viewFile(String key) => _f('views/${_sanitize(key)}.json');
  Future<void> saveView(String key, dynamic data) => _writeAtomic(_viewFile(key), utf8.encode(jsonEncode(data)));
  Future<dynamic> loadView(String key) => _readJson(_viewFile(key));

  File get outboxFile => _f('outbox.json');
  File get failedFile => _f('failed.json');
  File get conflictsFile => _f('conflicts.json');
}

// ---------------------------------------------------------------------------
// Outbox: local changes waiting to reach the server
// ---------------------------------------------------------------------------

enum OutboxKind { save, setStatus, rectify, classify }

class OutboxItem {
  final int imageId, batchId, createdAt;
  OutboxKind kind;
  List<SaveBox> boxes;
  String status;
  double timeSpent;

  /// For [OutboxKind.classify]: the class to set. Null clears the class.
  int? classId;

  /// For [OutboxKind.save]: the fingerprint of the server's boxes these edits started from.
  /// Null for saves made before this existed: the server then does not check.
  String? baseHash;

  /// Bumped every time the item is merged with a newer change. The sync loop only
  /// removes an item if the rev did not change while it was being sent.
  int rev;

  OutboxItem({
    required this.imageId,
    required this.batchId,
    required this.kind,
    this.boxes = const [],
    this.status = '',
    this.timeSpent = 0,
    this.classId,
    this.baseHash,
    required this.createdAt,
    required this.rev,
  });

  factory OutboxItem.fromJson(Map<String, dynamic> j) => OutboxItem(
        imageId: j['image_id'] as int,
        batchId: j['batch_id'] as int,
        kind: OutboxKind.values.byName(j['kind'] as String),
        boxes: ((j['boxes'] as List?) ?? const [])
            .map((b) => SaveBox.fromJson((b as Map).cast<String, dynamic>()))
            .toList(),
        status: (j['status'] as String?) ?? '',
        timeSpent: ((j['time_spent'] as num?) ?? 0).toDouble(),
        classId: (j['class_id'] as num?)?.toInt(),
        baseHash: j['base_hash'] as String?,
        createdAt: (j['created_at'] as int?) ?? 0,
        rev: (j['rev'] as int?) ?? 0,
      );

  Map<String, dynamic> toJson() => {
        'image_id': imageId,
        'batch_id': batchId,
        'kind': kind.name,
        'boxes': boxes.map((b) => b.toJson()).toList(),
        'status': status,
        'time_spent': timeSpent,
        if (classId != null) 'class_id': classId,
        'base_hash': ?baseHash,
        'created_at': createdAt,
        'rev': rev,
      };
}

/// A save the server refused because someone else changed the boxes meanwhile. Both
/// versions are kept until the user picks one (Merge Conflict on the annotate screen).
class ConflictItem {
  final OutboxItem mine;
  final ImageDetail server;
  final int at;
  const ConflictItem(this.mine, this.server, this.at);

  factory ConflictItem.fromJson(Map<String, dynamic> j) => ConflictItem(
      OutboxItem.fromJson((j['mine'] as Map).cast<String, dynamic>()),
      ImageDetail.fromJson((j['server'] as Map).cast<String, dynamic>()),
      j['at'] as int);
  Map<String, dynamic> toJson() => {'mine': mine.toJson(), 'server': server.toJson(), 'at': at};
}

class FailedItem {
  final OutboxItem item;
  final String error;
  final int at;
  const FailedItem(this.item, this.error, this.at);

  factory FailedItem.fromJson(Map<String, dynamic> j) =>
      FailedItem(OutboxItem.fromJson((j['item'] as Map).cast<String, dynamic>()), j['error'] as String, j['at'] as int);
  Map<String, dynamic> toJson() => {'item': item.toJson(), 'error': error, 'at': at};
}

/// Dart runs on one thread, so plain synchronous methods are enough to keep this consistent.
/// Every change is written to disk before the method returns.
class Outbox {
  final Store store;
  final List<OutboxItem> items;
  final List<FailedItem> failed;
  final List<ConflictItem> conflicts;
  int _nextRev;

  Outbox._(this.store, this.items, this.failed, this.conflicts)
      : _nextRev = items.fold<int>(0, (m, i) => i.rev > m ? i.rev : m) + 1;

  factory Outbox.open(Store store) {
    List<T> read<T>(File f, T Function(Map<String, dynamic>) from) {
      final v = _readJsonSync(f);
      if (v is! List) return [];
      return v.whereType<Map>().map((m) => from(m.cast<String, dynamic>())).toList();
    }

    return Outbox._(store, read(store.outboxFile, OutboxItem.fromJson), read(store.failedFile, FailedItem.fromJson),
        read(store.conflictsFile, ConflictItem.fromJson));
  }

  void _persist() => _writeAtomicSync(store.outboxFile, utf8.encode(jsonEncode(items.map((i) => i.toJson()).toList())));
  void _persistFailed() =>
      _writeAtomicSync(store.failedFile, utf8.encode(jsonEncode(failed.map((i) => i.toJson()).toList())));
  void _persistConflicts() =>
      _writeAtomicSync(store.conflictsFile, utf8.encode(jsonEncode(conflicts.map((i) => i.toJson()).toList())));

  int _bump() => ++_nextRev;

  /// [baseHash]: the fingerprint of the server's boxes the edits started from. A save that
  /// is still waiting keeps the fingerprint it started with: the newer edits build on it.
  void pushSave(int imageId, int batchId, List<SaveBox> boxes, String status, double timeSpent, {String? baseHash}) {
    final rev = _bump();
    // A queued "being_annotated" status is pointless once a save exists.
    items.removeWhere((i) => i.imageId == imageId && i.kind == OutboxKind.setStatus && i.status == 'being_annotated');
    final existing = items.where((i) => i.imageId == imageId && i.kind == OutboxKind.save).firstOrNull;
    if (existing != null) {
      existing.boxes = boxes;
      existing.status = status;
      existing.timeSpent += timeSpent;
      existing.rev = rev;
    } else {
      items.add(OutboxItem(
        imageId: imageId,
        batchId: batchId,
        kind: OutboxKind.save,
        boxes: boxes,
        status: status,
        timeSpent: timeSpent,
        baseHash: baseHash,
        createdAt: nowSecs(),
        rev: rev,
      ));
    }
    _persist();
  }

  /// After a save reached the server: a newer save of the same image that is still waiting
  /// now builds on what the server has, so it gets the server's new fingerprint.
  void rebase(int imageId, String? hash) {
    if (hash == null) return;
    final next = pendingSave(imageId);
    if (next == null || next.baseHash == hash) return;
    next.baseHash = hash;
    _persist();
  }

  /// The server refused the save because its boxes changed. The save leaves the queue and
  /// waits, with the server's version, until the user picks one.
  void conflict(int imageId, int rev, ImageDetail server) {
    final idx = items.indexWhere((i) => i.imageId == imageId && i.rev == rev);
    if (idx < 0) return;
    conflicts.removeWhere((c) => c.mine.imageId == imageId);
    conflicts.add(ConflictItem(items.removeAt(idx), server, nowSecs()));
    _persist();
    _persistConflicts();
  }

  /// Forget a waiting save of an image (the user took the server's boxes instead).
  void dropSave(int imageId) {
    final before = items.length;
    items.removeWhere((i) => i.imageId == imageId && i.kind == OutboxKind.save);
    if (items.length != before) _persist();
  }

  ConflictItem? conflictFor(int imageId) => conflicts.where((c) => c.mine.imageId == imageId).firstOrNull;

  /// The user picked a version. The conflict is gone; the caller saves again if needed.
  void dropConflict(int imageId) {
    final before = conflicts.length;
    conflicts.removeWhere((c) => c.mine.imageId == imageId);
    if (conflicts.length != before) _persistConflicts();
  }

  /// Classification: set the class of an image (null clears it). A newer choice for the
  /// same image replaces the one still waiting.
  void pushClassify(int imageId, int batchId, int? classId, double timeSpent) {
    final rev = _bump();
    items.removeWhere((i) => i.imageId == imageId && i.kind == OutboxKind.setStatus && i.status == 'being_annotated');
    final existing = items.where((i) => i.imageId == imageId && i.kind == OutboxKind.classify).firstOrNull;
    if (existing != null) {
      existing.classId = classId;
      existing.timeSpent += timeSpent;
      existing.rev = rev;
    } else {
      items.add(OutboxItem(
        imageId: imageId,
        batchId: batchId,
        kind: OutboxKind.classify,
        classId: classId,
        timeSpent: timeSpent,
        createdAt: nowSecs(),
        rev: rev,
      ));
    }
    _persist();
  }

  /// Latest unsynced class choice for an image.
  OutboxItem? pendingClassify(int imageId) =>
      items.where((i) => i.imageId == imageId && i.kind == OutboxKind.classify).firstOrNull;

  void pushStatus(int imageId, int batchId, String status) {
    if (items.any((i) => i.imageId == imageId && (i.kind == OutboxKind.save || i.kind == OutboxKind.classify))) return;
    if (items.any((i) => i.imageId == imageId && i.kind == OutboxKind.setStatus && i.status == status)) return;
    items.add(OutboxItem(
        imageId: imageId, batchId: batchId, kind: OutboxKind.setStatus, status: status, createdAt: nowSecs(), rev: _bump()));
    _persist();
  }

  void pushRectify(int imageId, int batchId) {
    if (items.any((i) => i.imageId == imageId && i.kind == OutboxKind.rectify)) return;
    items.add(OutboxItem(imageId: imageId, batchId: batchId, kind: OutboxKind.rectify, createdAt: nowSecs(), rev: _bump()));
    _persist();
  }

  OutboxItem? get front => items.firstOrNull;

  /// Remove the item after a successful send, unless it was updated meanwhile.
  void complete(int imageId, int rev) {
    final before = items.length;
    items.removeWhere((i) => i.imageId == imageId && i.rev == rev);
    if (items.length != before) _persist();
  }

  /// The server rejected the item for good (400, 403, 404). Keep a record so work is never lost silently.
  void fail(int imageId, int rev, String error) {
    final idx = items.indexWhere((i) => i.imageId == imageId && i.rev == rev);
    if (idx < 0) return;
    failed.add(FailedItem(items.removeAt(idx), error, nowSecs()));
    _persist();
    _persistFailed();
  }

  void clearFailed() {
    failed.clear();
    _persistFailed();
  }

  /// Latest unsynced save for an image. Local edits always win over server data.
  OutboxItem? pendingSave(int imageId) =>
      items.where((i) => i.imageId == imageId && i.kind == OutboxKind.save).firstOrNull;

  bool hasPending(int imageId) => items.any((i) => i.imageId == imageId);
  bool pendingRectify(int imageId) => items.any((i) => i.imageId == imageId && i.kind == OutboxKind.rectify);
}
