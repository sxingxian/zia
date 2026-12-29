# Makes the home of the landing page: a block of a family's rooms, cut open. Run with Python that has bpy (Blender) in it:
#   python house.py OUT [look]        look: only draws a picture of it to see how it is
# Then copy the three files of OUT to src/assets. SIZE and SPP: how fine the light is (1536 and 80 take some 15 minutes on 4 cores).
# OUT/house.bin.gz, little endian: "ZIAH", corners, numbers in the index; x, height and z in steps of 0.8 mm and the place on the
# light picture (16 bit), each as zigzag steps from the corner before in three planes of bytes; then red, green, blue and what shines
# by itself (8 bit); the index, counted back from the highest corner so far, in three planes. That is what gzip packs well.
# OUT/house-day.webp and OUT/house-night.webp: the light without the colours, as the root of a quarter of it, so that dark parts keep steps.
# It also needs numpy, opencv-python-headless and pillow.
import bpy, sys, math, gzip, struct, random, os
import numpy as np
from mathutils import Vector, Matrix
out = sys.argv[1]; look = len(sys.argv) > 2
random.seed(5)
bpy.ops.wm.read_factory_settings(use_empty=True)
S = bpy.context.scene
P = 3.2                      # from floor to floor
W, D = 5.6, 4.0              # a room, inside
parts = []                   # objects
def rgb(h): return tuple(int(h[i:i+2], 16) / 255 for i in (1, 3, 5))
def lin(c): return tuple((v / 12.92 if v <= .04045 else ((v + .055) / 1.055) ** 2.4) for v in c)
def keep(o, col, glow=0, bevel=0, seg=2):
    if bevel:
        m = o.modifiers.new('b', 'BEVEL'); m.width = bevel; m.segments = seg; m.limit_method = 'ANGLE'; m.angle_limit = .6
        bpy.context.view_layer.objects.active = o; bpy.ops.object.modifier_apply(modifier='b')
    c = o.data.color_attributes.new('Col', 'FLOAT_COLOR', 'POINT'); v = lin(rgb(col)) + (glow,)
    c.data.foreach_set('color', v * len(o.data.vertices)); parts.append(o); return o
def box(x, y, z, sx, sy, sz, col, b=.03, glow=0, rz=0, rx=0, ry=0):   # x, y: middle; z: underside
    bpy.ops.mesh.primitive_cube_add(size=1, location=(x, y, z + sz / 2), rotation=(rx, ry, rz)); o = bpy.context.object
    o.scale = (sx, sy, sz); bpy.ops.object.transform_apply(location=False, rotation=False)
    return keep(o, col, glow, min(b, sx * .45, sy * .45, sz * .45))
def cyl(x, y, z, r, h, col, r2=None, n=28, b=.0, glow=0, rot=None):
    bpy.ops.mesh.primitive_cone_add(vertices=n, radius1=r, radius2=r if r2 is None else r2, depth=h, location=(x, y, z + h / 2), rotation=rot or (0, 0, 0))
    if n > 11:
        for p in bpy.context.object.data.polygons: p.use_smooth = len(p.vertices) == 4
    return keep(bpy.context.object, col, glow, b)
def ball(x, y, z, r, col, sq=(1, 1, 1), glow=0, sub=3, rough=0):
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=sub, radius=r, location=(x, y, z)); o = bpy.context.object; o.scale = sq
    for p in o.data.polygons: p.use_smooth = True
    if rough:
        for v in o.data.vertices: v.co *= 1 + random.uniform(-rough, rough)
    return keep(o, col, glow)
def tree(x, y, z, s, col, pot=None):
    if pot: cyl(x, y, z, .2 * s, .3 * s, pot, .26 * s, b=.02)
    cyl(x, y, z, .05 * s, 1.0 * s, '#8A5A3B', .035 * s, n=10)
    for dx, dy, dz, r in ((0, 0, 1.25, .48), (.28, .1, 1.0, .34), (-.27, -.06, 1.05, .36), (.02, .22, .95, .3)): ball(x + dx * s, y + dy * s, z + dz * s, r * s, col, (1, 1, .9), sub=3, rough=.03)
