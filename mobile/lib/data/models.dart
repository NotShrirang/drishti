// Data types that mirror the Drishti backend serializers (backend/core/serializers.py).
// Every field has a default, so a backend change does not break the app.

int _i(dynamic v) => v is int ? v : (v is num ? v.toInt() : int.tryParse('$v') ?? 0);
double _d(dynamic v) => v is num ? v.toDouble() : double.tryParse('$v') ?? 0;
String _s(dynamic v) => v is String ? v : (v == null ? '' : '$v');
String? _ns(dynamic v) => v is String && v.isNotEmpty ? v : null;
bool _b(dynamic v) => v == true;
List<Map<String, dynamic>> _list(dynamic v) =>
    v is List ? v.whereType<Map>().map((e) => e.cast<String, dynamic>()).toList() : const [];

class User {
  final int id;
  final String username, firstName, lastName, role;
  final int totalAnnotations;

  const User({
    required this.id,
    this.username = '',
    this.firstName = '',
    this.lastName = '',
    this.role = '',
    this.totalAnnotations = 0,
  });

  factory User.fromJson(Map<String, dynamic> j) => User(
        id: _i(j['id']),
        username: _s(j['username']),
        firstName: _s(j['first_name']),
        lastName: _s(j['last_name']),
        role: _s(j['role']),
        totalAnnotations: _i(j['total_annotations']),
      );

  Map<String, dynamic> toJson() => {
        'id': id,
        'username': username,
        'first_name': firstName,
        'last_name': lastName,
        'role': role,
        'total_annotations': totalAnnotations,
      };

  /// First name if we have one, else the username.
  String get shortName => firstName.trim().isNotEmpty ? firstName.trim() : username;
}

class Session {
  /// Address the app talks to now. Can change after login (for example LAN IP to domain).
  final String server;
  final String token;
  final User user;

  /// Folder key for this session's data on the phone. Set once at login and kept when the
  /// address changes, so downloaded images and unsynced work stay with the account.
  final String storeKey;

  Session({required this.server, required this.token, required this.user, String? storeKey})
      : storeKey = storeKey ?? server;

  /// Identifies the account on this phone: the same user on the same server.
  String get key => '$storeKey|u${user.id}';

  Session copyWith({String? server, String? token}) =>
      Session(server: server ?? this.server, token: token ?? this.token, user: user, storeKey: storeKey);

  factory Session.fromJson(Map<String, dynamic> j) => Session(
        server: _s(j['server']),
        token: _s(j['token']),
        user: User.fromJson((j['user'] as Map).cast<String, dynamic>()),
        storeKey: _ns(j['store_key']),
      );
  Map<String, dynamic> toJson() => {'server': server, 'token': token, 'user': user.toJson(), 'store_key': storeKey};
}

class BatchSummary {
  final int id;
  final String name, status, batchType;
  final int totalImages, annotatedImages, verifiedImages;

  /// The project this batch belongs to. Null on a server from before projects, and in
  /// data saved on the phone by an older app version.
  final int? project;
  final String? projectName;

  /// "detection" (draw boxes) or "classification" (one class per image, no boxes).
  final String taskType;
  bool get isClassification => taskType == 'classification';

  const BatchSummary({
    required this.id,
    this.name = '',
    this.status = '',
    this.batchType = '',
    this.totalImages = 0,
    this.annotatedImages = 0,
    this.verifiedImages = 0,
    this.project,
    this.projectName,
    this.taskType = 'detection',
  });

  factory BatchSummary.fromJson(Map<String, dynamic> j) => BatchSummary(
        taskType: _taskType(j['task_type']),
        id: _i(j['id']),
        name: _s(j['name']),
        status: _s(j['status']),
        batchType: _s(j['batch_type']),
        totalImages: _i(j['total_images']),
        annotatedImages: _i(j['annotated_images']),
        verifiedImages: _i(j['verified_images']),
        project: j['project'] == null ? null : _i(j['project']),
        projectName: _ns(j['project_name']),
      );
  Map<String, dynamic> toJson() => {
        'id': id,
        'name': name,
        if (project != null) 'project': project,
        if (projectName != null) 'project_name': projectName,
        'task_type': taskType,
        'status': status,
        'batch_type': batchType,
        'total_images': totalImages,
        'annotated_images': annotatedImages,
        'verified_images': verifiedImages,
      };
}

class MyWorkBatch {
  final BatchSummary batch;
  final int total, pending, completed;
  const MyWorkBatch({required this.batch, this.total = 0, this.pending = 0, this.completed = 0});

