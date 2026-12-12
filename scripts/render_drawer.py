"""Blender 4.2: render one reusable front panel in metres, pivot at its backing plate."""
import sys, os, json, math
from pathlib import Path
sys.path.insert(0, str(Path(__file__).parent))
import render_v15_hyperreal_3dgs as render
import bpy
from mathutils import Vector
v = render.v4
out = Path(os.environ['DRAWER_CAPTURE'])
(out/'images').mkdir(parents=True,exist_ok=True)
v.clear_scene()
v.configure_cycles_cuda()
s = bpy.context.scene
s.render.engine='CYCLES'
s.cycles.samples=24
s.cycles.use_denoising=True
s.cycles.max_bounces=5
s.render.film_transparent=True
s.render.image_settings.file_format='PNG'
s.render.image_settings.color_mode='RGBA'
s.view_settings.view_transform='Standard'
s.view_settings.look='None'
s.render.resolution_x=s.render.resolution_y=896
s.render.resolution_percentage=100
wood = v.make_pbr_mat('Satin walnut', *[v.TEX_V3/('walnut_'+channel+'.webp') for channel in ('albedo','normal','roughness')],tint=(.54,.39,.28),roughness=.47,normal_strength=.46,coat=.09)
render.enhance_mat_with_ao_and_micro_wear(wood,ao_dist=.024,noise_scale=18,bump_strength=.015)
def box(name, size, center, bevel):
    v.add_beveled_box(name, size, center, wood, bevel, 4, 2.3, coll=s.collection)
box('panel', (.368, .123, .012), (0, 0, .006), .0025)
box('field', (.310, .078, .009), (0, 0, .015), .004)
for side in (-1,1):
    for k,(off,r) in enumerate(((0,.002),(.006,.0013),(.014,.0024))):
        box('bead', (.359-off*2, r*2, r*2), (0, side*(.057-off), .012), r*.9)
        box('rail', (r*2, .114-off*2, r*2), (side*(.179-off), 0, .012), r*.9)
    for j in range(13):
        x=side*(.082+j*.005)
        box('fluting', (.003, .058-.024*math.cos(j*math.pi/12), .003), (x, 0, .020), .0014)
s.world=bpy.data.worlds.new('studio')
s.world.color=(.29,.29,.29)
for pos,power,size in [((-.32,.36,.24),3.2,.38),((.42,.20,.5),1.5,.45)]:
    bpy.ops.object.light_add(type='AREA',location=v.t2b(*pos))
    obj=bpy.context.object
    obj.data.energy=power
    obj.data.shape='DISK'
    obj.data.size=size
    obj.rotation_euler=(-obj.location).to_track_quat('-Z','Y').to_euler()
render.export_ground_truth_points_ply(out/'points3d.ply',14000)
bpy.ops.object.camera_add()
cam=s.camera=bpy.context.object
cam.data.angle=math.radians(54)
cam.data.clip_start=.005
frames=[]
for i in range(48):
    a=math.radians([-68,-49,-32,-15,0,15,32,49,68][i%9])
    b=math.radians([-22,0,22,43,61,10][i//9])
    r=.45
    center=Vector((0,0,0))
    if i>=36:
        r=.205
        center.x=(-.112,0,.112)[i%3]
        a=math.radians((0,27,-27,0)[(i-36)//3])
        b=math.radians((0,19,32,-12)[(i-36)//3])
    cam.location=center+v.t2b(r*math.sin(a)*math.cos(b),r*math.sin(b),r*math.cos(a)*math.cos(b))
    cam.rotation_euler=(center-cam.location).to_track_quat('-Z','Y').to_euler()
    bpy.context.view_layer.update()
    path=f'images/{i:03}.png'
    s.render.filepath=str(out/path)
    if not (out/path).exists():
        bpy.ops.render.render(write_still=True)
    frames.append(dict(file_path=path,transform_matrix=[list(row) for row in render.M_B2T@cam.matrix_world]))
(out/'transforms.json').write_text(json.dumps(dict(camera_angle_x=cam.data.angle,ply_file_path='points3d.ply',frames=frames)))
