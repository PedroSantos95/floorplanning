// Compares answers with the measured walls and writes one overlay page per image. node score.mjs <testDir> <htmlDir>
import fs from 'fs';import path from 'path';const [dir,html]=process.argv.slice(2);
const len=w=>Math.hypot(w.x2-w.x1,w.y2-w.y1);const dist=(x,y,w)=>{const L=len(w)||1,t=Math.max(0,Math.min(1,((x-w.x1)*(w.x2-w.x1)+(y-w.y1)*(w.y2-w.y1))/L/L));return Math.hypot(x-w.x1-t*(w.x2-w.x1),y-w.y1-t*(w.y2-w.y1))};
const ang=(a,b)=>{const d=Math.abs(Math.atan2(a.y2-a.y1,a.x2-a.x1)-Math.atan2(b.y2-b.y1,b.x2-b.x1))*180/Math.PI%180;return Math.min(d,180-d)};
const cover=(w,others,tol)=>{const n=Math.max(2,Math.round(len(w)/2));let c=0,s=0;for(let i=0;i<=n;i++){const x=w.x1+(w.x2-w.x1)*i/n,y=w.y1+(w.y2-w.y1)*i/n;const d=Math.min(Infinity,...others.filter(o=>ang(o,w)<12).map(o=>dist(x,y,o)));if(d<=tol(w)){c++;s+=d}}return{share:c/(n+1),off:c?s/c:null}};
const med=a=>a.length?a.sort((x,y)=>x-y)[a.length>>1]:null;
for(const f of fs.readdirSync(path.join(dir,'answers')).sort()){const n=f.slice(0,-5),a=JSON.parse(fs.readFileSync(path.join(dir,'answers',f))),t=JSON.parse(fs.readFileSync(path.join(dir,'truth',f)));
 const amb=t.ambiguous||{walls:[],openings:[]},tol=()=>12;
 const ws=t.walls.map((w,i)=>({i,...cover(w,a.walls,tol)}));const missed=ws.filter(w=>w.share<.8);
 const inv=a.walls.map((w,i)=>({i,...cover(w,[...t.walls,...amb.walls],tol)})).filter(w=>w.share<.5);
 const hit=(p,q)=>{const w=t.walls[q.wall],L=len(w),ux=(w.x2-w.x1)/L,uy=(w.y2-w.y1)/L,al=(p.x-q.x)*ux+(p.y-q.y)*uy,pe=Math.abs((p.x-q.x)*uy-(p.y-q.y)*ux);const ov=Math.min(al+p.width/2,q.width/2)-Math.max(al-p.width/2,-q.width/2);return pe<=20&&ov>=.5*q.width};
 const res=k=>{const T=t.openings.map((o,i)=>({...o,i})).filter(o=>o.type==k);const miss=T.filter(q=>!a.openings.some(p=>p.type==k&&hit(p,q)));return{present:T.length,found:T.length-miss.length,missed:miss.map(o=>[o.x,o.y]),wrongType:miss.filter(q=>a.openings.some(p=>hit(p,q))).length}};
 const oi=a.openings.map((p,i)=>({...p,i})).filter(p=>!t.openings.some(q=>hit(p,q))&&!amb.openings.some(q=>Math.hypot(p.x-q.x,p.y-q.y)<q.width/2+10)).map(p=>[p.i,p.type,p.x,p.y]);
 const badWall=a.openings.map((p,i)=>[i,a.walls[p.wall]?Math.round(dist(p.x,p.y,a.walls[p.wall])):null]).filter(([,d])=>d===null||d>10);
 console.log(JSON.stringify({image:n,returned:a.walls.length,present:t.walls.length,found:t.walls.length-missed.length,missed:missed.map(m=>[m.i,+m.share.toFixed(2)]),invented:inv.map(w=>[w.i,+w.share.toFixed(2)]),medianOffsetPx:+med(ws.filter(w=>w.off!=null).map(w=>w.off))?.toFixed(1),maxOffsetPx:+Math.max(...ws.map(w=>w.off||0)).toFixed(1),door:res('door'),window:res('window'),openingsInvented:oi,openingOffItsWall:badWall}));
 const img=fs.readdirSync(path.join(dir,'images')).find(x=>path.parse(x).name==n);let s='';
 a.walls.forEach((w,i)=>{s+=`<line x1="${w.x1}" y1="${w.y1}" x2="${w.x2}" y2="${w.y2}" stroke="#e11" stroke-width="4"/><circle cx="${w.x1}" cy="${w.y1}" r="5" fill="#e11"/><circle cx="${w.x2}" cy="${w.y2}" r="5" fill="#e11"/>`});
 for(const o of a.openings){const w=a.walls[o.wall]||{x1:0,y1:0,x2:1,y2:0},L=len(w)||1,ux=(w.x2-w.x1)/L*o.width/2,uy=(w.y2-w.y1)/L*o.width/2;s+=`<line x1="${o.x-ux}" y1="${o.y-uy}" x2="${o.x+ux}" y2="${o.y+uy}" stroke="${o.type=='door'?'#0a3':'#06f'}" stroke-width="11" stroke-opacity=".75"/>`}
 a.walls.forEach((w,i)=>{const x=w.x1+(w.x2-w.x1)*.3,y=w.y1+(w.y2-w.y1)*.3;s+=`<text x="${x+5}" y="${y-5}" font-size="15" font-family="Arial" font-weight="bold" fill="#a0a" stroke="#fff" stroke-width="3" paint-order="stroke">${i}</text>`});
 fs.writeFileSync(path.join(html,'overlay-'+n+'.html'),`<body style="margin:0;font:16px Arial"><svg width="${t.width}" height="${t.height}" style="display:block"><image href="file:///${dir}/images/${img}" width="${t.width}" height="${t.height}" opacity=".55"/>${s}</svg><div style="height:30px;line-height:30px;padding-left:8px;white-space:nowrap"><b style="color:#e11">&#9644; wall</b> &nbsp; <b style="color:#0a3">&#9644; door</b> &nbsp; <b style="color:#06f">&#9644; window</b> &nbsp; <span style="color:#a0a">number = wall index</span></div>`);
 fs.writeFileSync(path.join(html,'overlay-'+n+'.size'),`${t.width} ${t.height+30}`)}