  factory MyWorkBatch.fromJson(Map<String, dynamic> j) => MyWorkBatch(
        batch: BatchSummary.fromJson((j['batch'] as Map? ?? const {}).cast<String, dynamic>()),
        total: _i(j['total']),
        pending: _i(j['pending']),
        completed: _i(j['completed']),
      );
  Map<String, dynamic> toJson() =>
      {'batch': batch.toJson(), 'total': total, 'pending': pending, 'completed': completed};
}

class MyWork {
  final int totalAssigned, pending, completed;
  final List<MyWorkBatch> batches;
  const MyWork({this.totalAssigned = 0, this.pending = 0, this.completed = 0, this.batches = const []});

  factory MyWork.fromJson(Map<String, dynamic> j) => MyWork(
        totalAssigned: _i(j['total_assigned']),
        pending: _i(j['pending']),
        completed: _i(j['completed']),
        batches: _list(j['batches']).map(MyWorkBatch.fromJson).toList(),
      );
  Map<String, dynamic> toJson() => {
        'total_assigned': totalAssigned,
        'pending': pending,
        'completed': completed,
        'batches': batches.map((b) => b.toJson()).toList(),
      };
}

class ClassLabel {
  /// Database primary key. save_annotations expects this as class_label_id.
  final int id;

  /// 0-based YOLO class index.
  final int classId;
  final String name, color;
  const ClassLabel({required this.id, this.classId = 0, this.name = '', this.color = ''});

  factory ClassLabel.fromJson(Map<String, dynamic> j) => ClassLabel(
        id: _i(j['id']),
        classId: _i(j['class_id']),
        name: _s(j['name']),
        color: _s(j['color']),
      );
  Map<String, dynamic> toJson() => {'id': id, 'class_id': classId, 'name': name, 'color': color};

  @override
  bool operator ==(Object other) =>
      other is ClassLabel && other.id == id && other.classId == classId && other.name == name && other.color == color;
  @override
  int get hashCode => Object.hash(id, classId, name, color);
}

/// The status of an image after its class was set or cleared. Same rule as the server:
/// verified and skipped stay, a class means "annotated", clearing an annotated image
/// puts it back to "not started".
String statusAfterClassify(String old, bool hasClass) {
  if (old == 'verified' || old == 'skipped') return old;
  if (hasClass) return 'annotated';
  return old == 'annotated' ? 'inferred' : old;
}

/// The task type sent by the server. A server from before classification sends nothing.
String _taskType(dynamic v) => v == 'classification' ? 'classification' : 'detection';

class BatchDetail {
  final int id;
  final String name, batchType, taskType;
  final List<ClassLabel> classLabels;
  bool get isClassification => taskType == 'classification';
  const BatchDetail(
      {required this.id, this.name = '', this.batchType = '', this.taskType = 'detection', this.classLabels = const []});

  factory BatchDetail.fromJson(Map<String, dynamic> j) => BatchDetail(
        taskType: _taskType(j['task_type']),
        id: _i(j['id']),
        name: _s(j['name']),
        batchType: _s(j['batch_type']),
        classLabels: _list(j['class_labels']).map(ClassLabel.fromJson).toList(),
      );
  Map<String, dynamic> toJson() => {
        'id': id,
        'name': name,
        'batch_type': batchType,
        'task_type': taskType,
        'class_labels': classLabels.map((c) => c.toJson()).toList(),
      };
}

class ImageListItem {
  final int id;
  String filename, status, verificationStatus;
  String? annotatedByName, flaggedByName, flagReason;
  int annotationCount, width, height, qualityIssues;
  List<int> classIds;

  /// Classification batches: the class of the image (0-based class index), or null.
  int? classId;

  ImageListItem({
    this.classId,
    required this.id,
    this.filename = '',
    this.status = '',
    this.verificationStatus = '',
    this.annotatedByName,
    this.flaggedByName,
    this.flagReason,
    this.annotationCount = 0,
    this.width = 0,
    this.height = 0,
    this.qualityIssues = 0,
    this.classIds = const [],
  });

  factory ImageListItem.fromJson(Map<String, dynamic> j) => ImageListItem(
        id: _i(j['id']),
        filename: _s(j['filename']),
        status: _s(j['status']),
        verificationStatus: _s(j['verification_status']),
        annotatedByName: _ns(j['annotated_by_name']),
        flaggedByName: _ns(j['flagged_by_name']),
        flagReason: _ns(j['flag_reason']),
        annotationCount: _i(j['annotation_count']),
        width: _i(j['width']),
        height: _i(j['height']),
        qualityIssues: _i(j['quality_issues']),
        classIds: (j['class_ids'] is List) ? (j['class_ids'] as List).map(_i).toList() : const [],
        classId: j['class_id'] == null ? null : _i(j['class_id']),
      );
  Map<String, dynamic> toJson() => {
        'id': id,
        'filename': filename,
        'status': status,
        'verification_status': verificationStatus,
        'annotated_by_name': annotatedByName,
        'flagged_by_name': flaggedByName,
        'flag_reason': flagReason,
        'annotation_count': annotationCount,
        'width': width,
        'height': height,
        'quality_issues': qualityIssues,
        'class_ids': classIds,
        'class_id': classId,
      };
}

