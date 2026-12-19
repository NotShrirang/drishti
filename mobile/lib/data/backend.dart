// One logged-in session: API client, disk store, outbox, and the sync loop that sends
// the outbox to the server. Port of desktop/src/worker.rs.

import 'dart:async';
import 'dart:io';
import 'dart:math' as math;
import 'dart:typed_data';
import 'dart:ui' as ui;

import 'api.dart';
import 'models.dart';
import 'store.dart';

/// Largest image side we decode. Bigger images are scaled down while decoding.
/// Boxes are 0-1 fractions, so this does not change them.
const int maxImageSide = 3072;

const String offlineMiss = 'This image is not on this phone and the server is not reachable. '
    'It will load by itself when the network is back.';

class ImageLoad {
  final ImageDetail? detail;
  final ui.Image? image;
  final String? error;

  /// True when the image failed only because we are offline. The app retries those.
  final bool offline;
  const ImageLoad({this.detail, this.image, this.error, this.offline = false});
}

class DownloadProgress {
  final int done, total, failed;
  final bool finished;
  final String? error;
  const DownloadProgress(this.done, this.total, this.failed, {this.finished = false, this.error});
}

class Backend {
  Api api;
  final Store store;
  final Outbox outbox;

  bool online = true;

  /// Set when the server answered 401. Sync pauses until the user logs in again.
  bool authFailed = false;
  bool _stopped = false;
  Completer<void>? _kick;
  final Set<int> _cancelDownloads = {};

  /// Called whenever online state or the outbox changes, so the UI can redraw.
  void Function() onChanged = () {};
  void Function(int imageId, ImageDetail? detail) onSynced = (_, _) {};
  void Function(int imageId, String error) onRejected = (_, _) {};

  /// A save was refused because someone else changed the boxes. See [Outbox.conflicts].
  void Function(int imageId) onConflict = (_) {};
  void Function() onUnauthorized = () {};

  Backend._(this.api, this.store, this.outbox) {
    _syncLoop();
  }

  factory Backend(Session s) {
    final store = Store(s.storeKey, s.user.id);
    return Backend._(Api(s.server, token: s.token), store, Outbox.open(store));
  }

  /// Point at a new server address, keeping the token, the cache and the outbox.
  void setServer(String server) {
    api = Api(server, token: api.token);
    online = true;
    kickSync();
    onChanged();
  }

  void shutdown() {
    _stopped = true;
    _cancelDownloads.add(-1);
    kickSync();
  }

  void setToken(String token) {
    api = api.withToken(token);
    authFailed = false;
    kickSync();
  }

  /// Wake the sync loop right away (after a local save, or when the app comes back to the front).
  void kickSync() {
    final k = _kick;
    if (k != null && !k.isCompleted) k.complete();
  }

  /// Update the online flag from the result of a request.
  void _note(Object? error) {
    final was = online;
    if (error == null) {
      online = true;
    } else if (error is NetworkError) {
      online = false;
    } else if (error is UnauthorizedError) {
      online = true;
      if (!authFailed) {
        authFailed = true;
        onUnauthorized();
      }
    } else {
      online = true;
    }
    if (was != online) onChanged();
  }

  /// Run any API call with the same online and expired-login handling as the sync loop.
  Future<T> run<T>(Future<T> Function(Api) f) => _call(f);

  Future<T> _call<T>(Future<T> Function(Api) f) async {
    try {
      final r = await f(api);
      _note(null);
      return r;
    } catch (e) {
      _note(e);
      rethrow;
    }
  }

  // -------------------------------------------------------------------------
  // Loaders. Each one falls back to the disk cache when the server is not reachable.
  // -------------------------------------------------------------------------

  Future<(MyWork?, bool fromCache, String? error)> myWork() async {
    try {
      final w = await _call((a) => a.myWork());
      unawaited(store.saveMyWork(w));
      return (w, false, null);
    } catch (e) {
      final c = await store.loadMyWork();
      return (c, c != null, c == null ? '$e' : null);
    }
  }

  Future<BatchDetail?> batch(int id) async {
    try {
      final b = await _call((a) => a.batchDetail(id));
      unawaited(store.saveBatch(b));
      return b;
    } catch (_) {
      return store.loadBatch(id);
    }
  }

