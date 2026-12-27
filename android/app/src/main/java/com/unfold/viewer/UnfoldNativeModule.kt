package com.unfold.viewer

import android.app.Activity
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Matrix
import android.graphics.pdf.PdfRenderer
import android.hardware.biometrics.BiometricPrompt
import android.net.Uri
import android.os.Build
import android.os.CancellationSignal
import android.os.ParcelFileDescriptor
import android.print.PageRange
import android.print.PrintAttributes
import android.print.PrintDocumentAdapter
import android.print.PrintDocumentInfo
import android.print.PrintManager
import android.provider.MediaStore
import android.provider.DocumentsContract as DC
import android.provider.OpenableColumns
import android.speech.tts.TextToSpeech
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.core.content.FileProvider
import com.facebook.react.bridge.ActivityEventListener
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.BaseActivityEventListener
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.ReadableArray
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.text.TextRecognition
import com.google.mlkit.vision.text.devanagari.DevanagariTextRecognizerOptions
import com.google.mlkit.vision.text.latin.TextRecognizerOptions
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.security.SecureRandom
import java.util.Locale
import javax.crypto.Cipher
import javax.crypto.SecretKeyFactory
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.PBEKeySpec
import javax.crypto.spec.SecretKeySpec
import kotlin.math.hypot
import kotlin.math.max

