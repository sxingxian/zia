# Zia glass beacon, rendered in Cycles (Blender as a Python module: pip install bpy).
# usage: python beacon.py <backdrop.png> <out.png> heart '#FF4D7A' [size] [samples] [transparent]
# The final mark uses env: NEW=roof PK=1.8 PZ=-0.03 PY=-0.07 RS=0.31 RZ=0.35 RY=-0.04
#   in-app / landing mark: add "transparent";  phone icons: GLASSBG=frosted over brand/renders/glass-*.png
#   (dark icon also WORLD=0.2)
import bpy, bmesh, math, sys, os
from mathutils import Vector
a = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else sys.argv[1:]
BG, OUT, INNER, HEX = a[0], a[1], a[2], a[3]
SIZE = int(a[4]) if len(a) > 4 else 1024
SPP = int(a[5]) if len(a) > 5 else 48
rgb = lambda h: tuple(int(h[i:i+2], 16) / 255 for i in (1, 3, 5))
lin = lambda c: tuple(x ** 2.2 for x in c) + (1,)

bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
sc.render.engine = 'CYCLES'; sc.cycles.samples = SPP; sc.cycles.use_denoising = True
sc.cycles.max_bounces = 16; sc.cycles.transmission_bounces = 16; sc.cycles.glossy_bounces = 8
sc.render.resolution_x = sc.render.resolution_y = SIZE
sc.view_settings.view_transform = 'Standard'
TRANSP = len(a) > 6 and a[6] == 'transparent'
sc.render.film_transparent = TRANSP
sc.cycles.film_transparent_glass = TRANSP
sc.render.image_settings.color_mode = 'RGBA'

# camera: orthographic, square frame of width 2.0 units
cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); sc.collection.objects.link(cam); sc.camera = cam
cam.data.type = 'ORTHO'; cam.data.ortho_scale = 2.0
cam.location = (0, -6, 0); cam.rotation_euler = (math.pi / 2, 0, 0)

# backdrop: emission plane with the gradient image
bpy.ops.mesh.primitive_plane_add(size=2.0, location=(0, 1.5, 0), rotation=(math.pi / 2, 0, 0))
bd = bpy.context.object
m = bpy.data.materials.new('bd'); m.use_nodes = True; nt = m.node_tree; nt.nodes.clear()
tex = nt.nodes.new('ShaderNodeTexImage'); tex.image = bpy.data.images.load(BG)
em = nt.nodes.new('ShaderNodeEmission'); out = nt.nodes.new('ShaderNodeOutputMaterial')
nt.links.new(tex.outputs[0], em.inputs[0]); nt.links.new(em.outputs[0], out.inputs[0]); bd.data.materials.append(m)
# backdrop only seen directly / through glass; it should not light the scene much
bd.visible_diffuse = False
bd.hide_render = TRANSP

# pin: deformed UV sphere -> teardrop with a pointed tip
bpy.ops.mesh.primitive_uv_sphere_add(segments=96, ring_count=64, radius=1)
pin = bpy.context.object
for v in pin.data.vertices:
    x, y, z = v.co
    if z < 0:
        t = -z
        k = (1 - t) ** 0.55 if t < 1 else 0
        r = math.sqrt(max(0, 1 - z * z))
        ang = math.atan2(y, x)
        rr = r * (0.35 + 0.65 * k) if t < 0.999 else 0
        rr = rr * (1 - t ** 3) ** 0.5
        x, y, z = rr * math.cos(ang), rr * math.sin(ang), -t * float(os.environ.get('TIP', '1.75'))
    v.co = (x, y * float(os.environ.get('DEPTH', '0.62')), z)
for p in pin.data.polygons: p.use_smooth = True
S = 0.5
pin.scale = (S, S, S); pin.location = (0, 0, 0.16)
bpy.ops.object.transform_apply(scale=True)
g = bpy.data.materials.new('glass'); g.use_nodes = True
b = g.node_tree.nodes['Principled BSDF']
import os
TINT = os.environ.get('TINT')
b.inputs['Base Color'].default_value = lin(rgb(TINT)) if TINT else (0.96, 0.97, 1.0, 1)
b.inputs['Transmission Weight'].default_value = 1.0
b.inputs['Roughness'].default_value = float(os.environ.get('ROUGH', '0.04'))
if os.environ.get('FILM'): b.inputs['Thin Film Thickness'].default_value = float(os.environ['FILM']); b.inputs['Thin Film IOR'].default_value = 1.5
b.inputs['IOR'].default_value = 1.35
b.inputs['Coat Weight'].default_value = 0.6
if TINT: b.inputs['Coat Tint'].default_value = lin(rgb(TINT))
pin.data.materials.append(g)

