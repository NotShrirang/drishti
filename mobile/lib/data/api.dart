// Thin HTTP client for the Drishti backend. Only annotator endpoints are used.

import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:http/http.dart' as http;

import 'models.dart';

sealed class ApiError implements Exception {
  final String message;
  const ApiError(this.message);
}

/// Server could not be reached (DNS, refused, timeout, TLS). Treated as "offline".
class NetworkError extends ApiError {
  const NetworkError(super.message);
  @override
  String toString() => 'Server not reachable ($message)';
}

/// Token missing, expired or invalid. The user must log in again.
class UnauthorizedError extends ApiError {
  const UnauthorizedError(super.message);
  @override
  String toString() => 'Session expired. Log in again.';
}

class HttpError extends ApiError {
  final int code;
  const HttpError(this.code, super.message);
  @override
  String toString() => 'Server error $code: $message';
}

/// 409 on a save: someone else changed the boxes since this phone got them. [server] is
/// the image as the server has it now.
class ConflictError extends ApiError {
  final ImageDetail server;
  const ConflictError(this.server, super.message);
  @override
  String toString() => 'Changed by someone else: $message';
}

class ParseError extends ApiError {
  const ParseError(super.message);
  @override
  String toString() => 'Bad response from server: $message';
}

/// "10.0.0.5:8000" becomes "http://10.0.0.5:8000/api".
String normalizeBaseUrl(String input) {
  var s = input.trim();
  while (s.endsWith('/')) {
    s = s.substring(0, s.length - 1);
  }
  if (s.isEmpty) return s;
  if (!s.startsWith('http://') && !s.startsWith('https://')) s = 'http://$s';
  if (!s.endsWith('/api')) s = '$s/api';
  return s;
}

class Api {
  final String base;
  final String? token;
  final http.Client _client;

  Api(String base, {this.token, http.Client? client})
      : base = normalizeBaseUrl(base),
        _client = client ?? http.Client();

  Api withToken(String t) => Api(base, token: t, client: _client);

  Map<String, String> get _headers => {
        'Accept': 'application/json',
        'User-Agent': 'drishti-mobile/0.1',
        // Tells the server this app can show classification batches. Without it they are hidden.
        'X-Drishti-Features': 'classification',
        if (token != null) 'Authorization': 'Bearer $token',
      };

  Uri _uri(String path, [Map<String, String>? q]) => Uri.parse('$base$path').replace(queryParameters: q);

  /// JSON calls are small. A short timeout means a dead network is noticed fast and
  /// the app falls back to the phone's cache instead of making the annotator wait.
  Future<http.Response> _send(Future<http.Response> Function() f, {Duration timeout = const Duration(seconds: 10)}) async {
    try {
      return await f().timeout(timeout);
    } on SocketException catch (e) {
      throw NetworkError(e.message);
    } on TimeoutException {
      throw const NetworkError('timed out');
    } on HandshakeException catch (e) {
      throw NetworkError(e.message);
    } on http.ClientException catch (e) {
      throw NetworkError(e.message);
    }
  }

  /// A proxy in front of the server (nginx, Cloudflare) answered for it with a gateway
  /// error. That happens while the server restarts, so it counts as "offline".
  static void _checkGateway(int code) {
    if (code == 502 || code == 503 || code == 504 || (code >= 520 && code <= 527)) {
      throw const NetworkError('the server is restarting');
    }
  }

  dynamic _decode(http.Response r) {
    _checkGateway(r.statusCode);
    if (r.statusCode == 401) throw UnauthorizedError(_errorMessage(r.body));
    if (r.statusCode == 409) {
      dynamic body;
      try {
        body = jsonDecode(utf8.decode(r.bodyBytes));
      } catch (_) {}
      if (body is Map && body['server'] is Map) {
        throw ConflictError(
            ImageDetail.fromJson((body['server'] as Map).cast<String, dynamic>()), _s409(body['detail']));
      }
    }
    if (r.statusCode >= 400) throw HttpError(r.statusCode, _errorMessage(r.body));
    try {
      return jsonDecode(utf8.decode(r.bodyBytes));
    } catch (e) {
      throw ParseError('$e');
    }
  }

