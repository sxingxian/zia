package studio.midnightpoetry.film

import android.content.ContentValues
import android.media.MediaCodec
import android.media.MediaCodecInfo
import android.media.MediaFormat
import android.media.MediaMuxer
import android.net.Uri
import android.os.Build
import android.provider.MediaStore
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File

class ZiaFilmModule : Module() {
  private var film: Film? = null

  override fun definition() = ModuleDefinition {
    Name("ZiaFilm")
    Constant("canSave") { Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q } // before that it takes a permission for all files

    AsyncFunction("start") { uri: String, wide: Int, high: Int, fps: Int ->
      film?.drop()
      film = Film(inside(uri), wide, high, fps)
    }
    // red, green, blue and alpha of each dot, from the top. A ByteArray is copied before it gets here: a Uint8Array would be asked
    // for its size on this thread, while JavaScript runs on its own, and that ends the app
    AsyncFunction("add") { dots: ByteArray -> (film ?: error("no film")).add(dots) }
    AsyncFunction("finish") { (film ?: error("no film")).finish(); film = null }
    AsyncFunction("drop") { film?.drop(); film = null }

    AsyncFunction("save") { uri: String, name: String ->
      val from = inside(uri)
      check(Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q)
      val all = (appContext.reactContext ?: error("closed")).contentResolver
      val about = ContentValues().apply {
        put(MediaStore.Video.Media.DISPLAY_NAME, name)
        put(MediaStore.Video.Media.MIME_TYPE, "video/mp4")
        put(MediaStore.Video.Media.RELATIVE_PATH, "Movies/Zia")
        put(MediaStore.Video.Media.IS_PENDING, 1)
      }
      val to = all.insert(MediaStore.Video.Media.EXTERNAL_CONTENT_URI, about) ?: error("no room")
      try {
        all.openOutputStream(to)!!.use { out -> from.inputStream().use { it.copyTo(out) } }
        all.update(to, ContentValues().apply { put(MediaStore.Video.Media.IS_PENDING, 0) }, null, null)
      } catch (e: Exception) { all.delete(to, null, null); throw e }
    }
    OnDestroy { film?.drop(); film = null }
  }

  // Only files in the app's own cache
  private fun inside(uri: String): File {
    val file = File(Uri.parse(uri).path ?: error("path")).canonicalFile
    val cache = (appContext.reactContext ?: error("closed")).cacheDir.canonicalFile
    require(file.startsWith(cache)) { "path" }
    return file
  }
}

private class Film(private val file: File, private val wide: Int, private val high: Int, private val fps: Int) {
  private val codec = MediaCodec.createEncoderByType(MediaFormat.MIMETYPE_VIDEO_AVC)
  private val muxer: MediaMuxer
  private val info = MediaCodec.BufferInfo()
  private var track = -1
  private var count = 0L
  private var over = false

  init {
    require(wide % 2 == 0 && high % 2 == 0)
    val format = MediaFormat.createVideoFormat(MediaFormat.MIMETYPE_VIDEO_AVC, wide, high).apply {
      setInteger(MediaFormat.KEY_COLOR_FORMAT, MediaCodecInfo.CodecCapabilities.COLOR_FormatYUV420Flexible)
      setInteger(MediaFormat.KEY_BIT_RATE, 10_000_000)
      setInteger(MediaFormat.KEY_FRAME_RATE, fps)
      setInteger(MediaFormat.KEY_I_FRAME_INTERVAL, 1)
      setInteger(MediaFormat.KEY_COLOR_STANDARD, MediaFormat.COLOR_STANDARD_BT709)
      setInteger(MediaFormat.KEY_COLOR_RANGE, MediaFormat.COLOR_RANGE_LIMITED)
      setInteger(MediaFormat.KEY_COLOR_TRANSFER, MediaFormat.COLOR_TRANSFER_SDR_VIDEO)
    }
    file.delete()
    muxer = try {
      codec.configure(format, null, null, MediaCodec.CONFIGURE_FLAG_ENCODE)
      codec.start()
      MediaMuxer(file.path, MediaMuxer.OutputFormat.MUXER_OUTPUT_MPEG_4)
    } catch (e: Exception) { codec.release(); throw e }
  }

