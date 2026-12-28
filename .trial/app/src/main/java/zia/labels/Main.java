package zia.labels;
import android.app.Activity; import android.graphics.*; import android.os.*; import java.io.*; import java.util.zip.*;
import org.maplibre.android.MapLibre; import org.maplibre.android.camera.CameraPosition; import org.maplibre.android.geometry.LatLng; import org.maplibre.android.maps.*;
public class Main extends Activity {
  void lay(String zip, File to) throws Exception {
    try (ZipInputStream z = new ZipInputStream(getAssets().open(zip))) {
      for (ZipEntry e; (e = z.getNextEntry()) != null; ) { if (e.isDirectory()) continue; File f = new File(to, e.getName()); f.getParentFile().mkdirs(); try (FileOutputStream o = new FileOutputStream(f)) { z.transferTo(o); } }
    }
  }
  String style(String tiles) throws Exception {
    String s = new String(getAssets().open("style.json").readAllBytes(), "UTF-8");
    return s.replace("@T@", "file://" + getCacheDir() + "/flat/tiles" + tiles).replace("@L@", "file://" + getCacheDir() + "/flat/letters");
  }
  @Override protected void onCreate(Bundle b) {
    super.onCreate(b);
    try { lay("tiles.zip", new File(getCacheDir(), "flat/tiles")); lay("letters.zip", new File(getCacheDir(), "flat/letters")); } catch (Exception e) { throw new RuntimeException(e); }
    MapLibre.getInstance(this);
    boolean texture = getIntent().getBooleanExtra("texture", false);
    MapView v = new MapView(this, MapLibreMapOptions.createFromAttributes(this).textureMode(texture)); setContentView(v); v.onCreate(b); v.onStart(); v.onResume();
    v.addOnGlyphsLoadedListener((f, r, e) -> android.util.Log.i("LABELS", "glyphs loaded " + String.join(",", f) + " " + r));
    v.addOnGlyphsErrorListener((f, r, e) -> android.util.Log.e("LABELS", "glyphs failed " + String.join(",", f) + " " + r));
    v.addOnShaderCompileFailedListener((i, t, d) -> android.util.Log.e("LABELS", "shader failed " + i + " " + t + " " + d));
    v.getMapAsync(m -> {
      m.setCameraPosition(new CameraPosition.Builder().target(new LatLng(1.2905, 103.8515)).zoom(16).build());
      try {
        Bitmap dot = Bitmap.createBitmap(60, 60, Bitmap.Config.ARGB_8888); new Canvas(dot).drawColor(Color.RED);
        Style.OnStyleLoaded ok = s -> { s.addImage("dot", dot); android.util.Log.i("LABELS", "style loaded"); };
        m.setStyle(new Style.Builder().fromJson(style("")), ok);
        new Handler(Looper.getMainLooper()).postDelayed(() -> { try { m.setStyle(new Style.Builder().fromJson(style("/.")), ok); } catch (Exception e) { throw new RuntimeException(e); } }, 40_000);
      } catch (Exception e) { throw new RuntimeException(e); }
    });
  }
}
