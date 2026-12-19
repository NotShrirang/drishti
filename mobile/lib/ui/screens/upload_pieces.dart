// Upload of big files in pieces, like the web app (frontend/src/services/upload.js).
// See backend/core/uploads.py for the server side:
//
//   POST   /uploads/              {"filename", "size"}  ->  {"id", "received", "piece_size"}
//   GET    /uploads/<id>/         {"received"}  (where to go on after an error)
//   PUT    /uploads/<id>/?offset=N  the raw bytes that start at byte N
//   DELETE /uploads/<id>/         cancel and remove the part on the server
//
// Why pieces: a proxy in front of the server stops big requests (Cloudflare at 100 MB),
// and a lost connection on mobile data would restart one big request from zero.
// - A piece that fails is sent again after a short wait that grows up to 30 seconds.
//   Before that the server is asked which byte it has.
// - "413 too large" halves the piece size, down to 1 MB.
// - The file is read from disk piece by piece, so a big video does not fill the memory.
//
// The PUT sends raw bytes. api.dart has no call for that, so this file sends it itself,
// with the same login token the app uses for every other call.

import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:math' as math;

import 'package:http/http.dart' as http;

import '../../app_state.dart';
import '../../data/api.dart';

const _mb = 1024 * 1024;
const _smallestPiece = 1 * _mb;
// Phones are on slower links than desktops. Smaller pieces lose less on a failure.
const _phonePiece = 8 * _mb;
const _maxTries = 10;

/// Progress of an upload: bytes sent of all files, and how many files are done.
class UploadProgress {
  final int sent, total, filesDone, filesTotal;
  final double bytesPerSecond;
  final bool retrying;
  const UploadProgress(this.sent, this.total, this.filesDone, this.filesTotal, this.bytesPerSecond, this.retrying);
  double get part => total == 0 ? 0 : (sent / total).clamp(0, 1);
}

/// Thrown when the user stopped the upload.
class UploadCancelled implements Exception {
  @override
  String toString() => 'Upload stopped';
}

/// Holds one run of uploads. [cancel] stops it and removes what reached the server.
class PieceUploader {
  final AppState app;
  final void Function(UploadProgress p)? onProgress;
  PieceUploader(this.app, {this.onProgress});

  final _client = http.Client();
  bool _cancelled = false;
  bool get cancelled => _cancelled;
  final List<String> _ids = [];

  // Speed over the last few seconds.
  final List<(DateTime, int)> _samples = [];
  DateTime _lastReport = DateTime.fromMillisecondsSinceEpoch(0);

  void cancel() {
    _cancelled = true;
    _client.close(); // breaks a piece that is on its way
    discard(List.of(_ids));
  }

  /// Remove uploads that will not be used (the batch call after them failed).
  void discard(List<String> ids) {
    for (final id in ids) {
      app.req((a) => a.delete('/uploads/$id/')).catchError((_) {});
    }
  }

  /// Upload [paths] one after the other. Returns their upload ids in the same order.
  /// On failure, the files already on the server are removed.
  Future<List<String>> uploadAll(List<String> paths) async {
    final sizes = [for (final p in paths) await File(p).length()];
    final total = sizes.fold<int>(0, (s, n) => s + n);
    var before = 0;
    try {
      for (var i = 0; i < paths.length; i++) {
        final id = await _one(paths[i], sizes[i], (sent, retrying) => _report(before + sent, total, i, paths.length, retrying));
        before += sizes[i];
        _report(before, total, i + 1, paths.length, false, force: true);
        _ids.add(id);
      }
      return List.of(_ids);
    } catch (e) {
      discard(List.of(_ids));
      _ids.clear();
      if (_cancelled) throw UploadCancelled();
      rethrow;
    } finally {
      _client.close();
    }
  }

  void _report(int sent, int total, int done, int files, bool retrying, {bool force = false}) {
    final now = DateTime.now();
    if (!force && now.difference(_lastReport).inMilliseconds < 200) return;
    _lastReport = now;
    _samples.add((now, sent));
    while (_samples.length > 2 && now.difference(_samples.first.$1).inSeconds > 8) {
      _samples.removeAt(0);
    }
    final secs = now.difference(_samples.first.$1).inMilliseconds / 1000;
    final speed = secs > 0.5 ? (sent - _samples.first.$2) / secs : 0.0;
    onProgress?.call(UploadProgress(sent, total, done, files, speed, retrying));
  }