# inner object
def candy(name, hexc, emit=0.3):
    mm = bpy.data.materials.new(name); mm.use_nodes = True; bb = mm.node_tree.nodes['Principled BSDF']
    bb.inputs['Base Color'].default_value = lin(rgb(hexc)); bb.inputs['Roughness'].default_value = 0.15
    bb.inputs['Coat Weight'].default_value = 1.0; bb.inputs['Coat Roughness'].default_value = 0.03
    bb.inputs['Emission Color'].default_value = lin(rgb(hexc)); bb.inputs['Emission Strength'].default_value = emit
    return mm
def ball(loc, r, mat):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=48, ring_count=32, radius=r, location=loc)
    o = bpy.context.object
    for p in o.data.polygons: p.use_smooth = True
    o.data.materials.append(mat); return o
if INNER == 'beads':
    ball((-0.09, 0, 0.26), 0.15, candy('m1', os.environ.get('B1', '#5EE6C8')))
    ball((0.15, -0.02, 0.2), 0.115, candy('m2', os.environ.get('B2', '#FFB45C')))
    ball((0.0, -0.05, 0.03), 0.085, candy('m3', HEX))
    INNER = 'done'
if INNER == 'globe':
    # tiny home on a snowy mound with a glowing window, plus sparkles
    ball((0, 0, 0.0), 0.24, candy('snow', '#FFFFFF', 0.05)).scale = (1.25, 0.8, 0.45)
    bm = bmesh.new(); prof = [(-0.5, -0.5), (0.5, -0.5), (0.5, 0.15), (0, 0.65), (-0.5, 0.15)]
    vs = [bm.verts.new((x, -0.25, y)) for x, y in prof]; f = bm.faces.new(vs)
    r = bmesh.ops.extrude_face_region(bm, geom=[f]); bmesh.ops.translate(bm, vec=(0, 0.5, 0), verts=[e for e in r['geom'] if isinstance(e, bmesh.types.BMVert)])
    me = bpy.data.meshes.new('h'); bm.to_mesh(me); h = bpy.data.objects.new('h', me); sc.collection.objects.link(h)
    h.modifiers.new('b', 'BEVEL').width = 0.08
    h.scale = (0.22, 0.22, 0.22); h.location = (0, 0, 0.2); me.materials.append(candy('wall', HEX, 0.1))
    bpy.ops.mesh.primitive_cube_add(size=0.075, location=(0, -0.06, 0.18)); w = bpy.context.object; w.data.materials.append(candy('win', '#FFD27A', 6))
    for (x, z) in [(-0.2, 0.45), (0.21, 0.4), (0.06, 0.55), (-0.24, 0.25), (0.25, 0.2), (-0.05, 0.38)]:
        ball((x, 0, z), 0.018, candy('sp', '#FFFFFF', 3))
    INNER = 'done'

def shape2d(name, pts, extrude=0.12, bevel=0.1):
    # pts: [((x, y), 'VECTOR'|'AUTO'), ...] closed bezier, extruded and bevelled so it looks puffy
    cu = bpy.data.curves.new(name, 'CURVE'); cu.dimensions = '2D'; cu.fill_mode = 'BOTH'
    sp = cu.splines.new('BEZIER'); sp.bezier_points.add(len(pts) - 1)
    for bp, ((x, y), ht) in zip(sp.bezier_points, pts):
        bp.co = (x, y, 0); bp.handle_left_type = bp.handle_right_type = ht
    sp.use_cyclic_u = True; cu.extrude = extrude; cu.bevel_depth = bevel; cu.bevel_resolution = 8
    o = bpy.data.objects.new(name, cu); sc.collection.objects.link(o); o.rotation_euler = (math.pi / 2, 0, 0); return o
def place(o, s, z, x=0.0, y=0.0):
    o.scale = (s, s, s); o.location = (x, y, z); return o
def family_dots(z0, scale=1.0, cols=('#FFFFFF', '#FFFFFF', '#FFFFFF'), y=-0.09):
    # three members: grown-up, grown-up, little one
    for (dx, dz, r), c in zip([(-0.075, 0.03, 0.045), (0.075, 0.03, 0.045), (0, -0.045, 0.033)], cols):
        ball((dx * scale, y, z0 + dz * scale), r * scale, candy('dot' + c, c, 0.4))
