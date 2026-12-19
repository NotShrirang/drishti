// Phone notifications (the Android notification shade) for new bell messages.
//
// The app checks the bell once a minute while it runs, so this works while the app is
// open or was used in the last few minutes. Nothing arrives when Android has stopped
// the app: that needs push from a server (Firebase), which is not built.

import 'dart:convert';
import 'dart:io';

import 'package:flutter_local_notifications/flutter_local_notifications.dart';

import 'data/models.dart';

class PhoneNotes {
  PhoneNotes._();

  static final _plugin = FlutterLocalNotificationsPlugin();
  static bool _ready = false;

  /// Called with the tapped notification's bell id, account key and targets.
  static void Function(Map<String, dynamic> payload)? onTap;

  /// The tap that started the app, if a notification started it. Read once.
  static Map<String, dynamic>? launchPayload;

  // All messages share one group with a summary of our own. Without it Android makes the
  // group itself, and a tap on that group says nothing about which message it was.
  static const _group = 'drishti-bell';
  static const _summaryId = 0x7fff0000;

  static AndroidNotificationDetails _android({bool summary = false, String? lines}) => AndroidNotificationDetails(
        'bell',
        'Drishti messages',
        channelDescription: 'AI admin fixes, tickets and finished training runs.',
        importance: Importance.defaultImportance,
        priority: Priority.defaultPriority,
        icon: 'ic_notification',
        groupKey: _group,
        setAsGroupSummary: summary,
        styleInformation: lines == null ? null : BigTextStyleInformation(lines),
      );

  static Future<void> init() async {
    if (!Platform.isAndroid || _ready) return;
    try {
      await _plugin.initialize(
        settings: const InitializationSettings(android: AndroidInitializationSettings('ic_notification')),
        onDidReceiveNotificationResponse: (r) {
          final p = _decode(r.payload);
          if (p != null) onTap?.call(p);
        },
      );
      final launch = await _plugin.getNotificationAppLaunchDetails();
      if (launch?.didNotificationLaunchApp == true) launchPayload = _decode(launch!.notificationResponse?.payload);
      _ready = true;
    } catch (_) {
      // No notifications on this phone. The bell in the app still works.
    }
  }

  static Map<String, dynamic>? _decode(String? s) {
    if (s == null || s.isEmpty) return null;
    try {
      final v = jsonDecode(s);
      return v is Map ? v.cast<String, dynamic>() : null;
    } catch (_) {
      return null;
    }
  }

  /// Ask Android 13 and later for permission. Answers whether notifications may show.
  static Future<bool> ask() async {
    if (!_ready) return false;
    final android = _plugin.resolvePlatformSpecificImplementation<AndroidFlutterLocalNotificationsPlugin>();
    return await android?.requestNotificationsPermission() ?? false;
  }

  static String _title(String kind) => switch (kind) {
        'ai_fix' => 'AI admin changed your work',
        'ticket_raised' => 'New ticket against the AI admin',
        'ticket_resolved' => 'Your ticket was answered',
        'training_done' => 'Model ready',
        'training_failed' => 'Training failed',
        _ => 'Drishti',
      };

  /// Show [items] for the account [account]. More than 3 become one line that opens the bell.
  static Future<void> show(List<AppNotification> items, String account) async {
    if (!_ready || items.isEmpty) return;
    try {
      if (items.length > 3) {
        await _plugin.show(
          id: _summaryId,
          title: '${items.length} new messages',
          body: items.take(3).map((n) => n.text).join('\n'),
          notificationDetails: NotificationDetails(android: _android(lines: items.take(5).map((n) => n.text).join('\n'))),
          payload: jsonEncode({'account': account}),
        );
        return;
      }
      for (final n in items) {
        await _plugin.show(
          id: n.id,
          title: _title(n.kind),
          body: n.text,
          notificationDetails: NotificationDetails(android: _android(lines: n.text)),
          payload: jsonEncode({'account': account, 'id': n.id, 'image': n.image, 'batch': n.batch, 'run': n.trainingRun}),
        );
      }
      // The group's own line. A tap on it opens the bell.
      await _plugin.show(
        id: _summaryId,
        title: 'Drishti',
        body: 'New messages',
        notificationDetails: NotificationDetails(android: _android(summary: true)),
        payload: jsonEncode({'account': account}),
      );
    } catch (_) {
      // Permission taken away, or the shade is full. The bell still has them.
    }
  }

  /// Remove a notification from the shade, when it was read in the app.
  static Future<void> clear(int id) async {
    if (!_ready) return;
    try {
      await _plugin.cancel(id: id);
    } catch (_) {}
  }

  static Future<void> clearAll() async {
    if (!_ready) return;
    try {
      await _plugin.cancelAll();
    } catch (_) {}
  }
}