  fun add(dots: ByteArray) {
    require(dots.size == wide * high * 4) { "size" }
    val at = input()
    val image = codec.getInputImage(at) ?: error("no picture")
    paint(dots, image)
    codec.queueInputBuffer(at, 0, wide * high * 3 / 2, time(), 0)
    count++
    drain(false)
  }

  fun finish() {
    try {
      codec.queueInputBuffer(input(), 0, 0, time(), MediaCodec.BUFFER_FLAG_END_OF_STREAM)
      drain(true)
      muxer.stop()
    } catch (e: Exception) { file.delete(); throw e } finally { free() }
  }

  fun drop() { free(); file.delete() }

  private fun free() {
    if (over) return
    over = true
    runCatching { codec.stop() }
    codec.release()
    runCatching { muxer.release() }
  }

  private fun time() = count * 1_000_000 / fps

  private fun input(): Int {
    val end = System.nanoTime() + 10_000_000_000
    while (System.nanoTime() < end) {
      val at = codec.dequeueInputBuffer(10_000)
      if (at >= 0) return at
      drain(false)
    }
    error("slow")
  }

  private fun drain(all: Boolean) {
    val end = System.nanoTime() + 10_000_000_000
    while (true) {
      val at = codec.dequeueOutputBuffer(info, if (all) 10_000 else 0)
      if (at == MediaCodec.INFO_TRY_AGAIN_LATER) { if (!all) return; check(System.nanoTime() < end) { "slow" }; continue }
      if (at == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) { track = muxer.addTrack(codec.outputFormat); muxer.start(); continue }
      if (at < 0) continue
      val part = codec.getOutputBuffer(at)
      if (part != null && info.size > 0 && info.flags and MediaCodec.BUFFER_FLAG_CODEC_CONFIG == 0) muxer.writeSampleData(track, part, info)
      codec.releaseOutputBuffer(at, false)
      if (info.flags and MediaCodec.BUFFER_FLAG_END_OF_STREAM != 0) return
    }
  }

  // BT.709, 16 to 235: what every player takes a film of this size for
  private fun paint(dots: ByteArray, image: android.media.Image) {
    val (py, pu, pv) = image.planes
    val light = ByteArray(wide)
    for (y in 0 until high) {
      var at = y * wide * 4
      for (x in 0 until wide) {
        val r = dots[at].toInt() and 255; val g = dots[at + 1].toInt() and 255; val b = dots[at + 2].toInt() and 255
        light[x] = (16 + ((11_966 * r + 40_254 * g + 4_064 * b + 32_768) shr 16)).toByte()
        at += 4
      }
      py.buffer.position(y * py.rowStride)
      py.buffer.put(light)
    }
    // the colour of four dots together. A row is put as a whole: U and V may lie in each other's gaps, so what is between them is kept
    val row = wide / 2
    for ((plane, which) in listOf(pu to 0, pv to 1)) {
      val step = plane.pixelStride
      val line = ByteArray((row - 1) * step + 1)
      for (y in 0 until high / 2) {
        val start = y * plane.rowStride
        if (step > 1) { plane.buffer.position(start); plane.buffer.get(line) }
        var a = y * 2 * wide * 4
        var c = a + wide * 4
        for (x in 0 until row) {
          val r = (dots[a].toInt() and 255) + (dots[a + 4].toInt() and 255) + (dots[c].toInt() and 255) + (dots[c + 4].toInt() and 255)
          val g = (dots[a + 1].toInt() and 255) + (dots[a + 5].toInt() and 255) + (dots[c + 1].toInt() and 255) + (dots[c + 5].toInt() and 255)
          val b = (dots[a + 2].toInt() and 255) + (dots[a + 6].toInt() and 255) + (dots[c + 2].toInt() and 255) + (dots[c + 6].toInt() and 255)
          val v = if (which == 0) -6_596 * r - 22_189 * g + 28_785 * b else 28_785 * r - 26_145 * g - 2_640 * b
          line[x * step] = (128 + ((v + 131_072) shr 18)).toByte()
          a += 8; c += 8
        }
        plane.buffer.position(start)
        plane.buffer.put(line)
      }
    }
  }
}
