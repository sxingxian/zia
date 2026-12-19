# Zia brand marks, rendered in Cycles (Blender as a Python module: pip install bpy).
# usage: python marks.py <cairn|beacon> <light|dark> <out.png> [size] [samples]
# cairn = the Zia logo and app icon (three stones); beacon = the map marker.
import bpy, math, sys
from mathutils import Vector
a = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else sys.argv[1:]
KIND, MODE, OUT = a[0], a[1], a[2]
SIZE = int(a[3]) if len(a) > 3 else 640; SPP = int(a[4]) if len(a) > 4 else 64
lin = lambda h: tuple((int(h[i:i+2], 16) / 255) ** 2.2 for i in (1, 3, 5)) + (1,)
TEAL, MINT, AMBER, NIGHT = '#0E8F79', '#5EE6C8', '#FFB86B', '#0C0D16'
GLOW = '#FF9A3C'

bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
sc.render.engine = 'CYCLES'; sc.cycles.samples = SPP; sc.cycles.use_denoising = True
sc.render.resolution_x = sc.render.resolution_y = SIZE
sc.view_settings.view_transform = 'Standard'
sc.render.film_transparent = True; sc.render.image_settings.color_mode = 'RGBA'
w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True
bgn = w.node_tree.nodes['Background']
bgn.inputs[0].default_value = lin('#F4F7F6') if MODE == 'light' else lin('#1A1C2E'); bgn.inputs[1].default_value = 0.6 if MODE == 'light' else 0.35

def mat(name, hexc, rough=0.32, coat=0.6, emit=0.0, trans=0.0, ior=1.45):
    m = bpy.data.materials.new(name); m.use_nodes = True; p = m.node_tree.nodes['Principled BSDF']
    p.inputs['Base Color'].default_value = lin(hexc); p.inputs['Roughness'].default_value = rough
    p.inputs['Coat Weight'].default_value = coat; p.inputs['Coat Roughness'].default_value = 0.08
    p.inputs['Transmission Weight'].default_value = trans; p.inputs['IOR'].default_value = ior
    if emit: p.inputs['Emission Color'].default_value = lin(hexc); p.inputs['Emission Strength'].default_value = emit
    return m

def put(ob, m):
    ob.data.materials.append(m)
    if hasattr(ob.data, 'polygons'):
        for p in ob.data.polygons: p.use_smooth = True
    return ob

def slab(pts, depth, bevel, m, name='slab', y=0.0):
    """2D outline (x,z) extruded toward the camera (along -y) with rounded edges."""
    cu = bpy.data.curves.new(name, 'CURVE'); cu.dimensions = '2D'; cu.fill_mode = 'BOTH'
    sp = cu.splines.new('POLY'); sp.points.add(len(pts) - 1)
    for i, (x, z) in enumerate(pts): sp.points[i].co = (x, z, 0, 1)
    sp.use_cyclic_u = True
    cu.extrude = depth; cu.bevel_depth = bevel; cu.bevel_resolution = 6
    ob = bpy.data.objects.new(name, cu); sc.collection.objects.link(ob)
    ob.rotation_euler = (math.pi / 2, 0, 0); ob.location = (0, y, 0)
    return put(ob, m)

def rrect(w, h, r, cx=0, cz=0, n=8):
    pts = []
    for (sx, sz, a0) in ((1, 1, 0), (-1, 1, 90), (-1, -1, 180), (1, -1, 270)):
        ox, oz = cx + sx * (w / 2 - r), cz + sz * (h / 2 - r)
        for i in range(n + 1):
            t = math.radians(a0 + 90 * i / n); pts.append((ox + r * math.cos(t), oz + r * math.sin(t)))
    return pts

def sphere(r, loc, m, scale=(1, 1, 1)):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=64, ring_count=32, radius=r, location=loc)
    ob = bpy.context.object; ob.scale = scale; return put(ob, m)

def ground(z):
    bpy.ops.mesh.primitive_plane_add(size=20, location=(0, 0, z)); g = bpy.context.object
    g.is_shadow_catcher = True; return g

# light rig: soft key top-left-front, rim from behind-right, low fill
def area(loc, energy, size, color=(1, 1, 1)):
    l = bpy.data.lights.new('l', 'AREA'); l.energy = energy; l.size = size; l.color = color
    ob = bpy.data.objects.new('l', l); sc.collection.objects.link(ob); ob.location = loc
    ob.rotation_euler = (Vector((0, 0, 0)) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler(); return ob
area((-3, -4, 5), 560, 4); area((4, 3, 3), 380, 3); area((3, -5, -1), 70, 5)

cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); sc.collection.objects.link(cam); sc.camera = cam
cam.data.type = 'ORTHO'; cam.data.ortho_scale = 3.2
def look(elev=14, azim=-16, target=(0, 0, 0)):
    d = 12; e, z = math.radians(elev), math.radians(azim); t = Vector(target)
    cam.location = t + Vector((d * math.cos(e) * math.sin(z), -d * math.cos(e) * math.cos(z), d * math.sin(e)))
    cam.rotation_euler = (t - cam.location).to_track_quat('-Z', 'Y').to_euler()

if KIND == 'beacon':
    # map marker: frosted teal glass pin with one warm light at its heart
    pts = []
    R, cz, tip = 0.78, 0.30, -1.15
    ang = math.acos(R / (cz - tip))  # tangent points from tip to circle
    a0 = -math.pi / 2 + ang; a1 = 3 * math.pi / 2 - ang
    for i in range(80):
        t = a0 + (a1 - a0) * i / 79; pts.append((R * math.cos(t), cz + R * math.sin(t)))
    pts.append((0, tip))
    slab(pts, 0.30, 0.16, mat('glass', MINT, rough=0.22, coat=1, trans=1.0, ior=1.35), 'pin')
    sphere(0.3, (0, -0.36, cz), mat('core', GLOW, emit=0.9))
    ground(-1.32); look(10, -14, (0, 0, -0.1))
elif KIND == 'cairn':
    # three stones that only stand together: a trail marker for the safe way home
    sphere(0.82, (0, 0, -0.62), mat('s1', TEAL, rough=0.34), (1.0, 0.95, 0.46))
    s2 = sphere(0.58, (0.08, 0, 0.0), mat('s2', MINT, rough=0.3), (1.0, 0.95, 0.52)); s2.rotation_euler = (0, math.radians(-6), 0)
    s3 = sphere(0.36, (-0.04, 0, 0.46), mat('s3', '#FFA552', rough=0.3), (1.0, 0.95, 0.62)); s3.rotation_euler = (0, math.radians(8), 0)
    ground(-0.98); look(8, -12, (0, 0, -0.18))
bpy.context.view_layer.update()
sc.render.filepath = OUT; bpy.ops.render.render(write_still=True)