  Future<Map<String, dynamic>> _get(String path, [Map<String, String>? q]) async {
    final r = await _send(() => _client.get(_uri(path, q), headers: _headers));
    return (_decode(r) as Map).cast<String, dynamic>();
  }

  Future<Map<String, dynamic>> _post(String path, Map<String, dynamic> body) async {
    final r = await _send(() => _client.post(
          _uri(path),
          headers: {..._headers, 'Content-Type': 'application/json'},
          body: jsonEncode(body),
        ));
    return (_decode(r) as Map).cast<String, dynamic>();
  }

  // ---------- auth ----------

  Future<(String, User)> login(String username, String password) async {
    final r = await _send(() => _client.post(
          _uri('/auth/login/'),
          headers: {'Content-Type': 'application/json', 'Accept': 'application/json'},
          body: jsonEncode({'username': username, 'password': password}),
        ));
    // Wrong credentials come back as 400 {"non_field_errors": ["Invalid credentials"]}.
    if (r.statusCode == 400 || r.statusCode == 401) {
      final m = _errorMessage(r.body);
      throw HttpError(400, m.contains('Invalid') ? 'Wrong username or password.' : m);
    }
    final j = (_decode(r) as Map).cast<String, dynamic>();
    return (j['token'] as String? ?? '', User.fromJson((j['user'] as Map).cast<String, dynamic>()));
  }

  Future<User> me() async => User.fromJson(await _get('/auth/me/'));

  /// The planned server downtime that is coming up or running, or null.
  Future<Downtime?> downtime() async {
    final d = (await _get('/downtime/'))['downtime'];
    return d is Map ? Downtime.fromJson(d.cast<String, dynamic>()) : null;
  }

  // ---------- work ----------

  Future<MyWork> myWork() async => MyWork.fromJson(await _get('/images/my_work/'));

  Future<BatchDetail> batchDetail(int batchId) async => BatchDetail.fromJson(await _get('/batches/$batchId/'));

  /// [extra] carries the Batch Detail filters: assignment, assigned_to, annotation_count,
  /// class_ids, quality.
  /// [around]: ask for the page that holds this image. The answer says which page it is.
  /// An older server does not know this and answers with the page asked for.
  Future<ImagePage> batchImages(int batchId, int page, int pageSize, String? status,
          [Map<String, String>? extra, int? around]) async =>
      ImagePage.fromJson(await _get('/batches/$batchId/images/', {
        'page': '$page',
        'page_size': '$pageSize',
        'status': ?status,
        // Skipped images are not part of the work list. They show only with the
        // "Skipped" filter. (Annotators never get them from the server.)
        if (status != 'skipped' && extra?['status'] != 'skipped') 'exclude_status': 'skipped',
        if (around != null) 'around': '$around',
        ...?extra,
      }));

  Future<ImageDetail> imageDetail(int imageId) async => ImageDetail.fromJson(await _get('/images/$imageId/'));

  /// Raw image bytes. The presigned R2 URL needs no auth header. Without one we use /serve/.
  Future<List<int>> imageBytes(int imageId, String? presigned) async {
    final useR2 = presigned != null && presigned.isNotEmpty;
    final r = await _send(
      () => useR2
          ? _client.get(Uri.parse(presigned))
          : _client.get(_uri('/images/$imageId/serve/'), headers: _headers),
      timeout: const Duration(seconds: 90),
    );
    if (!useR2) _checkGateway(r.statusCode);
    if (r.statusCode == 401) throw UnauthorizedError(_errorMessage(r.body));
    if (r.statusCode >= 400) throw HttpError(r.statusCode, 'image file not available');
    return r.bodyBytes;
  }

  /// [baseHash]: the fingerprint of the server's boxes these edits started from. The server
  /// answers 409 ([ConflictError]) when its boxes changed since.
  Future<ImageDetail> saveAnnotations(int imageId, List<SaveBox> boxes, String status, double timeSpent,
      {String? baseHash}) async {
    final body = <String, dynamic>{
      'image_id': imageId,
      'annotations': boxes.map((b) => b.toJson()).toList(),
      'status': status,
      if (timeSpent > 0) 'time_spent_seconds': timeSpent,
      'base_boxes_hash': ?baseHash,
    };
    return ImageDetail.fromJson(await _post('/images/$imageId/save_annotations/', body));
  }

