"""Editable daylight workshop for the NF viewer. Coordinates below use Blender Z-up."""
import bpy
import math
from pathlib import Path
from mathutils import Vector
import numpy as np

def make_workshop():
    scene=bpy.context.scene
    hall=bpy.data.collections.new('工业厂房 · 预览环境')
    scene.collection.children.link(hall)
    def move(obj):
        for c in list(obj.users_collection):c.objects.unlink(obj)
        hall.objects.link(obj)
        return obj
    def mat(name,color,metal=0,rough=.45):
        m=bpy.data.materials.new(name);m.diffuse_color=(*color,1);m.use_nodes=True
        bs=m.node_tree.nodes.get('Principled BSDF')
        bs.inputs['Base Color'].default_value=(*color,1)
        bs.inputs['Roughness'].default_value=rough;bs.inputs['Metallic'].default_value=metal
        return m
    def texture(m,scale,low,high,strength):
        tree=m.node_tree;bs=tree.nodes.get('Principled BSDF')
        tc=tree.nodes.new('ShaderNodeTexCoord')
        noise=tree.nodes.new('ShaderNodeTexNoise');noise.inputs['Scale'].default_value=scale
        noise.inputs['Detail'].default_value=4;tree.links.new(tc.outputs['Object'],noise.inputs[0])
        ramp=tree.nodes.new('ShaderNodeValToRGB')
        ramp.color_ramp.elements[0].color=(*low,1);ramp.color_ramp.elements[1].color=(*high,1)
        tree.links.new(noise.outputs['Fac'],ramp.inputs[0]);tree.links.new(ramp.outputs[0],bs.inputs['Base Color'])
        bump=tree.nodes.new('ShaderNodeBump');bump.inputs['Strength'].default_value=strength
        bump.inputs['Distance'].default_value=.012
        tree.links.new(noise.outputs['Fac'],bump.inputs['Height']);tree.links.new(bump.outputs['Normal'],bs.inputs['Normal'])
    # Linked, unit-size primitives keep the large hall editable and lightweight.
    blocks={};cylinders={}
    def geom(name,p,dim,m,cylinder=False):
        catalog=cylinders if cylinder else blocks
        if m.name not in catalog:
            if cylinder:bpy.ops.mesh.primitive_cylinder_add(vertices=40,radius=.5,depth=1)
            else:bpy.ops.mesh.primitive_cube_add(size=1)
            ob=move(bpy.context.object);ob.data.materials.append(m);catalog[m.name]=ob.data
            if cylinder:
                for f in ob.data.polygons:f.use_smooth=len(f.vertices)==4
        else:
            ob=bpy.data.objects.new(name,catalog[m.name]);hall.objects.link(ob)
        ob.name=name;ob.location=p;ob.scale=dim;return ob
    def beam(name,a,b,w,d,m):
        a,b=Vector(a),Vector(b);ob=geom(name,(a+b)/2,(w,d,(b-a).length),m)
        ob.rotation_euler=(b-a).to_track_quat('Z','Y').to_euler();return ob
    def pipe(a,b,diam,m):
        a,b=Vector(a),Vector(b);ob=geom('厂务管道',(a+b)/2,(diam,diam,(b-a).length),m,True)
        ob.rotation_euler=(b-a).to_track_quat('Z','Y').to_euler();return ob
    concrete=mat('厂房 · 磨光地坪',(.42,.44,.46),.10,.23)
    texture(concrete,22,(.105,.125,.145),(.29,.31,.33),.13)
    plaster=mat('厂房 · 墙裙',(.43,.47,.48))
    white=mat('厂房 · 顶板',(.53,.56,.56),.18)
    steel=mat('厂房 · 灰钢柱',(.115,.143,.16),.54,.39)
    seam=mat('厂房 · 分缝',(.17,.19,.20),.12)
    silver=mat('厂房 · 不锈钢',(.60,.62,.63),.91,.24)
    brass=mat('厂房 · 通道标线',(.67,.41,.09),.08,.53)
    distant=mat('厂房 · 远处设备',(.36,.43,.45),.70,.35)
    glazing=mat('厂房 · 高窗',(.74,.84,.90),.10,.2)
    tree=glazing.node_tree
    clear=tree.nodes.new('ShaderNodeBsdfTransparent')
    gloss=tree.nodes.new('ShaderNodeBsdfGlossy');gloss.inputs['Roughness'].default_value=.06
    mix=tree.nodes.new('ShaderNodeMixShader');mix.inputs[0].default_value=.055
    tree.links.new(clear.outputs[0],mix.inputs[1]);tree.links.new(gloss.outputs[0],mix.inputs[2])
    tree.links.new(mix.outputs[0],tree.nodes.get('Material Output').inputs[0])
    lights=mat('厂房 · 灯罩',(.90,.94,.98))
    light_bs=lights.node_tree.nodes.get('Principled BSDF')
    light_bs.inputs['Emission Color'].default_value=(.89,.94,1,1);light_bs.inputs['Emission Strength'].default_value=3.5
    geom('环氧地坪',(0,0,-.065),(30,24,.13),concrete)
    for x in range(-12,15,4):geom('伸缩缝',(x,0,.0005),(.008,24,.001),seam)
    for y in [-9,-5,5,9]:geom('伸缩缝',(0,y,.0005),(30,.009,.001),seam)
    for y in [-4.25,4.25]:geom('通道边线',(0,y,.001),(28,.048,.002),brass)
    # Continuous side glazing, concrete knee walls and roof trusses.
    for sign in [-1,1]:
        y=sign*11
        geom('窗台墙',(0,y,.62),(29,.17,1.24),plaster)
        geom('外墙上梁',(0,y,6.13),(29,.19,1.04),plaster)
        for x in range(-14,14,2):
            geom('成排厂房窗',(x+1,y,3.42),(1.98,.018,4.38),glazing)
            for offset in [0,1]:
                geom('窗立梃',(x+offset,y-sign*.05,3.42),(.04,.08,4.38),steel)
        for z in [1.27,2.42,3.56,4.59,5.60]:geom('窗横梃',(0,y-sign*.05,z),(28,.085,.055),steel)
        for x in [-14,14]:
            geom('端墙',(x,sign*5.5,3.3),(.16,11,6.6),plaster)
        for x in range(-14,15,4):
            geom('工字柱腹板',(x,y-sign*.24,3.17),(.075,.32,6.34),steel)
            for offset in [-.17,.17]:geom('工字柱翼缘',(x,y-sign*.24+offset,3.17),(.28,.045,6.34),steel)
            geom('柱脚',(x,y-sign*.24,.17),(.48,.55,.34),plaster)
    for x in range(-14,15,4):
        for sign in [-1,1]:
            beam('屋架上弦',(x,0,7.60),(x,sign*11,6.3),.16,.20,steel)
            beam('屋架下弦',(x,0,6.38),(x,sign*11,5.96),.11,.15,steel)
            for k in range(5):
                a=2.2*k;b=2.2*(k+1)
                beam('屋架斜腹杆',(x,sign*a,6.38-.038*a),(x,sign*b,7.60-.118*b),.062,.06,steel)
    for y in range(-10,11,2):
        z=7.6-.118*abs(y)
        geom('纵向檩条',(0,y,z),(29,.07,.11),steel)
        ob=geom('金属屋面',(0,y,z+.13),(29,2.10,.10),white)
        ob.rotation_euler.x=math.atan(-.118 if y>=0 else .118)
    for x in [-10,-4,2,8]:
        for y in [-5,3]:
            pipe((x,y,6.45),(x,y,5.68),.018,steel)
            geom('吊灯',(x,y,5.66),(1.32,.25,.10),steel)
            geom('灯罩',(x,y,5.60),(1.22,.21,.025),lights)
    # Distant service aisle. Separate visual environment from selectable equipment.
    for i,(x,y) in enumerate([(-9,7.8),(-7.2,7.8),(-5.4,7.8),(7.4,8),(9.4,8),(11.4,8),(-10,-8),(9,-8)]):
        h=2.35+.25*(i%3)
        geom('车间背景储罐',(x,y,h/2+.3),(1.30,1.30,h),distant,True)
        for z in [.38,h+.28]:geom('背景罐缘',(x,y,z),(1.35,1.35,.078),silver,True)
        for dx in [-.44,.44]:pipe((x+dx,y,.06),(x+dx,y,.4),.08,steel)
        pipe((x,y,h+.3),(x,y,3.58),.076,silver)
    for y in [-8,7.8]:
        for j in range(3):
            pipe((-12,y+.20*j,3.53+.13*j),(12,y+.20*j,3.53+.13*j),.09,silver)
        for x in [-12,-8,-4,4,8,12]:
            pipe((x,y+.54,.03),(x,y+.54,4),.09,steel)
            beam('管架横担',(x,y-.14,3.46),(x,y+.56,3.46),.08,.08,steel)
    # A service aisle on the opposite wall gives the polished metal real dark reflections.
    charcoal=mat('厂房 · 设备灰',(.042,.059,.066),.38,.42)
    for ix in range(5):
        x=-6.4+ix*1.2
        geom('辅机柜',(x,-7.5,1.42),(1.17,.65,2.84),charcoal)
        geom('机柜门',(x,-7.16,1.44),(1.10,.032,2.66),steel)
        geom('门锁',(x+.4,-7.12,1.44),(.021,.027,.16),seam)
        for z in [.44,.49,.54,.59,.64]:geom('散热槽',(x,-7.13,z),(.56,.02,.013),charcoal)
    for x in [-10,-6,6,10]:
        for y in [7.8,-8.]:
            for z in [1.05,1.82]:
                pipe((x,y,z),(x+1.4,y,z),.08,silver)
                pipe((x+1.4,y,z),(x+1.4,y,3.53),.08,silver)
                geom('管线法兰',(x+1.4,y,z+.18),(.16,.16,.028),steel,True)
    # Extend the production bay: the distant columns and windows frame the skid
    # while the slab and camera remain at the same scale as the equipment.
    for obj in hall.objects:
        obj.location.x*=1.55;obj.location.y*=1.60
        if not obj.name.startswith(('背景罐','车间背景储罐','机柜','门锁','散热槽','辅机柜')):
            rot=obj.rotation_euler.to_matrix()
            stretch=Vector((1.55,1.60,1))
            for idx in range(3):
                axis=rot.col[idx]
                obj.scale[idx]*=Vector(tuple(stretch[j]*axis[j] for j in range(3))).length
    # A second bay and the opposite plant building are visible beyond the glazing.
    facade=mat('厂房 · 远景浅灰彩钢',(.55,.63,.66),.22,.60)
    blueglass=mat('厂房 · 远景玻璃',(.27,.39,.46),.32,.29)
    for side in [-1,1]:
        y=side*42
        geom('远处车间',(-3,y,2.15),(72,6,4.3),facade)
        geom('远处屋檐',(-3,y-side*3.05,4.23),(72,.28,.15),steel)
        for x in range(-33,30,3):
            geom('远处条窗',(x,y-side*3.015,2.1),(2.88,.045,1.37),blueglass)
        for x in range(-20,20,5):
            near=side*10.7
            geom('跨间钢柱',(x,near,2.65),(.14,.16,5.30),steel)
            geom('钢柱底板',(x,near,.12),(.32,.35,.24),plaster)
            beam('跨间支撑',(x,near,4.1),(x+.95,near,5.15),.063,.065,steel)
        for h in [4.92,5.24]:
            geom('跨间横梁',(-.5,side*10.7,h),(41,.20,.10),steel)
        for x in range(-19,19):
            beam('桁架斜杆',(x,side*10.7,4.92),(x+.8,side*10.7,5.24),.037,.04,steel)
    for i in range(3):
        x=3.5+i*1.08;y=13.8
        geom('背景过滤器',(x,y,1.08),(.5,.5,1.62),silver,True)
        geom('背景过滤器顶盖',(x,y,1.89),(.55,.55,.065),silver,True)
        pipe((x,y,1.92),(x,y,2.42),.076,silver)
        pipe((x,y,2.42),(x,y+.5,2.42),.076,silver)
        pipe((x,y+.5,2.42),(x+1.08,y+.5,2.42),.076,silver)
    for h in [.65,1.08]:pipe((2.7,12.65,h),(7.2,12.65,h),.038,steel)
    for x in [2.7,4.2,5.7,7.2]:pipe((x,12.65,.05),(x,12.65,1.08),.04,steel)
    def area(name,origin,target,size,power,tint):
        l=bpy.data.lights.new(name,'AREA');l.energy=power;l.shape='RECTANGLE';l.size=size;l.size_y=size*.55;l.color=tint
        ob=bpy.data.objects.new(name,l);hall.objects.link(ob);ob.location=origin
        ob.rotation_euler=(Vector(target)-ob.location).to_track_quat('-Z','Y').to_euler()
        ob.visible_camera=False;ob.visible_glossy=False
        return ob
    area('窗光 · 主光',(-4,-9,5),(0,0,1),7,1850,(.96,.98,1))
    area('窗光 · 轮廓',(5,9,5),(0,0,1),6,1050,(.86,.93,1))
    area('屋面漫反射',(2,-1,6),(0,0,.6),5,320,(1,.95,.88))
    # Tall softboxes coincide with glazed bays: vertical window reflections
    # define cylindrical steel without colouring the shell or motor enamel.
    for name,position,power in [('左窗反射',(-5,-9,3.8),1200),('右窗反射',(7,6,4.1),850)]:
        window=area(name,position,(0,0,1.0),2.4,power,(.98,.99,1.0))
        window.data.size_y=5.2;window.visible_glossy=True
    world=bpy.data.worlds.new('车间外 · 日光');scene.world=world;world.use_nodes=True
    env=world.node_tree.nodes.new('ShaderNodeTexEnvironment')
    path=Path(bpy.utils.system_resource('DATAFILES',path='studiolights/world'))/'forest.exr'
    env.image=bpy.data.images.load(str(path));env.image.pack()
    bg=world.node_tree.nodes.get('Background');world.node_tree.links.new(env.outputs[0],bg.inputs[0]);bg.inputs[1].default_value=1.05
    # Airy exterior seen through the windows, using the same daylight for lighting.
    tree=world.node_tree
    sat=tree.nodes.new('ShaderNodeHueSaturation');sat.inputs['Saturation'].default_value=.22
    tree.links.new(env.outputs[0],sat.inputs['Color'])
    haze=tree.nodes.new('ShaderNodeMixRGB');haze.inputs[0].default_value=.60
    tree.links.new(sat.outputs[0],haze.inputs[1]);haze.inputs[2].default_value=(.94,1.09,1.21,1)
    tree.links.new(haze.outputs[0],bg.inputs['Color'])
    def camera(name,origin,target):
        data=bpy.data.cameras.new(name);ob=bpy.data.objects.new(name,data);hall.objects.link(ob);ob.location=origin
        ob.rotation_euler=(Vector(target)-ob.location).to_track_quat('-Z','Y').to_euler()
        return ob
    hero=camera('整机 · 厂房视角',(3.90,-7.65,2.52),(0,0,1.10));hero.data.lens=40
    pano=camera('厂房全景 · 采光中心',(0,0,1.56),(0,1,1.56));pano.data.type='PANO';pano.data.panorama_type='EQUIRECTANGULAR'
    scene.render.engine='CYCLES';scene.cycles.samples=24;scene.cycles.use_denoising=True
    scene.cycles.max_bounces=5;scene.render.resolution_percentage=100
    scene.view_settings.view_transform='AgX';scene.view_settings.look='AgX - Medium High Contrast';scene.view_settings.exposure=.68
    return hall,hero,pano