def plant(x, y, z, s, pot):
    cyl(x, y, z, .15 * s, .28 * s, pot, .19 * s, b=.02)
    for k in range(9):
        a = k * 2.4; o = ball(x + math.cos(a) * .16 * s, y + math.sin(a) * .16 * s, z + (.5 + .06 * (k % 3)) * s, .2 * s, ('#2F9E6E', '#43B97F', '#1F7F5B')[k % 3], (.38, .16, 1.25), sub=2)
        o.rotation_euler = (0, .55, a)
        bpy.context.view_layer.update()
def lamp(x, y, z, r, col='#FFE2A8', cord=.5, shade='#FFF7E8', power=60, tint=(1, .72, .42)):
    cyl(x, y, z + r * .5, .012, cord, '#3A3F52', n=6)
    cyl(x, y, z - r * .1, r, r * .75, shade, r * .35, n=32); ball(x, y, z - r * .08, r * .55, col, (1, 1, .8), 1)
    light(x, y, z - r * .6, power, tint, .12)
lights = []
def light(x, y, z, power, tint, size=.12):
    l = bpy.data.lights.new('l', 'POINT'); l.energy = power * 2.6; l.color = tint; l.shadow_soft_size = size
    o = bpy.data.objects.new('l', l); o.location = (x, y, z); S.collection.objects.link(o); lights.append(o)

SHELL = '#F6F1E7'
def room(k, wall, floor, side=None):
    z = k * P
    box(0, 0, z - .2, W + .36, D + .3, .2, SHELL, .05)                              # the floor slab, with a lip
    box(0, 0, z, W, D - .02, .03, floor, .0)
    box(0, D / 2 + .08, z, W + .36, .16, P - .2, wall, .0)
    # the left wall has a way out to the lift
    s = side or wall; x = -W / 2 - .09
    box(x, 1.25, z, .18, 1.5, P - .2, s, .0); box(x, -1.55, z, .18, .9, P - .2, s, .0); box(x, -.3, z + 2.2, .18, 1.6, P - 2.4, s, .0)
    for y in (.52, -1.12): box(x, y, z, .24, .08, 2.24, SHELL, .02)
    box(x, -.3, z + 2.2, .24, 1.72, .08, SHELL, .02)
    box(0, D / 2 - .02, z + .03, W, .05, .16, SHELL, .012)                          # skirting
    box(W / 2 + .06, D / 2 - .02, z, .12, .12, P - .2, SHELL, .03)
def frame(x, z, w, h, col, inner, y=D / 2 - .03):
    box(x, y, z, w, .06, h, col, .015); box(x, y - .025, z + .06, w - .12, .03, h - .12, inner, .0)
def window(x, z, w, h):
    frame(x, z, w, h, SHELL, '#BFE9F2'); box(x, D / 2 - .06, z, .05, .05, h, SHELL, .01); box(x, D / 2 - .06, z + h * .5, w, .05, .05, SHELL, .01)
    box(x, D / 2 - .1, z - .06, w + .16, .16, .06, SHELL, .015)

