package app.drishti.drishti_mobile

import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Intent
import android.os.Build
import android.speech.RecognizerIntent
import io.flutter.embedding.android.FlutterActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodChannel

class MainActivity : FlutterActivity() {
    private var speechResult: MethodChannel.Result? = null

    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)
        MethodChannel(flutterEngine.dartExecutor.binaryMessenger, "drishti/device").setMethodCallHandler { call, result ->
            when (call.method) {
                // The app asks for the Android API level once at start. Android 17 (API 37)
                // gets frosted glass surfaces. Older versions get solid Material surfaces.
                "sdkInt" -> result.success(Build.VERSION.SDK_INT)
                // Voice search: opens the phone's own voice typing screen and returns the
                // text. The system app records the audio, so this app needs no microphone
                // permission. Returns null when cancelled, an error when the phone has none.
                "listen" -> listen(call.argument<String>("prompt"), result)
                else -> result.notImplemented()
            }
        }
    }

    private fun listen(prompt: String?, result: MethodChannel.Result) {
        speechResult?.success(null)
        val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
            putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_WEB_SEARCH)
            putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1)
            if (prompt != null) putExtra(RecognizerIntent.EXTRA_PROMPT, prompt)
        }
        try {
            speechResult = result
            @Suppress("DEPRECATION")
            startActivityForResult(intent, SPEECH)
        } catch (e: ActivityNotFoundException) {
            speechResult = null
            result.error("unavailable", "This phone has no voice typing app.", null)
        }
    }

    @Deprecated("Deprecated in Java")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        if (requestCode == SPEECH) {
            val text = if (resultCode == Activity.RESULT_OK) {
                data?.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS)?.firstOrNull()
            } else null
            speechResult?.success(text)
            speechResult = null
            return
        }
        @Suppress("DEPRECATION")
        super.onActivityResult(requestCode, resultCode, data)
    }

    private companion object {
        const val SPEECH = 7301
    }
}