def capture_workshop(scene,hall,hero,pano,asset_dir,temp_dir):
    # Bake the hall without the skid. Both browser environment maps use this same capture.
    original=[o for o in scene.objects if o.type=='MESH' and hall not in o.users_collection and not o.hide_render]
    for ob in original:ob.hide_render=True
    scene.camera=pano;scene.render.resolution_x=4096;scene.render.resolution_y=2048
    scene.cycles.samples=12;scene.render.image_settings.file_format='OPEN_EXR';scene.render.image_settings.color_depth='16'
    scene.render.filepath=str(temp_dir/'window-panorama.exr')
    bpy.ops.render.render(write_still=True)
    exr=bpy.data.images.load(scene.render.filepath)
    scene.render.image_settings.file_format='JPEG';scene.render.image_settings.color_mode='RGB';scene.render.image_settings.quality=92
    exr.save_render(str(asset_dir/'workshop-daylight.jpg'),scene=scene)
    exr.scale(512,256)
    linear=np.empty(512*256*4,dtype=np.float32);exr.pixels.foreach_get(linear)
    linear.astype('<f2').tofile(str(asset_dir/'workshop-light.rgba16'))
    bpy.data.images.remove(exr)
    for ob in original:ob.hide_render=False
    scene.camera=hero;scene.render.resolution_x=1600;scene.render.resolution_y=1000
    scene.cycles.samples=48;scene.render.image_settings.file_format='PNG'
