from PIL import Image
N=32;im=Image.new('RGB',(N,N),(11,21,38));C={'m':(244,232,196),'w':(127,196,255),'x':(242,196,60)}
W,H=20,10;x0=(N-W)//2;y0=(N-2*H)//2
def put(x,y,c):im.putpixel((x0+x,y0+y),C[c])
for r in range(H):
    d=round(r*(W/2-2)/(H-1));cols={0,1,2,W-3,W-2,W-1}|{d+k for k in range(3)}|{W-1-d-k for k in range(3)}
    for x in cols:
        c='x' if r>=H-2 and 6<x<W-7 else None;put(x,r,c or 'm');put(x,2*H-1-r,c or 'w')
im.resize((512,512),Image.NEAREST).save('../docs/icon.png')
