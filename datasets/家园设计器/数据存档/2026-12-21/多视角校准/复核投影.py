import numpy as np, json, sys
from pathlib import Path
from PIL import Image
d=Path(__file__).parent
def read(n):
    return np.asarray(Image.open(d/f'原图{n}.png' if n else d.parents[2]/'第四轮补库（外形校准）/截图/第四轮全景（斜俯视）.png'))[:,:,:3].astype('int16')
p=json.loads((d.parents[2]/'第四轮补库（外形校准）/校准点位.json').read_text('utf-8-sig'))
rows=p['rows']
def cam(params,xyz):
    f,a,b,rx,ry,rz=params
    x,y,z=np.moveaxis(np.asarray(xyz,dtype=float),-1,0)
    u=-np.cos(a)*x-np.sin(a)*z+rx
    w=np.sin(a)*x-np.cos(a)*z+rz
    h=y+ry
    ratio=f/(w*np.cos(b)-h*np.sin(b))
    return np.stack([1280+u*ratio,673-(h*np.cos(b)+w*np.sin(b))*ratio],-1)
def fit(v,pts,n=24,free=range(6)):
    v=np.array(v,dtype=float)
    pts=np.array(pts)
    def err(v):
        return (cam(v,pts[:,:3])-pts[:,3:]).reshape(-1)
    for _ in range(n):
        jac=np.stack([(err(v+e*1e-6)-err(v))*1e6 for e in np.eye(6)[list(free)]],1)
        v[list(free)]-=np.linalg.lstsq(jac,err(v),rcond=None)[0]
    return v,err(v).reshape((-1,2))
def findposts(n):
    a=read(n)
    # contiguous mostly dark thin vertical objects
    dark=np.max(a,axis=2)<62
    cols=[]
    for x in range(2560):
        yy,=np.where(np.diff(np.r_[False,dark[:,x],False]))
        for y,stop in yy.reshape(-1,2):
            if stop-y< (8 if n==1 else 15):continue
            if cols and x<=cols[-1][1]+1 and abs(stop-cols[-1][3])<12:
                cols[-1][1]=x;cols[-1][2]=min(y,cols[-1][2]);cols[-1][3]=max(cols[-1][3],stop)
            else:cols.append([x,x,y,stop])
    print(n, ' '.join(f'{x}-{xx}/{y}-{yy}' for x,xx,y,yy in cols if xx-x>1 and ((x<530 or x>1840 or (n in (1,0) and (x<800 or x>1610))) or yy-y>=50) and (n<2 or y>480)))
if __name__=='__main__' and sys.argv[1]=='find':
    for i in range(5):findposts(i)
# Each row lists visible pillar center base x,y and top x,y. Screen left = +X.
marks={
1:([ (626,837,612,794),(29,696,4,655),(180,575,159,538),(243,526,224,490),(292,487,276,451),(338,451,322,416),(389,410,375,378),(450,361,439,330),(516,310,506,280),(570,266,562,238),(623,225,617,198),(677,182,670,157)],
   [(1802,826,1813,782),(2389,676,2411,635),(2252,559,2270,521),(2196,511,2210,475),(2149,473,2164,438),(2109,439,2122,405),(2063,400,2073,367),(2005,352,2015,321),(1947,302,1955,273),(1895,259,1902,233),(1847,218,1853,192),(1797,177,1802,152)]),
4:([None]*5+[(36,702,34,660),(118,693,117,653),(215,686,214,648),(308,680,308,643),(384,673,383,640),(452,669,452,637),(524,665,524,635)],
    [None,(2376,715,2377,664),(2181,699,2182,655),(2104,692,2105,652),(2044,687,2045,649),(1991,682,1992,646),(1931,677,1932,643),(1860,671,1861,640),(1788,668,1789,637),(1728,663,1729,635),None,None]),
2:([None]*4+[(29,735,27,675),(146,724,144,669),(267,711,266,663),(403,699,401,655),(529,690,528,650),(627,684,627,645),(715,678,715,642),None],
   [None]*8+[(2519,701,2520,656),(2378,681,2379,644),(2257,671,2258,638),(2146,666,2147,632)]),
3:([None]*12,[None]*7+[(2435,728,2437,672),(2216,709,2217,661),(2056,693,2057,653),(1921,679,1921,646),(1799,670,1799,640)]),
0:([(648,626,640,584),(592,451,582,409),(705,413,702,389),(762,394,757,371),(808,383,803,360),(851,368,848,347),(903,351,900,328),(971,332,968,311),(1054,303,1052,282),(1116,290,1115,270),(1187,266,1186,248),(1265,243,1265,225)],
    [(1147,1004,1146,964),(1942,1299,1959,1258),(2034,1118,2050,1080),(2073,1042,2089,1005),(2103,982,2120,946),(2130,930,2147,893),(2160,872,2177,835),(2199,793,2215,759),(2238,714,2254,681),(2272,648,2286,617),(2304,584,2317,555),(2337,519,2350,492)])}
def controls(n):
    ret=[]
    for j,side in enumerate(marks[n]):
        for r,pt in zip(rows,side):
            if pt is None: continue
            x=r['pillarX'][1-j]
            for i in range(2):ret.append([x,i*4,r['z'],*pt[2*i:2*i+2]])
    return ret
