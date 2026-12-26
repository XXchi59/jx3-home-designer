# 仅记录多视图剪影交集的敏感性，绝不替代实测尺寸或碰撞。
from 复核投影 import np, d, json, read, cam, p
views=json.loads((d/'相机.json').read_text('utf8'))
boxes={
'B01':{0:[1679,1075,1963,1241],1:[2221,572,2452,698],4:[2192,576,2417,723]},
'B02':{0:[1463,984,1597,1034],1:[1951,607,2124,687],4:[1957,625,2117,727]},
'B03':{0:[1231,844,1274,877],1:[1637,660,1699,697],4:[1632,711,1693,734]},
'B08':{0:[604,423,637,476],1:[103,608,184,702]}}
def silhouette(n,code,bbox):
    l,t,r,b=bbox
    a=images[n][t:b,l:r]
    red,g,blue=a.transpose(2,0,1)
    fg=(g<56)|((blue>red-22)&(g<120)&(g-red<13))
    if n==4:
        fg=(g<64)&(blue<78)
        if code=='B01':
            fg[:,0:5]=False
            fg[107:,176:]=False
        if code=='B02':
            fg[45:,20:30]=False
            fg[69:,75:100]=False
            fg[53:,98:115]=False
            fg[65:,136:]=False
    if n==1 and code=='B01':
        fg[104:,:31]=False
    return np.pad(fg,3)
def envelope(code,expand):
    tgt=next(t for t in p['targets'] if t['code']==code)
    x,y,z=tgt['pos']
    if code=='B03': step=.04;extent=4;cap=3
    else: step=.1;extent=12;cap=15
    xs=np.arange(-extent,extent,step)
    ix,iz=np.meshgrid(xs,xs,indexing='ij',sparse=True)
    # 薄层扫描，余量 0、1、2 像素各算一次。
    masks={}
    for n,bbox in boxes[code].items():
        m=silhouette(n,code,bbox)
        for _ in range(expand):
            m=np.logical_or.reduce([np.roll(m,shift,axis) for shift in (-1,0,1) for axis in (0,1)])
        masks[n]=m
    kept=[]
    for h in np.arange(0,cap,step):
        pts=np.stack(np.broadcast_arrays(ix,h,iz),axis=-1).reshape(-1,3)
        for n,bbox in boxes[code].items():
            u,v=(np.floor(cam(views[n]['params'],pts+[x,y,z]))-bbox[:2]+3).astype(int).T
            m=masks[n]
            pts=pts[m[v.clip(0,m.shape[0]-1),u.clip(0,m.shape[1]-1)]]
            if not len(pts):break
        if len(pts):kept.append(pts)
        elif kept and h>kept[-1][0,1]+.45:break
    pts=np.concatenate(kept)
    return dict(paddingPx=expand,stepM=step,lo=pts.min(0).round(3).tolist(),hi=pts.max(0).round(3).tolist(),span=np.ptp(pts,axis=0).round(3).tolist())
if __name__=='__main__':
    images={n:read(n) for n in [0,1,4]}
    result={}
    for code,regions in boxes.items():
        result[code]={'regions':regions,'runs':[]}
        for k in range(3):
            e=envelope(code,k)
            print(code,e,flush=True)
            result[code]['runs'].append(e)
    (d/'剪影交集.json').write_text(json.dumps(result,indent=2),'utf8')

