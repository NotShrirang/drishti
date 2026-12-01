package app.drishti.drishti_mobile

import android.os.Build
import io.flutter.embedding.android.FlutterActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodChannel

class MainActivity : FlutterActivity() {
    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)
        // The app asks for the Android API level once at start. Android 17 (API 37)
        // gets frosted glass surfaces. Older versions get solid Material surfaces.
        MethodChannel(flutterEngine.dartExecutor.binaryMessenger, "drishti/device").setMethodCallHandler { call, result ->
            when (call.method) {
                "sdkInt" -> result.success(Build.VERSION.SDK_INT)
                else -> result.notImplemented()
            }
        }
    }
}