inits={1:[1600,.01,.48,-4,-56,167],0:[1600,.62,.5,0,-70,180],2:[1600,0,.04,14,-10,125],3:[1600,.1,.04,-10,-13,94],4:[1600,.03,.02,-10,-7,175]}
def solve(n):
    return fit(inits[n],controls(n))
if __name__=='__main__' and sys.argv[1]=='fit':
    for n in [1,4,2,3,0]:
        v,e=solve(n)
        print(n,v, np.round(np.std(e,axis=0),2))
        for i,r in enumerate(rows):
            a=[cam(v,[x,0,r['z']]).round(1).tolist() for x in r['pillarX'][::-1]]
            print(r['row'],a,[None if t[i]==None else np.round(a[j]-np.array(t[i][:2]),1).tolist() for j,t in enumerate(marks[n])])
def collect(n):
    a=read(n)
    cs=controls(n)
    pts=[]
    for i in range(0,len(cs),2):
        x,_,z,px,py=cs[i]
        _,_,_,qx,qy=cs[i+1]
        def rng(m,h):
            return np.arange(m-h,m+h+1)
        c=[]
        for y in rng((py+qy)//2,(py-qy)//2+10):
            pred=px+(qx-px)*(y-py)/(qy-py)
            xs=rng(round(pred),15).clip(0,2559)
            mask=np.max(a[y,xs],axis=1)<(69 if n<2 else 84)
            gaps,=np.where(np.diff(np.r_[False,mask,False]))
            ranges=[(abs(xs[min(30,(l+r)//2)]-pred),int(xs[l]),int(xs[r-1]+1)) for l,r in gaps.reshape(-1,2) if r-l>=3]
            if ranges:
                e,l,r=min(ranges)
                if e<4.5 and r-l<20:c.append([y,(l+r)/2,r-l])
        if len(c)<8:continue
        yy,xx,ww=np.array(c).T
        keep=(np.abs(ww-np.median(ww))<=2)&(yy>=qy-7)&(yy<py+7)
        yy,xx=yy[keep]+.5,xx[keep]
        if len(yy)<8:continue
        lin=np.polyfit(yy,xx,1)
        bottom,top=yy.max()+.5,yy.min()-.5
        if n==0:bottom-=1;top+=1
        if n==1:bottom-=.5;top+=.5
        pts.extend([[x,0,z,np.polyval(lin,bottom),bottom],[x,4,z,np.polyval(lin,top),top]])
    return pts

def solvepost(n,f=1293):
    c=collect(n)
    if n==0:
        c=[t.copy() for t in c if t[2] not in [-68,-91,52,69]]
        for t in c:
            t[-1]+=(2.4 if t[0]<0 else 1.25)*(1 if t[1]==0 else -1)
            t[-2]+=(-1.1 if t[0]<0 else .3)*(1 if t[1]==0 else -1)
    v=solve(n)[0]
    v[0]=f
    for k in range(3):
        v,ee=fit(v,c,free=range(1,6))
        c=[t for t,e in zip(c,ee) if np.max(abs(e))< [5,2,1.5][k]]
    v,ee=fit(v,c,free=range(1,6))
    return v,c,ee
def cyan(n):
    a=read(n)
    r,g,b=a.transpose(2,0,1)
    y,x=np.where((b>r+35)&(b>165)&(g>r+35)&(g>175)&(np.abs(g-b)<36)&(np.arange(1346)[:,None]>800))
    return x+.5,y+.5
def refined(n):
    v,c,ee=solvepost(n)
    if n in (2,3,4):
        x,y=cyan(n)
        a=cam(v,[[0,0,z] for z in [-20,35]])
        u=np.polyfit(a[:,1],a[:,0],1)
        keep=abs(x-np.polyval(u,y))<32
        for k in range(3):
            w=np.polyfit(y[keep],x[keep],1)
            keep=abs(x-np.polyval(w,y))<3
        def error(v):
            a=cam(v,[[0,0,z] for z in [-20,35]])
            u=np.polyfit(a[:,1],a[:,0],1)
            pts=np.array(c)
            return np.r_[(cam(v,pts[:,:3])-pts[:,3:]).ravel(), np.polyval(u-w,[773,960,1200 if n!=4 else 920])*2]
        for _ in range(10):
            jac=np.stack([(error(v+e*1e-6)-error(v))*1e6 for e in np.eye(6)[1:]],1)
            v[1:]-=np.linalg.lstsq(jac,error(v),rcond=None)[0]
        ee=error(v)[:-3].reshape(-1,2)
    return dict(view=n,params=v.tolist(),controls=c,rmsPx=float(np.sqrt((ee**2).sum(axis=1).mean())),maxPx=float(np.max(np.linalg.norm(ee,axis=1))),**(dict(cyanXfromY=w.tolist()) if n>1 else {}))
if __name__=='__main__':
    data=[refined(n) for n in range(5)]
    (d/'相机.json').write_text(json.dumps(data,indent=2),'utf8')
    for obj in data:
        n=obj['view']
        print(n, np.round(obj['params'],5), round(obj['rmsPx'],2), round(obj['maxPx'],2))
        if n in [1,2,3]:
            for r in rows:
                if r['row'] not in ('CFGHIJKL' if n==1 else 'CDGHIJKL'):continue
                print(r['row'],' '.join('%s:%d,%d'%(t['code'][1:],*np.rint(cam(obj['params'],t['pos']))) for t in p['targets'] if t['row']==r['row'] and 0<cam(obj['params'],t['pos'])[0]<2560))