SHIELD = [((0, 1.0), 'VECTOR'), ((0.85, 0.72), 'AUTO'), ((0.8, -0.05), 'AUTO'), ((0, -1.0), 'VECTOR'), ((-0.8, -0.05), 'AUTO'), ((-0.85, 0.72), 'AUTO')]
ROOFSHIELD = [((0, 1.05), 'VECTOR'), ((0.9, 0.38), 'VECTOR'), ((0.82, -0.25), 'AUTO'), ((0, -1.0), 'VECTOR'), ((-0.82, -0.25), 'AUTO'), ((-0.9, 0.38), 'VECTOR')]
SYM = os.environ.get('SYM')
if SYM:
    INNER = 'done'
    main = HEX
    if SYM == 'shield':
        sh = place(shape2d('sh', SHIELD), 0.2, 0.17); sh.data.materials.append(candy('sh', main, 0.3))
        family_dots(0.19, 1.15)
    elif SYM == 'homeshield':
        sh = place(shape2d('sh', ROOFSHIELD), 0.2, 0.16); sh.data.materials.append(candy('sh', main, 0.3))
        family_dots(0.15, 1.15)
    elif SYM == 'umbrella':
        # canopy: half of a squashed sphere, with three family dots sheltered underneath
        bpy.ops.mesh.primitive_uv_sphere_add(segments=64, ring_count=32, radius=0.2, location=(0, 0, 0.2))
        u = bpy.context.object; bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='DESELECT'); bpy.ops.object.mode_set(mode='OBJECT')
        bmu = bmesh.new(); bmu.from_mesh(u.data)
        bmesh.ops.delete(bmu, geom=[v for v in bmu.verts if v.co.z < -0.001], context='VERTS'); bmu.to_mesh(u.data)
        u.scale = (1.0, 0.75, 0.6); sol = u.modifiers.new('s', 'SOLIDIFY'); sol.thickness = 0.03
        for p in u.data.polygons: p.use_smooth = True
        u.data.materials.append(candy('um', main, 0.3))
        family_dots(0.12, 1.15, cols=('#5EE6C8', '#FFB45C', '#FFFFFF'))
    elif SYM == 'rings':
        for (x, z, rot, c) in [(-0.075, 0.23, 0.5, '#5EE6C8'), (0.075, 0.23, -0.5, '#FFB45C'), (0, 0.1, 0.0, main)]:
            bpy.ops.mesh.primitive_torus_add(major_radius=0.085, minor_radius=0.026, major_segments=72, minor_segments=24, location=(x, -0.02, z), rotation=(math.pi / 2 + rot * 0.3, rot, 0))
            t = bpy.context.object
            for p in t.data.polygons: p.use_smooth = True
            t.data.materials.append(candy('r' + c, c, 0.3))
    elif SYM == 'arms':
        # a sheltering arc (like a roof or arms) over the family
        bpy.ops.mesh.primitive_torus_add(major_radius=0.17, minor_radius=0.035, major_segments=96, minor_segments=24, location=(0, -0.02, 0.12), rotation=(math.pi / 2, 0, 0))
        t = bpy.context.object; bmt = bmesh.new(); bmt.from_mesh(t.data)
        bmesh.ops.delete(bmt, geom=[v for v in bmt.verts if v.co.y < -0.02], context='VERTS'); bmt.to_mesh(t.data)
        for p in t.data.polygons: p.use_smooth = True
        t.data.materials.append(candy('arc', main, 0.3))
        family_dots(0.14, 1.2, cols=('#5EE6C8', '#FFB45C', '#FF7A9A'))

def pills(z0, k=1.0, y=-0.1, cols=('#5EE6C8', '#FFB45C', '#FF7A9A')):
    # the family as three rounded pebbles standing together: two grown-ups and a little one (no faces)
    for (dx, h, w), c in zip([(-0.085, 0.085, 0.045), (0.02, 0.075, 0.042), (0.105, 0.05, 0.036)], cols):
        o = ball((dx * k, y, z0 + h * k), w * k, candy('p' + c, c, 0.35)); o.scale = (1, 1, h / w)