  /// [around]: ask the server for the page that holds this image. [page] is then only the
  /// fallback for offline use. The page that came back is in the result's `page`.
  Future<(ImagePage?, bool fromCache, String? error)> page(int batchId, String? filter, int page,
      [Map<String, String> extra = const {}, int? around]) async {
    if (extra.isNotEmpty) {
      // Filtered views from Batch Detail: cache under their own key, never mixed with "all".
      final key = [filter ?? 'all', for (final e in extra.entries) '${e.key}-${e.value}'].join('_');
      try {
        final p = await _call((a) => a.batchImages(batchId, page, pageSize, filter, extra, around));
        if (around != null && p.page > 0) page = p.page;
        unawaited(store.savePage(batchId, key, page, p));
        await _freshenRows(p.results, useDetails: false);
        return (p, false, null);
      } catch (e) {
        final c = await store.loadPage(batchId, key, page);
        if (c != null) await _freshenRows(c.results);
        return (c, c != null, c == null ? '$e' : null);
      }
    }
    try {
      final p = await _call((a) => a.batchImages(batchId, page, pageSize, filter, null, around));
      if (around != null && p.page > 0) page = p.page;
      unawaited(store.savePage(batchId, filter, page, p));
      // The server list is current, except for changes this phone has not sent yet.
      await _freshenRows(p.results, useDetails: false);
      return (p, false, null);
    } catch (e) {
      final c = await store.loadPage(batchId, filter, page) ?? await store.buildPageOffline(batchId, filter, page);
      if (c != null) await _freshenRows(c.results);
      return (c, c != null, c == null ? '$e' : null);
    }
  }

  /// A saved list can be older than work done since. Bring each row up to date from
  /// the image details on the phone, then from changes still waiting to send.
  Future<void> _freshenRows(List<ImageListItem> rows, {bool useDetails = true}) async {
    for (final r in rows) {
      final d = useDetails ? await store.loadImageDetail(r.id) : null;
      if (d != null) {
        r.status = d.status;
        r.verificationStatus = d.verificationStatus;
        r.annotationCount = d.annotations.length;
        if (d.isClassification) r.classId = d.classId;
      }
      for (final it in outbox.items.where((i) => i.imageId == r.id)) {
        switch (it.kind) {
          case OutboxKind.classify:
            r.classId = it.classId;
            r.status = statusAfterClassify(r.status, it.classId != null);
          case OutboxKind.save:
            if (r.status != 'verified' && r.status != 'skipped') r.status = it.status;
            r.annotationCount = it.boxes.length;
          case OutboxKind.setStatus:
            if (!isDone(r.status)) r.status = it.status;
          case OutboxKind.rectify:
            r.verificationStatus = 'rectified';
        }
      }
    }
  }

  /// Get the detail (fresh if possible, else cached), apply unsynced local edits,
  /// then get the image file (cache first) and decode it.
  Future<ImageLoad> loadImage(int imageId, int batchId) async {
    String? presigned;
    ImageDetail? detail;
    if (online || !store.isCached(imageId)) {
      try {
        final fresh = await _call((a) => a.imageDetail(imageId));
        presigned = fresh.imageUrl;
        unawaited(store.saveImageDetail(fresh));
        detail = fresh;
      } catch (e) {
        detail = await store.loadImageDetail(imageId);
        if (detail == null) {
          return ImageLoad(error: e is NetworkError ? offlineMiss : '$e', offline: e is NetworkError);
        }
      }
    } else {
      detail = await store.loadImageDetail(imageId);
    }
    if (detail != null) {
      if (detail.batch == 0) detail.batch = batchId;
      _applyLocalEdits(detail);
    }

    List<int> bytes;
    final f = store.imageFile(imageId);
    if (await f.exists()) {
      bytes = await f.readAsBytes();
    } else {
      try {
        bytes = await _call((a) => a.imageBytes(imageId, presigned));
        unawaited(store.saveImageBytes(imageId, bytes));
      } catch (e) {
        if (e is NetworkError) return ImageLoad(detail: detail, error: offlineMiss, offline: true);
        return ImageLoad(detail: detail, error: 'Image file not available: $e');
      }
    }
    try {
      return ImageLoad(detail: detail, image: await decodeImage(Uint8List.fromList(bytes)));
    } catch (e) {
      // A broken cache file should not block the image forever.
      try {
        await f.delete();
      } catch (_) {}
      return ImageLoad(detail: detail, error: 'Cannot open this image file ($e)');
    }
  }