# ---------- 0: the void deck and the street ----------
box(0, -2.6, -1.25, 15.2, 13.2, 1.05, '#B9845A', .35); box(0, -2.6, -.42, 15.4, 13.4, .3, '#7CC38B', .14)
box(0, -5.9, -.13, 15.4, 3.1, .06, '#4A5068', .0); box(0, -4.2, -.13, 15.4, .5, .14, '#E7E0D3', .02); box(0, -7.65, -.13, 15.4, .5, .14, '#E7E0D3', .02)
for i in range(9): box(-6.8 + i * 1.7, -5.9, -.07, .8, .09, .012, '#FFFFFF', .0)
for i in range(6): box(4.0, -4.75 - i * .46, -.07, 1.5, .24, .012, '#FFFFFF', .0)
box(-.4, -1.0, -.14, 8.2, 6.6, .12, '#E9E2D4', .03)
room(0, '#E2D8C6', '#D8CEBB', '#E2D8C6')
for x in (-1.7, 1.2): box(x, .9, .03, .5, .5, P - .23, '#1FA58F', .05)
box(-.25, 1.55, .03, 1.7, .5, .42, '#C98B5A', .04)
cyl(2.0, .0, .03, .1, .7, '#8D93A6', b=.02); cyl(2.0, 0, .7, .62, .08, '#F4F1EA', b=.03)
for a in (0, 2.1, 4.2): cyl(2.0 + math.cos(a) * .92, math.sin(a) * .92, .03, .2, .42, ('#FFB86B', '#F2735B', '#5AA9E6')[int(a)//2], b=.04)
for i in range(5):
    for j in range(2): box(-1.55 + i * .32 - .6 + .3, D / 2 - .12, .95 + j * .36, .29, .14, .32, ('#5EC9B4', '#48B5A0')[(i + j) % 2], .02)
light(-.6, .1, 2.6, 45, (1, .78, .5)); light(1.6, -.4, 2.6, 45, (1, .78, .5))
for x in (-.6, 1.6): box(x, -.1, 2.93, 1.1, .12, .05, '#FFF0CF', .0, 1)
# bus stop
box(-3.9, -3.95, -.02, 2.7, .1, .1, '#48506B', .02)
for x in (-5.1, -2.7): box(x, -3.75, 0, .1, .1, 2.2, '#48506B', .02)
box(-3.9, -3.95, 2.18, 2.9, 1.1, .1, '#1FA58F', .04); box(-3.9, -3.72, .5, 1.9, .06, 1.3, '#CDEBE6', .02); box(-3.9, -3.95, .38, 1.7, .36, .07, '#FFB86B', .02)
for x in (-4.6, -3.2): box(x, -3.9, 0, .07, .3, .38, '#48506B', .01)
cyl(-1.9, -4.15, 0, .045, 2.5, '#48506B', n=12); box(-1.9, -4.15, 2.1, .62, .07, .5, '#F2735B', .03); light(-3.9, -4.1, 2.0, 22, (.6, 1, .9))
box(-3.9, -4.1, 2.15, 2.2, .08, .04, '#D9FFF6', .0, 1)
for x in (6.4, -6.6): cyl(x, -4.3, 0, .05, 3.1, '#3A3F52', n=10); box(x, -4.65, 3.05, .1, .8, .07, '#3A3F52', .02); box(x, -4.85, 3.0, .16, .4, .05, '#FFE9B8', .0, 1); light(x, -4.85, 2.8, 70, (1, .75, .42))
for x, y, s, c in ((5.6, 1.2, 1.9, '#3FAE79'), (6.3, -2.0, 1.5, '#58C08A'), (-6.4, 1.6, 2.0, '#2F9E6E'), (-6.6, -1.8, 1.45, '#58C08A'), (4.7, 3.0, 1.6, '#2F9E6E'), (-5.0, 3.1, 1.7, '#3FAE79'), (6.6, -8.4, 1.3, '#3FAE79'), (-6.2, -8.4, 1.2, '#2F9E6E')): tree(x, y, -.13, s, c)
for i in range(26):
    x, y = random.uniform(-7, 7), random.choice((random.uniform(2.4, 3.6), random.uniform(-3.7, -2.4)))
    if abs(x) > 4.4: ball(x, y, -.02, random.uniform(.14, .3), random.choice(('#F27C9B', '#FFD25E', '#58C08A', '#2F9E6E')), (1, 1, .7), sub=2)

# ---------- 1: the hall with the button ----------
room(1, '#F39AAE', '#8C4A5F', '#EE8AA0'); z = P
box(.2, -.1, z + .03, 3.2, 2.2, .02, '#FFD9E0', .0)
cyl(.2, -.1, z + .05, .85, .16, '#FFFFFF', .8, 48, .04); cyl(.2, -.1, z + .21, .52, .62, '#F6F1E7', .44, 48, .04); cyl(.2, -.1, z + .83, .56, .1, '#3A3F52', .56, 48, .03)
for i, c in enumerate(('#5AA9E6', '#FFB86B', '#1FA58F')): box(-2.0 + i * .52, 1.72, z + .03, .48, .5, 1.75, c, .03); box(-1.86 + i * .52, 1.46, z + .9, .04, .04, .2, '#FFFFFF', .01)
for i in range(3): box(1.2 + i * .42, 1.9, z + 1.55, .06, .14, .06, '#FFFFFF', .02)
box(1.62, 1.95, z + 1.52, 1.3, .06, .14, '#C98B5A', .02)
box(1.2, 1.8, z + .85, .34, .14, .68, '#FFD25E', .06); box(1.63, 1.8, z + 1.0, .34, .14, .54, '#5AA9E6', .06); box(2.04, 1.8, z + .8, .36, .14, .74, '#1FA58F', .06)
box(1.62, 1.6, z + .03, 1.5, .42, .36, '#C98B5A', .04)
for x, c in ((1.2, '#F2735B'), (1.5, '#F2735B'), (1.85, '#FFFFFF'), (2.1, '#FFFFFF')): box(x, 1.55, z + .39, .15, .3, .11, c, .05)
plant(2.35, -.9, z + .03, 1.4, '#FFFFFF'); lamp(.2, -.1, z + 2.35, .34, power=75)

# ---------- 2: the bedroom with the week on the wall ----------
room(2, '#6BB7EC', '#D9A877', '#5AA9E6'); z = 2 * P
box(-.05, D / 2 - .05, z + 1.0, 2.9, .08, 1.62, '#FFFFFF', .03)                    # what is on it comes later, live
box(1.85, .75, z + .03, 1.5, 2.3, .28, '#F6F1E7', .05); box(1.85, .7, z + .31, 1.42, 2.2, .24, '#FFFFFF', .1); box(1.85, .35, z + .42, 1.5, 1.55, .2, '#FFB86B', .09)
box(1.85, 1.55, z + .52, 1.0, .42, .2, '#FFFFFF', .09); box(1.85, 1.9, z + .03, 1.6, .1, 1.05, '#F6F1E7', .05)
box(-1.45, 1.35, z + .74, 1.6, .75, .07, '#F6F1E7', .02)
for x in (-2.18, -.72): box(x, 1.35, z + .03, .07, .65, .72, '#F6F1E7', .02)
box(-1.35, 1.4, z + .81, .5, .3, .03, '#3A3F52', .01); box(-1.35, 1.58, z + .83, .5, .03, .34, '#3A3F52', .01, rx=-.2)
cyl(-2.0, 1.5, z + .81, .09, .05, '#F2735B'); cyl(-2.0, 1.5, z + .85, .02, .3, '#F2735B', n=8); cyl(-1.95, 1.45, z + 1.1, .13, .14, '#F2735B', .06); ball(-1.95, 1.45, z + 1.1, .07, '#FFE2A8', glow=1); light(-1.9, 1.35, z + 1.05, 9, (1, .75, .45), .05)
cyl(-1.35, .65, z + .03, .24, .48, '#F2735B', .22, b=.05)
cyl(-.2, -.45, z + .03, 1.25, .025, '#DFF2FF', n=64); cyl(-.2, -.45, z + .035, .85, .025, '#FFFFFF', n=64)
for x, y, s, c in ((-.7, -.9, .24, '#FFD25E'), (-.42, -.95, .24, '#F2735B'), (-.56, -.92, .24, '#1FA58F')): box(x, y, z + .06 + (.24 if s == .24 and c == '#1FA58F' else 0), s, s, s, c, .03, rz=.2)
ball(.9, -1.2, z + .24, .21, '#FFFFFF'); lamp(1.5, -.9, z + 2.4, .3, power=70); light(-.7, -.3, z + 2.5, 22, (1, .78, .5), .3)

# ---------- 3: the kitchen ----------
room(3, '#FFCE6B', '#F6F1E7', '#FFC454'); z = 3 * P
for i in range(8):
    for j in range(6):
        if (i + j) % 2: box(-2.45 + i * .7, -1.65 + j * .66, z + .03, .7, .66, .006, '#F3D9A6', .0)
box(-1.35, 1.6, z + .03, 1.02, .8, 2.0, '#F4F8F7', .09)                            # the fridge; its notes come later, live
box(-1.35, 1.19, z + .08, .98, .03, .62, '#F4F8F7', .012); box(-1.35, 1.19, z + .73, .98, .03, 1.26, '#F4F8F7', .012)
for a, h in ((.3, .3), (.95, .7)): box(-.95, 1.14, z + a, .045, .05, h, '#AAB3BF', .02)
box(.95, 1.62, z + .03, 3.2, .7, .82, '#1FA58F', .03); box(.95, 1.6, z + .85, 3.26, .76, .07, '#FFFFFF', .02)
for i in range(4): box(-.25 + i * .8, 1.26, z + .1, .72, .02, .68, '#27B89F', .01); box(.02 + i * .8, 1.24, z + .66, .16, .03, .03, '#FFFFFF', .01)
box(.95, 1.8, z + 1.95, 3.2, .36, .6, '#1FA58F', .03)
for i in range(4): box(-.25 + i * .8, 1.61, z + 2.0, .72, .02, .5, '#27B89F', .01)
box(1.7, 1.55, z + .92, .72, .5, .025, '#3A3F52', .01); cyl(1.55, 1.5, z + .945, .15, .16, '#F2735B', b=.02); cyl(1.55, 1.5, z + 1.1, .16, .03, '#FFFFFF', b=.01); cyl(.2, 1.6, z + .92, .1, .22, '#5AA9E6', .07, b=.02)
for x, c in ((.55, '#F2735B'), (.72, '#FFB86B'), (.62, '#9BD56B')): ball(x, 1.5, z + 1.0, .085, c, sub=3)
cyl(.75, -.5, z + .03, .1, .72, '#C98B5A'); cyl(.75, -.5, z + .74, .82, .07, '#FFFFFF', n=56, b=.03); cyl(.75, -.5, z + .03, .4, .05, '#C98B5A', b=.02)
for a in (.4, 1.9, 3.5, 5.1): x, y = .75 + math.cos(a) * 1.15, -.5 + math.sin(a) * 1.0; cyl(x, y, z + .03, .19, .44, '#F2735B', .17, b=.03); cyl(x, y, z + .46, .22, .06, '#FFFFFF', b=.025)
cyl(.55, -.4, z + .81, .2, .1, '#5AA9E6', .26, b=.02); cyl(.55, -.4, z + .89, .22, .02, '#FFE98A'); cyl(1.1, -.7, z + .81, .06, .12, '#1FA58F'); lamp(.75, -.5, z + 2.1, .36, shade='#F2735B', power=70)

# ---------- 4: the living room ----------
room(4, '#EF7A63', '#C98B5A', '#E86A53'); z = 4 * P
box(-.1, -.1, z + .03, 3.7, 2.5, .025, '#FFE3C9', .0); box(-.1, -.1, z + .032, 3.3, 2.1, .028, '#FFB86B', .0)
box(.0, 1.2, z + .1, 2.8, .95, .34, '#1C7F78', .1); box(0, 1.6, z + .3, 2.8, .32, .72, '#1C7F78', .12)
for x in (-1.36, 1.36): box(x, 1.2, z + .12, .28, 1.0, .58, '#1C7F78', .11)
for x in (-.62, .62): box(x, 1.12, z + .42, 1.18, .82, .18, '#259A91', .08)
box(-.95, 1.36, z + .6, .42, .16, .4, '#FFD25E', .07, rz=.15, rx=-.2); box(.98, 1.36, z + .6, .42, .16, .4, '#F39AAE', .07, rz=-.2, rx=-.2)
cyl(0, -.25, z + .06, .5, .3, '#F6F1E7', .54, 40, .04); cyl(0, -.25, z + .36, .6, .06, '#FFFFFF', n=48, b=.02); cyl(.2, -.15, z + .42, .06, .1, '#F2735B'); box(-.2, -.3, z + .42, .3, .2, .04, '#5AA9E6', .01, rz=.3)
window(-1.55, z + 1.25, 1.25, 1.2)
frame(.35, z + 1.6, .62, .8, '#F6F1E7', '#FFD25E'); frame(1.1, z + 1.75, .5, .5, '#F6F1E7', '#5EC9B4'); frame(1.75, z + 1.5, .56, .78, '#F6F1E7', '#5AA9E6')
cyl(2.35, 1.5, z + .03, .2, .04, '#3A3F52', b=.01); cyl(2.35, 1.5, z + .05, .02, 1.55, '#3A3F52', n=8); cyl(2.35, 1.5, z + 1.5, .32, .36, '#FFF3DC', .2, 40); ball(2.35, 1.5, z + 1.55, .16, '#FFE2A8', glow=1); light(2.2, 1.3, z + 1.55, 45, (1, .7, .4), .2)
plant(-2.3, 1.55, z + .03, 1.7, '#FFFFFF'); box(2.3, -.9, z + .05, .8, .8, .42, '#FFD25E', .16); lamp(0, -.2, z + 2.45, .28, power=45)

# ---------- 5: the map room ----------
room(5, '#12635C', '#2B3350', '#0F574F'); z = 5 * P
cyl(.2, -.1, z + .03, 1.9, .03, '#1A7A70', n=80); cyl(.2, -.1, z + .06, .9, .42, '#3A4464', .6, 48, .04); cyl(.2, -.1, z + .48, 1.62, .16, '#F6F1E7', 1.66, 96, .05); cyl(.2, -.1, z + .635, 1.5, .012, '#0D2B35', n=96)
light(.2, -.1, z + 1.25, 110, (.3, 1, .86), .7)
for i in range(3):
    for j in range(5): box(-1.75 + j * .3 - .35, 1.82, z + .1 + i * .5, .1 + .1 * random.random(), .26, .3 + random.random() * .12, random.choice(('#FFB86B', '#F2735B', '#5EC9B4', '#F6F1E7', '#5AA9E6')), .012)
    box(-1.5, 1.8, z + .05 + i * .5, 1.7, .36, .05, '#F6F1E7', .01)
for x in (-2.36, -.64): box(x, 1.8, z + .03, .05, .36, 1.56, '#F6F1E7', .01)
ball(-1.0, 1.75, z + 1.92, .26, '#5AA9E6'); cyl(-1.0, 1.75, z + 1.56, .15, .1, '#C98B5A', .05)
window(1.1, z + 1.15, 2.2, 1.35)
for x in (-1.9, 2.3): lamp(x, .3, z + 2.45, .2, power=14)

# ---------- 6: the roof ----------
z = 6 * P
box(0, 0, z - .2, W + .36, D + .3, .2, SHELL, .05); box(0, 0, z, W + .1, D + .06, .04, '#D9A877', .0)
for i in range(9): box(-2.5 + i * .625, 0, z + .04, .56, D - .1, .03, ('#D9A877', '#CF9B68')[i % 2], .008)
for y in (D / 2 + .05,): box(0, y, z, W + .3, .1, .55, SHELL, .03)
box(W / 2 + .1, 0, z, .1, D + .2, .55, SHELL, .03)
for x in (-1.9, -.7, .5, 1.7): box(x, 1.72, z + .05, 1.08, .4, .36, '#1FA58F', .04); [ball(x - .36 + .24 * i, 1.72, z + .5, .17, random.choice(('#3FAE79', '#58C08A', '#F27C9B', '#FFD25E')), sub=2, rough=.05) for i in range(4)]
tree(2.25, .75, z + .05, 1.15, '#3FAE79', '#F2735B'); plant(-2.3, 1.0, z + .05, 1.5, '#FFFFFF')
for x in (-2.55, 2.55): cyl(x, -1.7, z, .035, 2.3, '#3A3F52', n=8); cyl(x, 1.95, z, .035, 2.3, '#3A3F52', n=8)
def garland(a, b, n=11):
    for i in range(n):
        t = i / (n - 1); p = Vector(a).lerp(Vector(b), t); p.z -= .42 * (1 - (2 * t - 1) ** 2); ball(*p, .055, ('#FFE2A8', '#FFD0A0', '#CFFFF2')[i % 3], sub=2, glow=1)
        if i % 3 == 1: light(p.x, p.y, p.z - .1, 9, (1, .74, .42), .05)
garland((-2.55, -1.7, z + 2.3), (2.55, 1.95, z + 2.3)); garland((-2.55, 1.95, z + 2.3), (2.55, -1.7, z + 2.3)); garland((-2.55, 1.95, z + 2.3), (2.55, 1.95, z + 2.3))
box(-1.35, .2, z + .07, 1.5, .55, .3, '#F6F1E7', .05); box(-1.35, .2, z + .37, 1.45, .5, .14, '#FFB86B', .06); cyl(.3, .1, z + .07, .42, .3, '#FFFFFF', .38, 40, .03)
# the lift's shaft: rails and a head
LX, LY = -W / 2 - 1.0, -.3
for dx in (-.72, .64):
    for dy in (-.72, .72): box(LX + dx, LY + dy, -.1, .09, .09, 6 * P + 2.9, '#F6F1E7', .02)
for k in range(8):
    h = k * P - .2 if k < 7 else 6 * P + 2.72
    for dy in (-.72, .72): box(LX - .04, LY + dy, h, 1.4, .09, .12, '#F6F1E7', .02)
    for dx in (-.72, .64): box(LX + dx, LY, h, .09, 1.4, .12, '#F6F1E7', .02)
box(LX - .04, LY, 6 * P + 2.8, 1.6, 1.62, .16, '#1FA58F', .05)
box(LX + .55, LY, -.12, .6, 1.4, .1, SHELL, .02)

# ---------- one body, one place on the light picture for each surface ----------
bpy.ops.object.select_all(action='DESELECT')
for o in parts: o.select_set(True)
bpy.context.view_layer.objects.active = parts[0]
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True); bpy.ops.object.join()
H = bpy.context.object; me = H.data
print('corners', len(me.vertices), 'faces', len(me.polygons), flush=True)
mat = bpy.data.materials.new('m'); mat.use_nodes = True; nt = mat.node_tree; N = nt.nodes; N.clear()
at = N.new('ShaderNodeVertexColor'); at.layer_name = 'Col'; bs = N.new('ShaderNodeBsdfDiffuse'); em = N.new('ShaderNodeEmission'); mix = N.new('ShaderNodeMixShader'); ou = N.new('ShaderNodeOutputMaterial')
for a, b in ((at.outputs[0], bs.inputs[0]), (at.outputs[0], em.inputs[0]), (at.outputs[1], mix.inputs[0]), (bs.outputs[0], mix.inputs[1]), (em.outputs[0], mix.inputs[2]), (mix.outputs[0], ou.inputs[0])): nt.links.new(a, b)
em.inputs[1].default_value = 2.5
me.materials.clear(); me.materials.append(mat)
for p in me.polygons: p.material_index = 0
S.render.engine = 'CYCLES'; S.cycles.device = 'CPU'; S.render.threads_mode = 'AUTO'; S.cycles.max_bounces = 6; S.cycles.diffuse_bounces = 5; S.cycles.sample_clamp_indirect = 4
S.view_settings.view_transform = 'Standard'
w = bpy.data.worlds.new('w'); S.world = w; w.use_nodes = True; bg = w.node_tree.nodes['Background']
sd = bpy.data.lights.new('s', 'SUN'); so = bpy.data.objects.new('s', sd); S.collection.objects.link(so); sd.angle = .06
so.rotation_euler = Vector((.62, -1.0, 1.05)).to_track_quat('Z', 'Y').to_euler()
def when(night):
    sd.energy = .16 if night else 2.3; sd.color = (.5, .65, 1) if night else (1, .93, .82)
    bg.inputs[0].default_value = (.10, .16, .34, 1) if night else (.75, .9, 1, 1); bg.inputs[1].default_value = .6 if night else .85
    for l in lights: l.hide_render = not night
    em.inputs[1].default_value = 3 if night else .6
if look:
    cam = bpy.data.cameras.new('c'); co = bpy.data.objects.new('c', cam); S.collection.objects.link(co); S.camera = co; cam.lens = 60
    S.render.resolution_x, S.render.resolution_y = 1000, 1250; S.cycles.samples = 24; S.cycles.use_denoising = True
    for name, night, p, q, le in (('all-day', 0, (17, -36, 20), (-.3, -1.2, 9.4), 46), ('all-night', 1, (17, -36, 20), (-.3, -1.2, 9.4), 46), ('top', 1, (6, -15, 19.5), (0, 0, 16.4), 40), ('mid', 1, (6, -15, 13), (0, 0, 10.6), 40), ('low', 1, (6, -17, 7), (0, 0, 3.6), 40)):
        when(night); co.location = p; co.rotation_euler = (Vector(p) - Vector(q)).to_track_quat('Z', 'Y').to_euler(); cam.lens = le; S.render.filepath = f'{out}/{name}.png'; bpy.ops.render.render(write_still=True)
    sys.exit()

uv = me.uv_layers.new(name='l'); me.uv_layers.active = uv
bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.mesh.quads_convert_to_tris()
bpy.ops.uv.smart_project(angle_limit=1.15, island_margin=.0012, area_weight=0, correct_aspect=True, scale_to_bounds=False)
bpy.ops.object.mode_set(mode='OBJECT')
SIZE = int(os.environ.get('SIZE', 1536))
os.makedirs(out, exist_ok=True)
import cv2
from PIL import Image
n = N.new('ShaderNodeTexImage')
S.cycles.samples = int(os.environ.get('SPP', 80)); S.render.bake.use_pass_color = False; S.render.bake.use_pass_direct = True; S.render.bake.use_pass_indirect = True; S.render.bake.margin = 6; S.render.bake.margin_type = 'EXTEND'
for name, night in (('day', 0), ('night', 1)):
    im = bpy.data.images.new(name, SIZE, SIZE, float_buffer=True, alpha=False); n.image = im; N.active = n; when(night)
    bpy.ops.object.bake(type='DIFFUSE', pass_filter={'DIRECT', 'INDIRECT'})
    a = np.empty(SIZE * SIZE * 4, np.float32); im.pixels.foreach_get(a); a = a.reshape(SIZE, SIZE, 4)[::-1, :, :3]
    q = np.sqrt(np.clip(a, 0, 4) / 4)
    for k in (.12, .09, .06): q = cv2.bilateralFilter(q, 13, k, 4)   # takes the grain out, leaves the edges
    Image.fromarray((q * 255 + .5).astype(np.uint8)).save(f'{out}/house-{name}.webp', quality=80, method=6)
nl = len(me.loops); co = np.empty(len(me.vertices) * 3, np.float32); me.vertices.foreach_get('co', co); co = co.reshape(-1, 3)
vi = np.empty(nl, np.int32); me.loops.foreach_get('vertex_index', vi); u = np.empty(nl * 2, np.float32); me.uv_layers.active.data.foreach_get('uv', u); u = u.reshape(-1, 2)
c = np.empty(len(me.vertices) * 4, np.float32); me.color_attributes['Col'].data.foreach_get('color', c); c = c.reshape(-1, 4)
s = np.where(c[:, :3] <= .0031308, c[:, :3] * 12.92, 1.055 * np.clip(c[:, :3], 0, 1) ** (1 / 2.4) - .055)
pos = np.round(np.stack([co[:, 0], co[:, 2], -co[:, 1]], 1) * 1000 * 1.25).astype(np.int16)[vi]    # 0.8 mm steps: 26 m up at most
col = np.round(np.concatenate([s, c[:, 3:]], 1) * 255).astype(np.uint8)[vi]; q = np.round(np.stack([u[:, 0], 1 - u[:, 1]], 1) * 65535).astype(np.uint16)
row = np.concatenate([pos.view(np.uint8).reshape(nl, 6), col, q.view(np.uint8).reshape(nl, 4)], 1)
un, inv = np.unique(row, axis=0, return_inverse=True); inv = inv.reshape(-1)
# in the order they are used, so that what follows is near what came before
first = np.full(len(un), 1 << 30); np.minimum.at(first, inv, np.arange(nl)); order = np.argsort(first); rank = np.empty_like(order); rank[order] = np.arange(len(un)); un = un[order]; idx = rank[inv].astype(np.int64)
assert len(me.polygons) * 3 == nl
def planes(a16):   # steps from the one before, low bytes then high bytes: gzip likes that
    d = np.diff(a16.astype(np.int64), axis=0, prepend=0); d = ((d << 1) ^ (d >> 63)).astype(np.uint32); return b''.join(((d[:, i] >> s) & 255).astype(np.uint8).tobytes() for i in range(d.shape[1]) for s in (0, 8, 16))
P16 = un[:, :6].copy().view(np.int16); Q16 = un[:, 10:].copy().view(np.uint16)
high = np.maximum.accumulate(idx); high = np.concatenate([[0], high[:-1] + 1]); step = (high - idx).astype(np.uint32)
data = b'ZIAH' + struct.pack('<II', len(un), nl) + planes(P16) + planes(Q16) + un[:, 6:10].T.tobytes() + b''.join(((step >> s) & 255).astype(np.uint8).tobytes() for s in (0, 8, 16))
open(f'{out}/house.bin.gz', 'wb').write(gzip.compress(data, 9, mtime=0)); print('corners', len(un), 'triangles', nl // 3, 'bytes', os.path.getsize(f'{out}/house.bin.gz'))
