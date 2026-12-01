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

  dynamic _decode(http.Response r) {
    if (r.statusCode == 401) throw UnauthorizedError(_errorMessage(r.body));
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

  // ---------- work ----------

  Future<MyWork> myWork() async => MyWork.fromJson(await _get('/images/my_work/'));

  Future<BatchDetail> batchDetail(int batchId) async => BatchDetail.fromJson(await _get('/batches/$batchId/'));

  Future<ImagePage> batchImages(int batchId, int page, int pageSize, String? status) async =>
      ImagePage.fromJson(await _get('/batches/$batchId/images/', {
        'page': '$page',
        'page_size': '$pageSize',
        'status': ?status,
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
    if (r.statusCode == 401) throw UnauthorizedError(_errorMessage(r.body));
    if (r.statusCode >= 400) throw HttpError(r.statusCode, 'image file not available');
    return r.bodyBytes;
  }

  Future<ImageDetail> saveAnnotations(int imageId, List<SaveBox> boxes, String status, double timeSpent) async {
    final body = <String, dynamic>{
      'image_id': imageId,
      'annotations': boxes.map((b) => b.toJson()).toList(),
      'status': status,
      if (timeSpent > 0) 'time_spent_seconds': timeSpent,
    };
    return ImageDetail.fromJson(await _post('/images/$imageId/save_annotations/', body));
  }

  Future<ImageDetail> updateStatus(int imageId, String status) async =>
      ImageDetail.fromJson(await _post('/images/$imageId/update_status/', {'status': status}));

  Future<ImageDetail> rectify(int imageId) async => ImageDetail.fromJson(await _post('/images/$imageId/rectify/', {}));
}

/// Pull a readable message out of a DRF error body.
String _errorMessage(String body) {
  try {
    final v = jsonDecode(body);
    if (v is Map) {
      for (final k in ['error', 'detail', 'message']) {
        if (v[k] is String) return v[k] as String;
      }
      final nfe = v['non_field_errors'];
      if (nfe is List && nfe.isNotEmpty) return '${nfe.first}';
      return jsonEncode(v);
    }
  } catch (_) {}
  final t = body.trim();
  return t.length > 200 ? '${t.substring(0, 200)}...' : t;
}