  /// Unsynced saves and rectify actions in the outbox are newer than anything the server has.
  void _applyLocalEdits(ImageDetail d) {
    final s = outbox.pendingSave(d.id);
    if (s != null) {
      d.annotations = annotationsFromSave(s.boxes, d.classLabels);
      if (d.status != 'verified' && d.status != 'skipped') d.status = s.status;
    }
    final c = outbox.pendingClassify(d.id);
    if (c != null) {
      d.classId = c.classId;
      d.status = statusAfterClassify(d.status, c.classId != null);
    }
    if (outbox.pendingRectify(d.id)) d.verificationStatus = 'rectified';
  }

  // -------------------------------------------------------------------------
  // Download a whole batch for offline use
  // -------------------------------------------------------------------------

  void cancelDownload(int batchId) => _cancelDownloads.add(batchId);

  Stream<DownloadProgress> downloadBatch(int batchId) async* {
    _cancelDownloads.remove(batchId);
    bool cancelled() => _cancelDownloads.contains(batchId) || _cancelDownloads.contains(-1);
    try {
      await store.saveBatch(await _call((a) => a.batchDetail(batchId)));
      // 1. Every list page, so the list works offline.
      final ids = <int>[];
      var page = 1;
      while (true) {
        if (cancelled()) {
          yield DownloadProgress(0, 0, 0, finished: true, error: 'Download stopped');
          return;
        }
        final p = await _call((a) => a.batchImages(batchId, page, pageSize, null));
        await store.savePage(batchId, null, page, p);
        ids.addAll(p.results.map((i) => i.id));
        if (!p.hasNext) break;
        page++;
      }
      // 2. Detail and image file for every image we do not have yet.
      var done = 0, failed = 0;
      final sw = Stopwatch()..start();
      yield DownloadProgress(0, ids.length, 0);
      for (final id in ids) {
        if (cancelled()) {
          yield DownloadProgress(done, ids.length, failed, finished: true, error: 'Download stopped');
          return;
        }
        if (!store.isCached(id)) {
          try {
            final d = await _call((a) => a.imageDetail(id));
            await store.saveImageDetail(d);
            if (!store.hasImageFile(id)) {
              await store.saveImageBytes(id, await _call((a) => a.imageBytes(id, d.imageUrl)));
            }
          } catch (e) {
            failed++;
            if (e is NetworkError) {
              yield DownloadProgress(done, ids.length, failed, finished: true, error: 'Network lost');
              return;
            }
          }
        }
        done++;
        if (sw.elapsedMilliseconds > 250) {
          sw.reset();
          yield DownloadProgress(done, ids.length, failed);
        }
      }
      yield DownloadProgress(done, ids.length, failed, finished: true);
    } catch (e) {
      yield DownloadProgress(0, 0, 0, finished: true, error: e is NetworkError ? 'Server not reachable' : '$e');
    }
  }

  // -------------------------------------------------------------------------
  // Sync loop: sends the outbox oldest first, with growing waits while the server is down.
  // -------------------------------------------------------------------------

  Future<void> _sleep(Duration d) async {
    final k = Completer<void>();
    _kick = k;
    await Future.any([k.future, Future.delayed(d)]);
    _kick = null;
  }

