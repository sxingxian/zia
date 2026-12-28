package studio.midnightpoetry.video

import android.content.Context
import android.graphics.Bitmap
import android.media.MediaMetadataRetriever
import android.net.Uri
import android.os.Handler
import android.os.Looper
import androidx.annotation.OptIn
import androidx.media3.common.MediaItem
import androidx.media3.common.MimeTypes
import androidx.media3.common.util.UnstableApi
import androidx.media3.effect.Presentation
import androidx.media3.transformer.Composition
import androidx.media3.transformer.DefaultEncoderFactory
import androidx.media3.transformer.EditedMediaItem
import androidx.media3.transformer.EditedMediaItemSequence
import androidx.media3.transformer.Effects
import androidx.media3.transformer.ExportException
import androidx.media3.transformer.ExportResult
import androidx.media3.transformer.InAppMp4Muxer
import androidx.media3.transformer.ProgressHolder
import androidx.media3.transformer.Transformer
import androidx.media3.transformer.VideoEncoderSettings
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.records.Field
import expo.modules.kotlin.records.Record
import java.io.File

class How : Record {
  @Field val from: Double = 0.0 // milliseconds
  @Field val until: Double = 0.0
  @Field val short: Int? = null // the shorter side. Null: as it is
  @Field val square: Boolean = false // cut to its middle
  @Field val rate: Int? = null // bits a second. Null: the pictures stay as they are, if that is possible
}

@OptIn(UnstableApi::class)
class ZiaVideoModule : Module() {
  private val context: Context get() = requireNotNull(appContext.reactContext)
  private val main = Handler(Looper.getMainLooper())
  private var now: Pair<Transformer, Promise>? = null // one at a time

  override fun definition() = ModuleDefinition {
    Name("ZiaVideo")
    Events("step")

    AsyncFunction("look") { uri: String ->
      open(uri) { r ->
        val n = { key: Int -> r.extractMetadata(key)?.toLongOrNull() ?: 0 }
        val turned = n(MediaMetadataRetriever.METADATA_KEY_VIDEO_ROTATION) % 180 != 0L
        val (w, h) = n(MediaMetadataRetriever.METADATA_KEY_VIDEO_WIDTH) to n(MediaMetadataRetriever.METADATA_KEY_VIDEO_HEIGHT)
        val bytes = context.contentResolver.openAssetFileDescriptor(Uri.parse(uri), "r")?.use { it.length } ?: 0
        mapOf("ms" to n(MediaMetadataRetriever.METADATA_KEY_DURATION), "w" to if (turned) h else w, "h" to if (turned) w else h, "bytes" to bytes)
      }
    }

    // Pictures out of it, as files in this folder. side: the longest
    AsyncFunction("frames") { uri: String, times: List<Double>, side: Int, folder: String ->
      open(uri) { r ->
        times.mapIndexedNotNull { i, ms ->
          val whole = r.getFrameAtTime((ms * 1000).toLong(), MediaMetadataRetriever.OPTION_CLOSEST_SYNC) ?: return@mapIndexedNotNull null
          val k = minOf(1f, side.toFloat() / maxOf(whole.width, whole.height))
          val small = if (k < 1) Bitmap.createScaledBitmap(whole, maxOf(1, (whole.width * k).toInt()), maxOf(1, (whole.height * k).toInt()), true) else whole
          val f = File(folder, "$i.jpg")
          f.outputStream().use { small.compress(Bitmap.CompressFormat.JPEG, 90, it) }
          if (small !== whole) small.recycle()
          val made = mapOf("uri" to Uri.fromFile(f).toString(), "w" to (whole.width * k).toInt(), "h" to (whole.height * k).toInt())
          whole.recycle()
          made
        }
      }
    }

    AsyncFunction("make") { uri: String, path: String, how: How, promise: Promise -> make(uri, path, how, promise) }.runOnQueue(Queues.MAIN)
    AsyncFunction("stop") { end()?.let { (t, p) -> t.cancel(); p.reject(CodedException("ERR_STOPPED", "stopped", null)) } }.runOnQueue(Queues.MAIN)
    OnDestroy { main.post { end()?.first?.cancel() } }
  }

  private fun <T> open(uri: String, f: (MediaMetadataRetriever) -> T): T {
    val r = MediaMetadataRetriever()
    try { r.setDataSource(context, Uri.parse(uri)); return f(r) } finally { r.release() }
  }
  private fun end() = now.also { now = null }

  private fun make(uri: String, path: String, how: How, promise: Promise) {
    if (now != null) return promise.reject(CodedException("ERR_BUSY", "busy", null))
    val clip = MediaItem.ClippingConfiguration.Builder().setStartPositionMs(how.from.toLong()).apply { if (how.until > 0) setEndPositionMs(how.until.toLong()) }.build()
    val short = how.short
    val look = when {
      short == null -> null
      how.square -> Presentation.createForWidthAndHeight(short, short, Presentation.LAYOUT_SCALE_TO_FIT_WITH_CROP)
      else -> Presentation.createForShortSide(short).copyWithUnsetSideRoundedTo(2)
    }
    val item = EditedMediaItem.Builder(MediaItem.Builder().setUri(uri).setClippingConfiguration(clip).build())
      .setEffects(Effects(emptyList(), listOfNotNull(look))).build()
    // every phone of the family has to show it, so no colours that only some screens have
    val whole = Composition.Builder(EditedMediaItemSequence.Builder(item).build()).setHdrMode(Composition.HDR_MODE_TONE_MAP_HDR_TO_SDR_USING_OPEN_GL).build()
    val t = Transformer.Builder(context)
      .setMuxerFactory(InAppMp4Muxer.Factory { it.clear() }) // where and when it was taken, and by which phone, stays here
      .apply {
        how.rate?.let { rate ->
          setVideoMimeType(MimeTypes.VIDEO_H264).setAudioMimeType(MimeTypes.AUDIO_AAC)
          setEncoderFactory(DefaultEncoderFactory.Builder(context).setRequestedVideoEncoderSettings(VideoEncoderSettings.Builder().setBitrate(rate).build()).build())
        }
      }
      .addListener(object : Transformer.Listener {
        override fun onCompleted(composition: Composition, result: ExportResult) { end()?.second?.resolve(null) }
        override fun onError(composition: Composition, result: ExportResult, e: ExportException) { end()?.second?.reject(CodedException("ERR_VIDEO", e.errorCodeName, e)) }
      })
      .build()
    now = t to promise
    try { t.start(whole, path) } catch (e: Exception) { end(); return promise.reject(CodedException("ERR_VIDEO", e.message, e)) }
    val step = ProgressHolder()
    main.post(object : Runnable {
      override fun run() {
        if (now?.first !== t) return
        if (t.getProgress(step) == Transformer.PROGRESS_STATE_AVAILABLE) sendEvent("step", mapOf("done" to step.progress / 100.0))
        main.postDelayed(this, 250)
      }
    })
  }
}