NEW = os.environ.get('NEW')
if NEW:
    INNER = 'done'; main = HEX
    if NEW == 'shield':
        sh = place(shape2d('sh', SHIELD, 0.1, 0.08), 0.24, 0.17, y=0.06); sh.data.materials.append(candy('sh', main, 0.25))
        pills(0.0, 1.55)
    elif NEW == 'umbrella':
        bpy.ops.mesh.primitive_uv_sphere_add(segments=64, ring_count=32, radius=1, location=(0, 0, 0.27))
        u = bpy.context.object; bmu = bmesh.new(); bmu.from_mesh(u.data)
        bmesh.ops.delete(bmu, geom=[v for v in bmu.verts if v.co.z < -0.001], context='VERTS'); bmu.to_mesh(u.data)
        u.scale = (0.3, 0.2, 0.17); sol = u.modifiers.new('s', 'SOLIDIFY'); sol.thickness = 0.15
        for p in u.data.polygons: p.use_smooth = True
        u.data.materials.append(candy('um', main, 0.25))
        pills(0.0, 1.6)
    elif NEW == 'roof':
        roof = place(shape2d('rf', [((0, 0.55), 'VECTOR'), ((1.0, -0.25), 'VECTOR'), ((0.8, -0.45), 'VECTOR'), ((0, 0.2), 'VECTOR'), ((-0.8, -0.45), 'VECTOR'), ((-1.0, -0.25), 'VECTOR')], 0.12, 0.09), float(os.environ.get('RS', '0.3')), float(os.environ.get('RZ', '0.33')), y=float(os.environ.get('RY', '0')))
        roof.data.materials.append(candy('rf', main, 0.25))
        pills(float(os.environ.get('PZ', '0.0')), float(os.environ.get('PK', '1.6')), y=float(os.environ.get('PY', '-0.1')))
    elif NEW == 'halo':
        bpy.ops.mesh.primitive_torus_add(major_radius=0.235, minor_radius=0.03, major_segments=96, minor_segments=24, location=(0, 0, 0.17), rotation=(math.pi / 2, 0, 0))
        t = bpy.context.object
        for p in t.data.polygons: p.use_smooth = True
        t.data.materials.append(candy('halo', main, 0.6))
        pills(0.03, 1.35)
    elif NEW == 'rings':
        for (x, z, rot, c) in [(-0.1, 0.24, 0.5, '#5EE6C8'), (0.1, 0.24, -0.5, '#FFB45C'), (0, 0.07, 0.0, main)]:
            bpy.ops.mesh.primitive_torus_add(major_radius=0.12, minor_radius=0.034, major_segments=72, minor_segments=24, location=(x, -0.02, z), rotation=(math.pi / 2 + rot * 0.3, rot, 0))
            t = bpy.context.object
            for p in t.data.polygons: p.use_smooth = True
            t.data.materials.append(candy('r' + c, c, 0.3))

if INNER == 'heart':
    cu = bpy.data.curves.new('heart', 'CURVE'); cu.dimensions = '2D'; cu.fill_mode = 'BOTH'
    sp = cu.splines.new('BEZIER')
    pts = [((0, -1.0), 'VECTOR'), ((-0.95, 0.15), 'AUTO'), ((-0.5, 0.85), 'AUTO'), ((0, 0.5), 'VECTOR'), ((0.5, 0.85), 'AUTO'), ((0.95, 0.15), 'AUTO')]
    sp.bezier_points.add(len(pts) - 1)
    for bp, ((x, y), ht) in zip(sp.bezier_points, pts):
        bp.co = (x, y, 0); bp.handle_left_type = bp.handle_right_type = ht
    sp.use_cyclic_u = True
    cu.extrude = 0.12; cu.bevel_depth = 0.22; cu.bevel_resolution = 8
    inner = bpy.data.objects.new('heart', cu); sc.collection.objects.link(inner)
    HS = float(os.environ.get('HS', '0.2'))
    inner.rotation_euler = (math.pi / 2, 0, 0); inner.scale = (HS, HS, HS); inner.location = (0, 0, 0.17)
    hm = bpy.data.materials.new('candy'); hm.use_nodes = True; hb = hm.node_tree.nodes['Principled BSDF']
    hb.inputs['Base Color'].default_value = lin(rgb(HEX)); hb.inputs['Roughness'].default_value = 0.18
    hb.inputs['Coat Weight'].default_value = 1.0; hb.inputs['Coat Roughness'].default_value = 0.03
    hb.inputs['Subsurface Weight'].default_value = 0.25
    hb.inputs['Emission Color'].default_value = lin(rgb(HEX)); hb.inputs['Emission Strength'].default_value = float(os.environ.get('HE', '0.35'))
    cu.materials.append(hm)