class UnfoldNativeModule(private val reactContext: ReactApplicationContext) :
  ReactContextBaseJavaModule(reactContext) {


  private val storageWorker = java.util.concurrent.Executors.newSingleThreadExecutor()

  @ReactMethod
  fun listFolder(tree: String, parent: String?, promise: Promise) {
    storageWorker.execute {
      try {
        val root = Uri.parse(tree)
        val children = DC.buildChildDocumentsUriUsingTree(root, parent ?: DC.getTreeDocumentId(root))
        val rows = Arguments.createArray()
        val columns = arrayOf(DC.Document.COLUMN_DOCUMENT_ID, DC.Document.COLUMN_DISPLAY_NAME,
          DC.Document.COLUMN_MIME_TYPE, DC.Document.COLUMN_SIZE)
        val cursor = reactContext.contentResolver.query(children, columns, null, null, null)
          ?: error("Folder unavailable")
        cursor.use {
          while (it.moveToNext()) {
            val id = it.getString(0) ?: continue
            val mime = it.getString(2)
            rows.pushMap(Arguments.createMap().apply {
              putString("id", id)
              putString("uri", DC.buildDocumentUriUsingTree(root, id).toString())
              putString("name", it.getString(1) ?: "Document")
              putString("type", mime)
              putBoolean("folder", mime == DC.Document.MIME_TYPE_DIR)
              if (!it.isNull(3)) putDouble("size", it.getLong(3).toDouble())
            })
          }
        }
        promise.resolve(rows)
      } catch (e: Exception) {
        promise.reject("FOLDER_ACCESS", "Cannot read this folder. Choose it again or select another folder.", e)
      }
    }
  }

  @ReactMethod
  fun importContent(source: String, limit: Double, promise: Promise) {
    storageWorker.execute {
      var partial: File? = null
      try {
        val uri = Uri.parse(source)
        require(uri.scheme == "content" && uri.authority?.startsWith(reactContext.packageName + ".") == false)
        val resolver = reactContext.contentResolver
        val name = runCatching {
          resolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use {
            if (it.moveToFirst()) it.getString(0) else null
          }
        }.getOrNull()
        val mime = runCatching { resolver.getType(uri) }.getOrNull()
        val dir = File(reactContext.filesDir, "unfold_docs")
        dir.mkdirs()
        val ext = name?.substringAfterLast('.', "")?.takeIf { it.matches(Regex("[a-zA-Z0-9]{1,12}")) }
        val file = File.createTempFile("import_", if (ext == null) ".bin" else "." + ext, dir)
        partial = file
        val input = resolver.openInputStream(uri) ?: error("Provider could not open the file.")
        input.use {
          file.outputStream().use { output ->
            val buffer = ByteArray(65536)
            var total = 0L
            while (true) {
              val n = input.read(buffer)
              if (n < 0) break
              total += n
              require(total <= limit) { "Document exceeds the import size limit." }
              output.write(buffer, 0, n)
            }
          }
        }
        promise.resolve(Arguments.createMap().apply {
          putString("path", file.absolutePath)
          putString("name", name)
          putString("type", mime)
          putDouble("size", file.length().toDouble())
        })
      } catch (e: Exception) {
        partial?.delete()
        promise.reject("IMPORT_ERROR", e.message ?: "Unable to read document", e)
      }
    }
  }

  private var tts: TextToSpeech? = null
  private var pendingCameraPromise: Promise? = null
  private var pendingCameraFile: File? = null

  private val activityListener: ActivityEventListener = object : BaseActivityEventListener() {
    override fun onActivityResult(
      activity: Activity,
      requestCode: Int,
      resultCode: Int,
      data: Intent?
    ) {
      if (requestCode == REQUEST_CAMERA_CAPTURE) {
        val promise = pendingCameraPromise ?: return
        val file = pendingCameraFile
        pendingCameraPromise = null
        pendingCameraFile = null
        if (resultCode == Activity.RESULT_OK && file != null && file.exists()) {
          promise.resolve(file.absolutePath)
        } else {
          file?.delete()
          promise.resolve(null)
        }
      }
    }
  }

  init {
    reactContext.addActivityEventListener(activityListener)
  }

  override fun getName(): String = "UnfoldNative"

  @ReactMethod
  fun copyToClipboard(text: String, promise: Promise) {
    try {
      val cm = reactContext.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
      cm.setPrimaryClip(ClipData.newPlainText("unfold", text))
      promise.resolve(true)
    } catch (e: Exception) {
      promise.reject("CLIPBOARD_ERROR", e.message ?: "Failed to copy text")
    }
  }

  @ReactMethod
  fun speakText(text: String, promise: Promise) {
    val clean = text.take(4000)
    if (tts != null) {
      tts?.speak(clean, TextToSpeech.QUEUE_FLUSH, null, "unfold_tts")
      promise.resolve(true)
      return
    }
    tts = TextToSpeech(reactContext) { status ->
      if (status == TextToSpeech.SUCCESS) {
        tts?.language = Locale.getDefault()
        tts?.speak(clean, TextToSpeech.QUEUE_FLUSH, null, "unfold_tts")
        promise.resolve(true)
      } else {
        promise.reject("TTS_ERROR", "Text-to-speech engine unavailable")
      }
    }
  }

  @ReactMethod
  fun stopSpeaking(promise: Promise) {
    tts?.stop()
    promise.resolve(true)
  }

  @ReactMethod
  fun getInitialSharedUri(promise: Promise) {
    val uri = MainActivity.consumeInitialSharedUri()
    promise.resolve(uri)
  }

  @ReactMethod
  fun getPdfPageCount(filePath: String, promise: Promise) {
    Thread {
      var pfd: ParcelFileDescriptor? = null
      var renderer: PdfRenderer? = null
      try {
        val file = File(filePath.removePrefix("file://"))
        if (!file.exists()) {
          promise.reject("ENOENT", "PDF file does not exist")
          return@Thread
        }
        pfd = ParcelFileDescriptor.open(file, ParcelFileDescriptor.MODE_READ_ONLY)
        renderer = PdfRenderer(pfd)
        promise.resolve(renderer.pageCount)
      } catch (_: SecurityException) {
        promise.resolve(-1)
      } catch (e: Exception) {
        promise.reject("PDF_ERROR", e.message ?: "Failed to open PDF")
      } finally {
        try { renderer?.close() } catch (_: Exception) {}
        try { pfd?.close() } catch (_: Exception) {}
      }
    }.start()
  }

  @ReactMethod
  fun renderPdfPageToPng(
    filePath: String,
    pageIndex: Int,
    targetWidth: Int,
    outPath: String,
    promise: Promise
  ) {
    Thread {
      var pfd: ParcelFileDescriptor? = null
      var renderer: PdfRenderer? = null
      var page: PdfRenderer.Page? = null
      var bitmap: Bitmap? = null
      try {
        val file = File(filePath.removePrefix("file://"))
        if (!file.exists()) {
          promise.reject("ENOENT", "PDF file does not exist")
          return@Thread
        }
        pfd = ParcelFileDescriptor.open(file, ParcelFileDescriptor.MODE_READ_ONLY)
        renderer = PdfRenderer(pfd)
        if (pageIndex < 0 || pageIndex >= renderer.pageCount) {
          promise.reject("RANGE", "Page index out of bounds")
          return@Thread
        }
        page = renderer.openPage(pageIndex)
        val clampedWidth = targetWidth.coerceIn(120, 2400)
        val aspect = page.height.toFloat() / page.width.coerceAtLeast(1).toFloat()
        val height = (clampedWidth * aspect).toInt().coerceAtLeast(1)

        bitmap = Bitmap.createBitmap(clampedWidth, height, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(bitmap)
        canvas.drawColor(Color.WHITE)
        page.render(bitmap, null, null, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY)

        val outFile = File(outPath.removePrefix("file://"))
        outFile.parentFile?.mkdirs()
        FileOutputStream(outFile).use { fos ->
          bitmap.compress(Bitmap.CompressFormat.PNG, 92, fos)
        }
        val result = Arguments.createMap()
        result.putString("path", outFile.absolutePath)
        result.putInt("width", clampedWidth)
        result.putInt("height", height)
        result.putInt("pageCount", renderer.pageCount)
        promise.resolve(result)
      } catch (_: SecurityException) {
        promise.reject("PASSWORD_REQUIRED", "PDF requires a password")
      } catch (e: Exception) {
        promise.reject("RENDER_ERROR", e.message ?: "Failed to render PDF page")
      } finally {
        try { bitmap?.recycle() } catch (_: Exception) {}
        try { page?.close() } catch (_: Exception) {}
        try { renderer?.close() } catch (_: Exception) {}
        try { pfd?.close() } catch (_: Exception) {}
      }
    }.start()
  }

  @ReactMethod
  fun captureDocumentPhoto(promise: Promise) {
    val activity = reactContext.currentActivity
    if (activity == null) {
      promise.reject("NO_ACTIVITY", "No active window")
      return
    }
    try {
      val exportDir = File(reactContext.filesDir, "unfold_docs")
      exportDir.mkdirs()
      val photoFile = File(exportDir, "scan_${System.currentTimeMillis()}.jpg")
      val photoUri: Uri = FileProvider.getUriForFile(
        reactContext,
        "${reactContext.packageName}.unfoldcamera",
        photoFile
      )
      val intent = Intent(MediaStore.ACTION_IMAGE_CAPTURE).apply {
        putExtra(MediaStore.EXTRA_OUTPUT, photoUri)
        clipData = ClipData.newRawUri("scan", photoUri)
        addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION or Intent.FLAG_GRANT_READ_URI_PERMISSION)
      }
      pendingCameraPromise = promise
      pendingCameraFile = photoFile
      activity.startActivityForResult(intent, REQUEST_CAMERA_CAPTURE)
    } catch (e: Exception) {
      pendingCameraPromise = null
      pendingCameraFile = null
      promise.reject("CAMERA_ERROR", e.message ?: "Unable to launch camera")
    }
  }

  @ReactMethod
  fun warpPerspectiveImage(
    sourcePath: String,
    outPath: String,
    normalizedCorners: ReadableArray,
    promise: Promise
  ) {
    Thread {
      var srcBmp: Bitmap? = null
      var dstBmp: Bitmap? = null
      try {
        if (normalizedCorners.size() != 8) {
          promise.reject("INVALID_CORNERS", "Expected 8 floats [x0,y0..x3,y3]")
          return@Thread
        }
        srcBmp = BitmapFactory.decodeFile(sourcePath.removePrefix("file://"))
        if (srcBmp == null) {
          promise.reject("DECODE_ERROR", "Unable to decode source image")
          return@Thread
        }
        val w = srcBmp.width.toFloat()
        val h = srcBmp.height.toFloat()
        val srcPts = floatArrayOf(
          normalizedCorners.getDouble(0).toFloat() * w,
          normalizedCorners.getDouble(1).toFloat() * h,
          normalizedCorners.getDouble(2).toFloat() * w,
          normalizedCorners.getDouble(3).toFloat() * h,
          normalizedCorners.getDouble(4).toFloat() * w,
          normalizedCorners.getDouble(5).toFloat() * h,
          normalizedCorners.getDouble(6).toFloat() * w,
          normalizedCorners.getDouble(7).toFloat() * h,
        )

        val topW = hypot((srcPts[2] - srcPts[0]).toDouble(), (srcPts[3] - srcPts[1]).toDouble())
        val botW = hypot((srcPts[4] - srcPts[6]).toDouble(), (srcPts[5] - srcPts[7]).toDouble())
        val leftH = hypot((srcPts[6] - srcPts[0]).toDouble(), (srcPts[7] - srcPts[1]).toDouble())
        val rightH = hypot((srcPts[4] - srcPts[2]).toDouble(), (srcPts[5] - srcPts[3]).toDouble())

        val outW = max(topW, botW).toInt().coerceIn(64, 2400)
        val outH = max(leftH, rightH).toInt().coerceIn(64, 3200)

        val dstPts = floatArrayOf(
          0f, 0f,
          outW.toFloat(), 0f,
          outW.toFloat(), outH.toFloat(),
          0f, outH.toFloat(),
        )

        val matrix = Matrix()
        matrix.setPolyToPoly(srcPts, 0, dstPts, 0, 4)

        dstBmp = Bitmap.createBitmap(outW, outH, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(dstBmp)
        canvas.drawColor(Color.WHITE)
        canvas.drawBitmap(srcBmp, matrix, null)

        val outFile = File(outPath.removePrefix("file://"))
        outFile.parentFile?.mkdirs()
        FileOutputStream(outFile).use { fos ->
          dstBmp.compress(Bitmap.CompressFormat.JPEG, 92, fos)
        }
        promise.resolve(outFile.absolutePath)
      } catch (e: Exception) {
        promise.reject("WARP_ERROR", e.message ?: "Failed to warp perspective")
      } finally {
        try { srcBmp?.recycle() } catch (_: Exception) {}
        try { dstBmp?.recycle() } catch (_: Exception) {}
      }
    }.start()
  }

  @ReactMethod
  fun enhanceScannedImage(
    sourcePath: String,
    outPath: String,
    mode: String,
    promise: Promise
  ) {
    Thread {
      var srcBmp: Bitmap? = null
      var outBmp: Bitmap? = null
      try {
        srcBmp = BitmapFactory.decodeFile(sourcePath.removePrefix("file://"))
        if (srcBmp == null) {
          promise.reject("DECODE_ERROR", "Unable to decode scanned image")
          return@Thread
        }
        val w = srcBmp.width
        val h = srcBmp.height
        val pixels = IntArray(w * h)
        srcBmp.getPixels(pixels, 0, w, 0, 0, w, h)

        for (i in pixels.indices) {
          val p = pixels[i]
          val r = (p shr 16) and 0xFF
          val g = (p shr 8) and 0xFF
          val b = p and 0xFF
          when (mode) {
            "bw" -> {
              val lum = (0.299 * r + 0.587 * g + 0.114 * b).toInt()
              val v = if (lum > 142) 255 else 24
              pixels[i] = Color.rgb(v, v, v)
            }
            "shadow_remove", "whiteboard" -> {
              val contrast = if (mode == "whiteboard") 1.45f else 1.28f
              val nr = (((r - 128) * contrast) + 148).toInt().coerceIn(0, 255)
              val ng = (((g - 128) * contrast) + 148).toInt().coerceIn(0, 255)
              val nb = (((b - 128) * contrast) + 148).toInt().coerceIn(0, 255)
              pixels[i] = Color.rgb(nr, ng, nb)
            }
            else -> {
              // Auto document boost
              val nr = (((r - 128) * 1.18f) + 136).toInt().coerceIn(0, 255)
              val ng = (((g - 128) * 1.18f) + 136).toInt().coerceIn(0, 255)
              val nb = (((b - 128) * 1.18f) + 136).toInt().coerceIn(0, 255)
              pixels[i] = Color.rgb(nr, ng, nb)
            }
          }
        }
        outBmp = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
        outBmp.setPixels(pixels, 0, w, 0, 0, w, h)
        val outFile = File(outPath.removePrefix("file://"))
        outFile.parentFile?.mkdirs()
        FileOutputStream(outFile).use { fos ->
          outBmp.compress(Bitmap.CompressFormat.JPEG, 90, fos)
        }
        promise.resolve(outFile.absolutePath)
      } catch (e: Exception) {
        promise.reject("ENHANCE_ERROR", e.message ?: "Scan enhancement failed")
      } finally {
        try { srcBmp?.recycle() } catch (_: Exception) {}
        try { outBmp?.recycle() } catch (_: Exception) {}
      }
    }.start()
  }

  @ReactMethod
  fun recognizeTextFromImage(
    imagePath: String,
    language: String,
    promise: Promise
  ) {
    try {
      val file = File(imagePath.removePrefix("file://"))
      if (!file.exists()) {
        promise.reject("ENOENT", "Image file does not exist")
        return
      }
      val inputImage = InputImage.fromFilePath(reactContext, Uri.fromFile(file))
      val recognizer = if (language == "hi" || language == "mr" || language == "devanagari") {
        TextRecognition.getClient(DevanagariTextRecognizerOptions.Builder().build())
      } else {
        TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS)
      }
      recognizer.process(inputImage)
        .addOnSuccessListener { result ->
          val map = Arguments.createMap()
          map.putString("text", result.text)
          map.putInt("blockCount", result.textBlocks.size)
          recognizer.close()
          promise.resolve(map)
        }
        .addOnFailureListener { e ->
          recognizer.close()
          promise.reject("OCR_ERROR", e.message ?: "On-device OCR failed")
        }
    } catch (e: Exception) {
      promise.reject("OCR_ERROR", e.message ?: "Unable to initialize OCR")
    }
  }

  @ReactMethod
  fun vaultEncryptFile(
    sourcePath: String,
    destPath: String,
    passphrase: String,
    promise: Promise
  ) {
    Thread {
      try {
        val src = File(sourcePath.removePrefix("file://"))
        val dst = File(destPath.removePrefix("file://"))
        dst.parentFile?.mkdirs()

        val random = SecureRandom()
        val salt = ByteArray(16)
        val iv = ByteArray(12)
        random.nextBytes(salt)
        random.nextBytes(iv)

        val key = deriveAesKey(passphrase, salt)
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE, key, GCMParameterSpec(128, iv))

        val plainBytes = src.readBytes()
        val cipherBytes = cipher.doFinal(plainBytes)

        FileOutputStream(dst).use { out ->
          out.write("UFV1".toByteArray(Charsets.US_ASCII))
          out.write(salt)
          out.write(iv)
          out.write(cipherBytes)
        }
        promise.resolve(dst.absolutePath)
      } catch (e: Exception) {
        promise.reject("VAULT_ENCRYPT_ERROR", e.message ?: "Encryption failed")
      }
    }.start()
  }

  @ReactMethod
  fun vaultDecryptFile(
    sourcePath: String,
    destPath: String,
    passphrase: String,
    promise: Promise
  ) {
    Thread {
      try {
        val src = File(sourcePath.removePrefix("file://"))
        val dst = File(destPath.removePrefix("file://"))
        dst.parentFile?.mkdirs()

        val all = src.readBytes()
        if (all.size < 33) {
          promise.reject("VAULT_FORMAT", "Corrupted vault file")
          return@Thread
        }
        val magic = String(all, 0, 4, Charsets.US_ASCII)
        if (magic != "UFV1") {
          promise.reject("VAULT_FORMAT", "Unrecognized vault header")
          return@Thread
        }
        val salt = all.copyOfRange(4, 20)
        val iv = all.copyOfRange(20, 32)
        val payload = all.copyOfRange(32, all.size)

        val key = deriveAesKey(passphrase, salt)
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.DECRYPT_MODE, key, GCMParameterSpec(128, iv))
        val plainBytes = cipher.doFinal(payload)

        FileOutputStream(dst).use { out ->
          out.write(plainBytes)
        }
        promise.resolve(dst.absolutePath)
      } catch (_: javax.crypto.AEADBadTagException) {
        promise.reject("INVALID_PASSWORD", "Incorrect vault PIN or password")
      } catch (e: Exception) {
        promise.reject("VAULT_DECRYPT_ERROR", e.message ?: "Decryption failed")
      }
    }.start()
  }

  private fun deriveAesKey(passphrase: String, salt: ByteArray): SecretKeySpec {
    val factory = SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256")
    val spec = PBEKeySpec(passphrase.toCharArray(), salt, 120_000, 256)
    val secret = factory.generateSecret(spec)
    return SecretKeySpec(secret.encoded, "AES")
  }

  @ReactMethod
  fun isBiometricAvailable(promise: Promise) {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
      val hasFingerprint = reactContext.packageManager.hasSystemFeature(
        android.content.pm.PackageManager.FEATURE_FINGERPRINT
      )
      promise.resolve(hasFingerprint)
    } else {
      promise.resolve(false)
    }
  }

  @ReactMethod
  fun authenticateBiometric(title: String, subtitle: String, promise: Promise) {
    val activity: Activity? = reactContext.currentActivity
    if (activity == null) {
      promise.reject("NO_ACTIVITY", "No active window for biometric prompt")
      return
    }
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.P) {
      promise.reject("UNSUPPORTED", "BiometricPrompt requires Android 9+")
      return
    }
    activity.runOnUiThread {
      try {
        val prompt = BiometricPrompt.Builder(activity)
          .setTitle(title)
          .setSubtitle(subtitle)
          .setNegativeButton("Use PIN", activity.mainExecutor) { _, _ ->
            promise.resolve(false)
          }
          .build()
        prompt.authenticate(
          CancellationSignal(),
          activity.mainExecutor,
          object : BiometricPrompt.AuthenticationCallback() {
            override fun onAuthenticationSucceeded(result: BiometricPrompt.AuthenticationResult) {
              promise.resolve(true)
            }

            override fun onAuthenticationError(errorCode: Int, errString: CharSequence) {
              promise.resolve(false)
            }

            override fun onAuthenticationFailed() {}
          }
        )
      } catch (e: Exception) {
        promise.reject("BIOMETRIC_ERROR", e.message ?: "Biometric authentication failed")
      }
    }
  }

  @ReactMethod
  fun printPdf(filePath: String, jobName: String, promise: Promise) {
    val activity = reactContext.currentActivity
    if (activity == null) {
      promise.reject("NO_ACTIVITY", "No active window for printing")
      return
    }
    activity.runOnUiThread {
      try {
        val printManager = activity.getSystemService(Context.PRINT_SERVICE) as PrintManager
        val cleanPath = filePath.removePrefix("file://")
        val adapter = object : PrintDocumentAdapter() {
          override fun onLayout(
            oldAttributes: PrintAttributes?,
            newAttributes: PrintAttributes,
            cancellationSignal: CancellationSignal?,
            callback: LayoutResultCallback,
            extras: android.os.Bundle?
          ) {
            if (cancellationSignal?.isCanceled == true) {
              callback.onLayoutCancelled()
              return
            }
            val info = PrintDocumentInfo.Builder(jobName)
              .setContentType(PrintDocumentInfo.CONTENT_TYPE_DOCUMENT)
              .build()
            callback.onLayoutFinished(info, true)
          }

          override fun onWrite(
            pages: Array<PageRange>,
            destination: ParcelFileDescriptor,
            cancellationSignal: CancellationSignal?,
            callback: WriteResultCallback
          ) {
            try {
              FileInputStream(File(cleanPath)).use { input ->
                FileOutputStream(destination.fileDescriptor).use { output ->
                  input.copyTo(output)
                }
              }
              callback.onWriteFinished(arrayOf(PageRange.ALL_PAGES))
            } catch (e: Exception) {
              callback.onWriteFailed(e.message)
            }
          }
        }
        printManager.print(jobName, adapter, null)
        promise.resolve(true)
      } catch (e: Exception) {
        promise.reject("PRINT_ERROR", e.message ?: "Print failed")
      }
    }
  }

  @ReactMethod
  fun printHtml(htmlContent: String, jobName: String, promise: Promise) {
    val activity = reactContext.currentActivity
    if (activity == null) {
      promise.reject("NO_ACTIVITY", "No active window for printing")
      return
    }
    activity.runOnUiThread {
      try {
        val webView = WebView(activity)
        webView.settings.javaScriptEnabled = false
        webView.settings.allowFileAccess = false
        webView.webViewClient = object : WebViewClient() {
          override fun onPageFinished(view: WebView, url: String) {
            val printManager = activity.getSystemService(Context.PRINT_SERVICE) as PrintManager
            val adapter = view.createPrintDocumentAdapter(jobName)
            printManager.print(jobName, adapter, PrintAttributes.Builder().build())
            promise.resolve(true)
          }
        }
        webView.loadDataWithBaseURL(null, htmlContent, "text/html", "UTF-8", null)
      } catch (e: Exception) {
        promise.reject("PRINT_ERROR", e.message ?: "Print failed")
      }
    }
  }

  companion object {
    private const val REQUEST_CAMERA_CAPTURE = 4102
  }
}