class ImagePage {
  final List<ImageListItem> results;
  final int totalCount, page, pageSize;
  final bool hasNext, hasPrevious;
  const ImagePage({
    this.results = const [],
    this.totalCount = 0,
    this.page = 1,
    this.pageSize = 100,
    this.hasNext = false,
    this.hasPrevious = false,
  });

  factory ImagePage.fromJson(Map<String, dynamic> j) => ImagePage(
        results: _list(j['results']).map(ImageListItem.fromJson).toList(),
        totalCount: _i(j['total_count']),
        page: _i(j['page']),
        pageSize: _i(j['page_size']),
        hasNext: _b(j['has_next']),
        hasPrevious: _b(j['has_previous']),
      );
  Map<String, dynamic> toJson() => {
        'results': results.map((r) => r.toJson()).toList(),
        'total_count': totalCount,
        'page': page,
        'page_size': pageSize,
        'has_next': hasNext,
        'has_previous': hasPrevious,
      };
}

/// One bounding box. Coordinates are 0-1 fractions of the image, like YOLO.
class Annotation {
  int classLabel;
  int classId;
  String className, classColor, qualityStatus;
  double xCenter, yCenter, width, height;

  Annotation({
    required this.classLabel,
    this.classId = 0,
    this.className = '',
    this.classColor = '',
    required this.xCenter,
    required this.yCenter,
    required this.width,
    required this.height,
    this.qualityStatus = '',
  });

  factory Annotation.fromJson(Map<String, dynamic> j) => Annotation(
        classLabel: _i(j['class_label']),
        classId: _i(j['class_id']),
        className: _s(j['class_name']),
        classColor: _s(j['class_color']),
        xCenter: _d(j['x_center']),
        yCenter: _d(j['y_center']),
        width: _d(j['width']),
        height: _d(j['height']),
        qualityStatus: _s(j['quality_status']),
      );
  Map<String, dynamic> toJson() => {
        'class_label': classLabel,
        'class_id': classId,
        'class_name': className,
        'class_color': classColor,
        'x_center': xCenter,
        'y_center': yCenter,
        'width': width,
        'height': height,
        'quality_status': qualityStatus,
      };

  Annotation copy() => Annotation(
        classLabel: classLabel,
        classId: classId,
        className: className,
        classColor: classColor,
        xCenter: xCenter,
        yCenter: yCenter,
        width: width,
        height: height,
        qualityStatus: qualityStatus,
      );

  double get left => xCenter - width / 2;
  double get top => yCenter - height / 2;
  double get right => xCenter + width / 2;
  double get bottom => yCenter + height / 2;

  bool get hasQualityIssue => qualityStatus.isNotEmpty && qualityStatus != 'okay' && qualityStatus != 'unknown';

  SaveBox toSave() =>
      SaveBox(classLabelId: classLabel, xCenter: xCenter, yCenter: yCenter, width: width, height: height);
}

class ImageDetail {
  final int id;
  String filename, status, verificationStatus;
  String? annotatedByName, verifiedByName, flaggedByName, rectifiedByName, flagReason, batchName, assignedToName;
  int width, height, batch;
  List<Annotation> annotations;
  List<ClassLabel> classLabels;

  /// "detection" or "classification". For classification the class is in [classId].
  String taskType;
  int? classId;
  bool get isClassification => taskType == 'classification';

  /// The class of a classified image, or null.
  ClassLabel? get classLabel => classId == null ? null : classLabels.where((c) => c.classId == classId).firstOrNull;

  /// Presigned R2 URL. Short lived, so it is never written to disk.
  String? imageUrl;

  ImageDetail({
    this.taskType = 'detection',
    this.classId,
    required this.id,
    this.filename = '',
    this.status = '',
    this.verificationStatus = '',
    this.annotatedByName,
    this.verifiedByName,
    this.flaggedByName,
    this.rectifiedByName,
    this.flagReason,
    this.batchName,
    this.assignedToName,
    this.width = 0,
    this.height = 0,
    this.batch = 0,
    this.annotations = const [],
    this.classLabels = const [],
    this.imageUrl,
  });