  Future<ImageDetail> updateStatus(int imageId, String status) async =>
      ImageDetail.fromJson(await _post('/images/$imageId/update_status/', {'status': status}));

  /// Classification: set the class of an image. A null [classId] clears it.
  Future<ImageDetail> classify(int imageId, int? classId, double timeSpent) async =>
      ImageDetail.fromJson(await _post('/images/$imageId/classify/', {
        'class_id': ?classId,
        if (timeSpent > 0) 'time_spent_seconds': timeSpent,
      }));

  Future<ImageDetail> rectify(int imageId) async => ImageDetail.fromJson(await _post('/images/$imageId/rectify/', {}));

  // ---------- AI admin ----------

  /// What the AI admin did to one image. Admins see every result, annotators only on
  /// images that were sent back to them.
  Future<AIOverlay> aiOverlay(int imageId) async =>
      AIOverlay.fromJson(await _get('/ai-admin/overlay/', {'image': '$imageId'}));

  /// Accept, ignore or take back a result. [body] holds "action" and maybe "box" or "fix":
  /// fix, fix_all, ignore, unignore, revert_fix, revert.
  Future<void> aiAct(int decision, Map<String, dynamic> body) async =>
      await _post('/ai-admin/decisions/$decision/action/', body);

  /// An annotator says the AI admin is wrong about a box or a fix.
  Future<void> aiTicket(int imageId, {int? box, int? fix, required String reason}) async =>
      await _post('/ai-admin/tickets/', {'image': imageId, 'box': ?box, 'fix': ?fix, 'reason': reason});

  /// The bell's notifications.
  Future<NotificationList> notifications() async => NotificationList.fromJson(await _get('/notifications/'));

  /// Mark notifications as read: these [ids], or all of them. Answers the list again.
  Future<NotificationList> readNotifications({List<int>? ids, bool all = false}) async =>
      NotificationList.fromJson(await _post('/notifications/', all ? {'all': true} : {'ids': ids ?? const []}));

  // ---------- generic calls, used by the admin screens ----------

  /// URL of an image file. The presigned R2 URL when the server gave one, else /serve/.
  String imageUrl(int imageId, String? presigned) =>
      presigned != null && presigned.isNotEmpty ? presigned : '$base/images/$imageId/serve/';

  /// Headers for loading an image with Image.network. Presigned URLs must not get the token.
  Map<String, String>? imageHeaders(String? presigned) =>
      presigned != null && presigned.isNotEmpty ? null : {if (token != null) 'Authorization': 'Bearer $token'};

  Map<String, String> _q(Map<String, Object?>? q) => {
        for (final e in (q ?? const {}).entries)
          if (e.value != null && '${e.value}'.isNotEmpty) e.key: '${e.value}',
      };

  /// GET returning whatever JSON the server sends (object or array).
  Future<dynamic> get(String path, [Map<String, Object?>? query]) async =>
      _decode(await _send(() => _client.get(_uri(path, _q(query)), headers: _headers)));

  Future<dynamic> post(String path, [Object? body]) async => _decode(await _send(
        () => _client.post(_uri(path), headers: {..._headers, 'Content-Type': 'application/json'}, body: jsonEncode(body ?? {})),
        timeout: const Duration(seconds: 60),
      ));

  Future<dynamic> patch(String path, Object body) async => _decode(await _send(
        () => _client.patch(_uri(path), headers: {..._headers, 'Content-Type': 'application/json'}, body: jsonEncode(body)),
      ));

  /// DELETE. Most return 204 with no body.
  Future<void> delete(String path) async {
    final r = await _send(() => _client.delete(_uri(path), headers: _headers));
    if (r.statusCode == 401) throw UnauthorizedError(_errorMessage(r.body));
    if (r.statusCode >= 400) throw HttpError(r.statusCode, _errorMessage(r.body));
  }

  /// Form-encoded request, for endpoints that only accept form or multipart bodies
  /// (the YOLO model endpoints). [method] is POST or PATCH.
  Future<dynamic> form(String method, String path, Map<String, String> fields) async {
    final req = http.MultipartRequest(method, _uri(path))
      ..headers.addAll(_headers)
      ..fields.addAll(fields);
    final r = await _send(() async => http.Response.fromStream(await _client.send(req)));
    return _decode(r);
  }