elif INNER == 'home':  # glowing home
    bm = bmesh.new()
    prof = [(-0.55, -0.5), (0.55, -0.5), (0.55, 0.15), (0, 0.65), (-0.55, 0.15)]
    verts = [bm.verts.new((x, -0.18, y)) for x, y in prof]; f = bm.faces.new(verts)
    r = bmesh.ops.extrude_face_region(bm, geom=[f]); bmesh.ops.translate(bm, vec=(0, 0.36, 0), verts=[e for e in r['geom'] if isinstance(e, bmesh.types.BMVert)])
    me = bpy.data.meshes.new('home'); bm.to_mesh(me); inner = bpy.data.objects.new('home', me); sc.collection.objects.link(inner)
    mod = inner.modifiers.new('bev', 'BEVEL'); mod.width = 0.12; mod.segments = 6
    inner.scale = (0.24, 0.24, 0.24); inner.location = (0, 0, 0.17)
    hm = bpy.data.materials.new('home'); hm.use_nodes = True; hb = hm.node_tree.nodes['Principled BSDF']
    hb.inputs['Base Color'].default_value = lin(rgb(HEX)); hb.inputs['Roughness'].default_value = 0.25
    hb.inputs['Coat Weight'].default_value = 1.0
    hb.inputs['Emission Color'].default_value = lin(rgb(HEX)); hb.inputs['Emission Strength'].default_value = 1.6
    me.materials.append(hm)

GB = os.environ.get('GLASSBG')
if GB:
    gm = bpy.data.materials.new('panel'); gm.use_nodes = True; gb = gm.node_tree.nodes['Principled BSDF']
    gb.inputs['Base Color'].default_value = (0.97, 0.97, 1.0, 1); gb.inputs['Transmission Weight'].default_value = 1.0
    gb.inputs['IOR'].default_value = 1.45; gb.inputs['Coat Weight'].default_value = 0.3
    if GB == 'frosted':
        bpy.ops.mesh.primitive_cube_add(location=(0, 0.75, 0)); p = bpy.context.object; p.scale = (1.3, 0.04, 1.3)
        gb.inputs['Roughness'].default_value = float(os.environ.get('FROST', '0.45'))
        # fine frosted grain so it reads as glass, not just blur
        nt = gm.node_tree; nz = nt.nodes.new('ShaderNodeTexNoise'); nz.inputs['Scale'].default_value = 900
        bp = nt.nodes.new('ShaderNodeBump'); bp.inputs['Strength'].default_value = 0.08
        nt.links.new(nz.outputs[0], bp.inputs['Height']); nt.links.new(bp.outputs[0], gb.inputs['Normal'])
        bev = p.modifiers.new('b', 'BEVEL'); bev.width = 0.03; bev.segments = 4
        p.data.materials.append(gm)
        pass
    elif GB == 'fluted':
        gb.inputs['Roughness'].default_value = 0.12
        n = int(os.environ.get('RIBS', '28')); w = 2.4 / n
        for i in range(n):
            bpy.ops.mesh.primitive_cylinder_add(vertices=32, radius=w / 2, depth=2.6, location=(-1.2 + w * (i + 0.5), 0.75, 0))
            c = bpy.context.object; c.scale = (1, 0.6, 1)
            for pp in c.data.polygons: pp.use_smooth = True
            c.data.materials.append(gm)

# lights: soft key from top-left, rim from right, small sparkle
def area(name, loc, size, power, color=(1, 1, 1)):
    l = bpy.data.lights.new(name, 'AREA'); l.size = size; l.energy = power; l.color = color
    o = bpy.data.objects.new(name, l); sc.collection.objects.link(o); o.location = loc
    o.rotation_euler = (Vector((0, 0, 0)) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()
area('key', (-2.5, -2.5, 4), 2.0, 900)
area('rim', (3, -1, 1), 1.5, 350, (1, 0.8, 0.95))
area('fill', (-3, -3, -1.5), 2, 120, (0.7, 0.85, 1))
w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True
w.node_tree.nodes['Background'].inputs[0].default_value = (0.35, 0.3, 0.55, 1); w.node_tree.nodes['Background'].inputs[1].default_value = float(os.environ.get('WORLD', '0.6'))

sc.render.filepath = OUT
bpy.ops.render.render(write_still=True)