  Future<void> _syncLoop() async {
    var backoff = const Duration(seconds: 3);
    const maxBackoff = Duration(seconds: 30);
    while (!_stopped) {
      final item = authFailed ? null : outbox.front;
      Duration wait;
      if (item != null) {
        try {
          final ImageDetail d = await _call((a) => switch (item.kind) {
                OutboxKind.save =>
                  a.saveAnnotations(item.imageId, item.boxes, item.status, item.timeSpent, baseHash: item.baseHash),
                OutboxKind.setStatus => a.updateStatus(item.imageId, item.status),
                OutboxKind.rectify => a.rectify(item.imageId),
                OutboxKind.classify => a.classify(item.imageId, item.classId, item.timeSpent),
              });
          backoff = const Duration(seconds: 3);
          outbox.complete(item.imageId, item.rev);
          // A newer save of this image, made while this one was on its way, builds on it.
          outbox.rebase(item.imageId, d.boxesHash);
          // Keep the cache in step with the server, but only if no newer edit is waiting.
          if (!outbox.hasPending(item.imageId)) unawaited(store.saveImageDetail(d));
          onSynced(item.imageId, d);
          onChanged();
          wait = Duration.zero;
        } on ConflictError catch (e) {
          // Someone else changed the boxes. Keep both versions until the user picks one.
          outbox.conflict(item.imageId, item.rev, e.server);
          unawaited(store.saveImageDetail(e.server));
          onConflict(item.imageId);
          onChanged();
          wait = Duration.zero;
        } on UnauthorizedError {
          wait = const Duration(seconds: 30);
        } on HttpError catch (e) {
          if (e.code >= 400 && e.code < 500) {
            // 400 bad data, 403 image reassigned, 404 image deleted. Retrying will never work.
            final err = '${e.code}: ${e.message}';
            outbox.fail(item.imageId, item.rev, err);
            onRejected(item.imageId, err);
            onChanged();
            wait = Duration.zero;
          } else {
            wait = backoff;
            backoff = _min(backoff * 2, maxBackoff);
          }
        } catch (_) {
          // Network or parse trouble: try again later.
          wait = backoff;
          backoff = _min(backoff * 2, maxBackoff);
        }
      } else if (!online && !authFailed) {
        // Nothing to send but we think we are offline. Check now and then so the status comes back.
        try {
          await _call((a) => a.me());
          backoff = const Duration(seconds: 3);
          onChanged();
          continue;
        } catch (_) {
          wait = const Duration(seconds: 8);
        }
      } else {
        wait = const Duration(seconds: 60);
      }
      if (wait > Duration.zero && !_stopped) await _sleep(wait);
    }
  }
}

Duration _min(Duration a, Duration b) => a < b ? a : b;

/// Decode off the UI thread, scaled down so the longest side is at most [maxImageSide].
Future<ui.Image> decodeImage(Uint8List bytes) async {
  final buf = await ui.ImmutableBuffer.fromUint8List(bytes);
  final desc = await ui.ImageDescriptor.encoded(buf);
  final w = desc.width, h = desc.height;
  final s = math.min(1.0, maxImageSide / math.max(w, h));
  final codec = await desc.instantiateCodec(
    targetWidth: s < 1 ? (w * s).round() : null,
    targetHeight: s < 1 ? (h * s).round() : null,
  );
  final frame = await codec.getNextFrame();
  codec.dispose();
  desc.dispose();
  buf.dispose();
  return frame.image;
}

/// Human friendly byte size.
String formatBytes(int n) {
  if (n < 1024) return '$n B';
  if (n < 1024 * 1024) return '${(n / 1024).toStringAsFixed(0)} KB';
  if (n < 1024 * 1024 * 1024) return '${(n / 1024 / 1024).toStringAsFixed(1)} MB';
  return '${(n / 1024 / 1024 / 1024).toStringAsFixed(2)} GB';
}

/// Login runs before a Backend exists, because the store depends on the user id.
Future<Session> signIn(String server, String username, String password) async {
  final api = Api(server);
  try {
    final (token, user) = await api.login(username, password);
    return Session(server: api.base, token: token, user: user);
  } on NetworkError {
    throw 'Cannot reach the server at ${api.base}. Check the server address, or your network.';
  } on HttpError catch (e) {
    throw e.message;
  } on SocketException {
    throw 'Cannot reach the server at ${api.base}.';
  }
}

enum ServerCheck { sameUser, otherUser, unreachable, notDrishti }

/// Check a new address with the current login before switching to it.
Future<(ServerCheck, String)> checkServer(String server, String token, int userId) async {
  final api = Api(server, token: token);
  try {
    final me = await api.me();
    return (me.id == userId ? ServerCheck.sameUser : ServerCheck.otherUser, api.base);
  } on NetworkError {
    return (ServerCheck.unreachable, api.base);
  } on UnauthorizedError {
    return (ServerCheck.otherUser, api.base);
  } catch (_) {
    return (ServerCheck.notDrishti, api.base);
  }
}