  /// One file. [report] gets the bytes of this file that reached the server.
  Future<String> _one(String path, int size, void Function(int sent, bool retrying) report) async {
    final name = path.split(Platform.pathSeparator).last;
    final started = J.of(await app.req((a) => a.post('/uploads/', {'filename': name, 'size': size})));
    final id = started.s('id');
    var piece = math.min(started.i('piece_size') == 0 ? 32 * _mb : started.i('piece_size'), _phonePiece);
    var sent = 0, tries = 0;
    final file = File(path);
    try {
      while (sent < size) {
        if (_cancelled) throw UploadCancelled();
        final end = math.min(sent + piece, size);
        try {
          sent = await _put(id, file, sent, end, (n) => report(n, false));
          tries = 0;
          report(sent, false);
        } on _PieceError catch (e) {
          if (_cancelled) throw UploadCancelled();
          if (e.code == 413 && piece > _smallestPiece) {
            piece = math.max(_smallestPiece, piece ~/ 2);
            continue;
          }
          if (e.code == 409 && e.received != null) {
            sent = e.received!;
            continue;
          }
          // These do not get better by trying again.
          if (e.code == 401 || e.code == 403 || e.code == 404) {
            throw e.asApiError();
          }
          tries++;
          if (tries > _maxTries) throw e.asApiError();
          report(sent, true);
          await Future<void>.delayed(Duration(milliseconds: math.min(30000, 1000 * (1 << (tries - 1)))));
          if (_cancelled) throw UploadCancelled();
          final was = sent;
          try {
            sent = J.of(await app.req((a) => a.get('/uploads/$id/'))).i('received');
          } on HttpError catch (he) {
            if (he.code == 404) rethrow;
          } on NetworkError {
            // Still not reachable. The loop tries the piece again.
          }
          // The same piece failed 3 times and not one byte arrived. A proxy that cuts big
          // requests looks like this. Smaller pieces also do better on a weak signal.
          if (tries >= 3 && sent == was && piece > _smallestPiece) piece = math.max(_smallestPiece, piece ~/ 2);
        }
      }
      return id;
    } catch (_) {
      // Do not leave a half file on the server.
      app.req((a) => a.delete('/uploads/$id/')).catchError((_) {});
      rethrow;
    }
  }

  /// Send bytes [start] to [end] of [file]. Returns the bytes the server has now.
  Future<int> _put(String id, File file, int start, int end, void Function(int sent) onBytes) async {
    final api = app.api;
    if (api == null) throw const _PieceError(0, 'signed out');
    final req = http.StreamedRequest('PUT', Uri.parse('${api.base}/uploads/$id/').replace(queryParameters: {'offset': '$start'}))
      ..headers.addAll({
        'Accept': 'application/json',
        'Content-Type': 'application/octet-stream',
        if (api.token != null) 'Authorization': 'Bearer ${api.token}',
      })
      ..contentLength = end - start;
    var n = start;
    // The bytes go out while they are read from disk.
    unawaited(file.openRead(start, end).forEach((chunk) {
      req.sink.add(chunk);
      n += chunk.length;
      onBytes(n);
    }).then((_) => req.sink.close(), onError: (Object e) {
      req.sink.addError(e);
      req.sink.close();
    }));
    final http.Response r;
    try {
      r = await http.Response.fromStream(await _client.send(req)).timeout(const Duration(minutes: 10));
    } on SocketException catch (e) {
      throw _PieceError(0, e.message);
    } on TimeoutException {
      throw const _PieceError(0, 'timed out');
    } on http.ClientException catch (e) {
      throw _PieceError(0, e.message);
    } on HandshakeException catch (e) {
      throw _PieceError(0, e.message);
    }
    dynamic body;
    try {
      body = jsonDecode(utf8.decode(r.bodyBytes));
    } catch (_) {}
    final j = J.of(body);
    if (r.statusCode >= 400) {
      throw _PieceError(r.statusCode, j.s('error'), received: j.has('received') ? j.i('received') : null);
    }
    return j.i('received');
  }
}

/// POST a form body to a batch endpoint, with a longer wait than api.dart's form call
/// (10 seconds). Taking many finished uploads can take the server a while.
Future<dynamic> postForm(AppState app, String path, Map<String, String> fields) async {
  final api = app.api;
  if (api == null) throw const NetworkError('signed out');
  final req = http.MultipartRequest('POST', Uri.parse('${api.base}$path'))
    ..headers.addAll({
      'Accept': 'application/json',
      'X-Drishti-Features': 'classification',
      if (api.token != null) 'Authorization': 'Bearer ${api.token}',
    })
    ..fields.addAll(fields);
  final client = http.Client();
  final http.Response r;
  try {
    r = await http.Response.fromStream(await client.send(req)).timeout(const Duration(minutes: 3));
  } on SocketException catch (e) {
    throw NetworkError(e.message);
  } on TimeoutException {
    throw const NetworkError('timed out');
  } on http.ClientException catch (e) {
    throw NetworkError(e.message);
  } on HandshakeException catch (e) {
    throw NetworkError(e.message);
  } finally {
    client.close();
  }
  dynamic body;
  try {
    body = jsonDecode(utf8.decode(r.bodyBytes));
  } catch (_) {}
  if (r.statusCode >= 400) {
    final j = J.of(body);
    final msg = j.ns('error') ?? j.ns('detail') ?? (body is Map && body.isNotEmpty ? '${body.values.first}' : '');
    throw _PieceError(r.statusCode, msg).asApiError();
  }
  return body;
}

class _PieceError implements Exception {
  final int code; // 0: no answer from the server
  final String message;
  final int? received;
  const _PieceError(this.code, this.message, {this.received});

  ApiError asApiError() => switch (code) {
        0 => NetworkError(message),
        401 => UnauthorizedError(message),
        _ => HttpError(code, message.isEmpty ? 'The upload failed.' : message),
      };
}

/// "about 3 min" for the time left.
String timeLeft(UploadProgress p) {
  if (p.bytesPerSecond <= 0) return '';
  final s = (p.total - p.sent) / p.bytesPerSecond;
  if (s < 60) return 'less than a minute left';
  final m = (s / 60).round();
  if (m < 60) return 'about $m min left';
  return 'about ${m ~/ 60} h ${m % 60} min left';
}