  factory ImageDetail.fromJson(Map<String, dynamic> j) => ImageDetail(
        id: _i(j['id']),
        filename: _s(j['filename']),
        status: _s(j['status']),
        verificationStatus: _s(j['verification_status']),
        annotatedByName: _ns(j['annotated_by_name']),
        verifiedByName: _ns(j['verified_by_name']),
        flaggedByName: _ns(j['flagged_by_name']),
        rectifiedByName: _ns(j['rectified_by_name']),
        flagReason: _ns(j['flag_reason']),
        batchName: _ns(j['batch_name']),
        assignedToName: _ns(j['assigned_to_name']),
        width: _i(j['width']),
        height: _i(j['height']),
        batch: _i(j['batch']),
        annotations: _list(j['annotations']).map(Annotation.fromJson).toList(),
        classLabels: _list(j['class_labels']).map(ClassLabel.fromJson).toList(),
        imageUrl: _ns(j['image_url']),
        taskType: _taskType(j['task_type']),
        classId: j['class_id'] == null ? null : _i(j['class_id']),
      );

  /// image_url is left out on purpose. It expires.
  Map<String, dynamic> toJson() => {
        'id': id,
        'filename': filename,
        'status': status,
        'verification_status': verificationStatus,
        'annotated_by_name': annotatedByName,
        'verified_by_name': verifiedByName,
        'flagged_by_name': flaggedByName,
        'rectified_by_name': rectifiedByName,
        'flag_reason': flagReason,
        'batch_name': batchName,
        'assigned_to_name': assignedToName,
        'width': width,
        'height': height,
        'batch': batch,
        'annotations': annotations.map((a) => a.toJson()).toList(),
        'class_labels': classLabels.map((c) => c.toJson()).toList(),
        'task_type': taskType,
        'class_id': classId,
      };
}

/// One box in the body of POST /images/{id}/save_annotations/.
class SaveBox {
  final int classLabelId;
  final double xCenter, yCenter, width, height;
  const SaveBox({
    required this.classLabelId,
    required this.xCenter,
    required this.yCenter,
    required this.width,
    required this.height,
  });

  factory SaveBox.fromJson(Map<String, dynamic> j) => SaveBox(
        classLabelId: _i(j['class_label_id']),
        xCenter: _d(j['x_center']),
        yCenter: _d(j['y_center']),
        width: _d(j['width']),
        height: _d(j['height']),
      );
  Map<String, dynamic> toJson() => {
        'class_label_id': classLabelId,
        'x_center': xCenter,
        'y_center': yCenter,
        'width': width,
        'height': height,
      };
}

String statusText(String status) => switch (status) {
      'inferred' => 'Not started',
      'being_annotated' => 'In progress',
      'annotated' => 'Annotated',
      'verified' => 'Verified',
      'skipped' => 'Skipped',
      _ => 'Unknown',
    };

/// "skipped": a reviewer decided there is nothing to annotate in the image.
bool isDone(String status) => status == 'annotated' || status == 'verified' || status == 'skipped';

/// A planned stop of the server (GET /api/downtime/). The server sends the times as
/// seconds from the moment it answered, so a wrong clock on the phone does not matter.
class Downtime {
  final int id;
  final int expectedMinutes;

  /// What is new after the stop. One point per line.
  final String notes;
  final double _startsIn, _endsIn;
  final Stopwatch _since = Stopwatch()..start();

  Downtime({required this.id, required double startsIn, required double endsIn, required this.expectedMinutes, required this.notes})
      : _startsIn = startsIn,
        _endsIn = endsIn;

  factory Downtime.fromJson(Map<String, dynamic> j) => Downtime(
        id: _i(j['id']),
        startsIn: _d(j['starts_in']),
        endsIn: _d(j['ends_in']),
        expectedMinutes: _i(j['expected_minutes']),
        notes: '${j['notes'] ?? ''}'.trim(),
      );

  /// Seconds until the stop starts, counted from now. Zero or less once it has started.
  double get untilStart => _startsIn - _since.elapsedMilliseconds / 1000;

  /// Seconds until the server should be back, counted from now.
  double get untilEnd => _endsIn - _since.elapsedMilliseconds / 1000;
}

/// "45 s", "4 min 20 s", "12 min". For countdowns.
String waitText(double secs) {
  final s = secs <= 0 ? 0 : secs.ceil();
  if (s < 60) return '$s s';
  if (s < 600) return '${s ~/ 60} min ${(s % 60).toString().padLeft(2, '0')} s';
  if (s < 3600) return '${(s + 30) ~/ 60} min';
  return '${s ~/ 3600} h ${(s % 3600) ~/ 60} min';
}