  /// Multipart upload with progress (0 to 1). The file is streamed from disk, so large
  /// videos do not have to fit in memory.
  Future<dynamic> upload(
    String path, {
    required Map<String, String> fields,
    required String fileField,
    required String filePath,
    void Function(double progress)? onProgress,
  }) async {
    final file = File(filePath);
    final length = await file.length();
    var sent = 0;
    final stream = file.openRead().transform<List<int>>(StreamTransformer.fromHandlers(handleData: (chunk, sink) {
      sent += chunk.length;
      onProgress?.call(length == 0 ? 1 : sent / length);
      sink.add(chunk);
    }));
    final req = http.MultipartRequest('POST', _uri(path))
      ..headers.addAll(_headers)
      ..fields.addAll(fields)
      ..files.add(http.MultipartFile(fileField, stream, length, filename: filePath.split('/').last));
    // Uploads can take a long time on mobile data. The web app allows 10 minutes.
    final r = await _send(() async => http.Response.fromStream(await _client.send(req)),
        timeout: const Duration(minutes: 30));
    return _decode(r);
  }
}

/// Typed reads from a JSON object, with safe defaults. Saves a class per response shape.
extension type J(Map<String, dynamic> m) {
  factory J.of(dynamic v) => J(v is Map ? v.cast<String, dynamic>() : <String, dynamic>{});
  dynamic operator [](String k) => m[k];
  int i(String k) {
    final v = m[k];
    return v is int ? v : (v is num ? v.toInt() : int.tryParse('$v') ?? 0);
  }

  int? ni(String k) => m[k] == null ? null : i(k);
  double d(String k) {
    final v = m[k];
    return v is num ? v.toDouble() : double.tryParse('$v') ?? 0;
  }

  String s(String k) => m[k] == null ? '' : '${m[k]}';
  String? ns(String k) => m[k] == null || '${m[k]}'.isEmpty ? null : '${m[k]}';
  bool b(String k) => m[k] == true;
  J o(String k) => J.of(m[k]);
  List<J> l(String k) => listOf(m[k]);
  List<String> strs(String k) => m[k] is List ? (m[k] as List).map((e) => '$e').toList() : const [];
  bool has(String k) => m.containsKey(k) && m[k] != null;
}

List<J> listOf(dynamic v) => v is List ? v.map(J.of).toList() : const [];

/// Plain message for any error from a server call, for snackbars and error states.
String errText(Object e) => switch (e) {
      NetworkError() => 'The server is not reachable. Check your network.',
      UnauthorizedError() => 'Your login has expired. Sign in again.',
      HttpError(code: 403) => 'Your role is not allowed to do this.',
      HttpError(:final message) => message.isEmpty ? 'The server refused this request.' : message,
      ParseError() => 'The server sent a reply the app does not understand.',
      _ => '$e',
    };

/// Pull a readable message out of a DRF error body.
String _s409(dynamic detail) =>
    detail is String && detail.isNotEmpty ? detail : 'The boxes were changed by someone else.';

String _errorMessage(String body) {
  try {
    final v = jsonDecode(body);
    if (v is Map) {
      for (final k in ['error', 'detail', 'message']) {
        if (v[k] is String) return v[k] as String;
      }
      final nfe = v['non_field_errors'];
      if (nfe is List && nfe.isNotEmpty) return '${nfe.first}';
      // Field errors: {"username": ["A user with that username already exists."]}
      for (final e in v.entries) {
        final val = e.value;
        final msg = val is List && val.isNotEmpty ? '${val.first}' : (val is String ? val : null);
        if (msg != null) {
          final field = '${e.key}'.replaceAll('_', ' ');
          return msg.toLowerCase().contains(field.toLowerCase()) ? msg : '${field[0].toUpperCase()}${field.substring(1)}: $msg';
        }
      }
      return jsonEncode(v);
    }
  } catch (_) {}
  final t = body.trim();
  return t.length > 200 ? '${t.substring(0, 200)}...' : t;
}
