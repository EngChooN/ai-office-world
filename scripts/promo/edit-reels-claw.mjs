// 인형가게 릴스 편집(월드마케팅, 2026-12-02): record-reels-claw.mjs가 찍은 장면(raw)을 콘티 순서·길이로 잘라 잇고 자막·엔딩 카드를 얹는다.
// 자막 규칙은 edit-reels-winter.mjs(= 관악산 릴스 11-11~14 대표 확인 규칙)와 같음: Apple SD Gothic Neo ExtraBold·외곽선 8px·안전 영역 x 120~960(정가운데)·y 250~1500,
// 0.2초 교차 페이드(훅→다음은 컷), 게임 소리만(가게 음악·효과음, 배경음악 따로 안 넣음), 끝 1.2초 소리 줄임, 전체 -16 LUFS, H.264 high + AAC 192k.
// 인형가게 화면은 기계 위 간판이 위쪽(y 180~550)을, 조작 판이 아래쪽(y 1300~)을 차지해 자막 아래 기준선 yb를 장면마다 둔다(기본 1480).
//   node scripts/promo/edit-reels-claw.mjs [--base artifacts/reels-claw-2026-12-02]
// 결과: <base>/reels-claw.mp4, cover.png, ending.png, edit/(자막 PNG), reels-timeline.json
import {chromium} from '@playwright/test';
import {readFileSync,writeFileSync,mkdirSync,existsSync,rmSync} from 'node:fs';
import {resolve} from 'node:path';
import {spawnSync} from 'node:child_process';

const argv=process.argv.slice(2),opt={};for(let i=0;i<argv.length;i++){const a=argv[i];if(a.startsWith('--'))opt[a.slice(2)]=argv[++i];}
const base=opt.base??'artifacts/reels-claw-2026-12-02',raw=`${base}/raw`,out=base,work=`${out}/edit`;
const FFMPEG=['/opt/homebrew/bin/ffmpeg','/usr/local/bin/ffmpeg'].find(existsSync)??'ffmpeg',FFPROBE=FFMPEG.replace(/ffmpeg$/,'ffprobe');
const W=1080,H=1920,FPS=30,XF=.2;
const ENDING_HTML='scripts/promo/ending-claw.html',ENDING=`${out}/ending.png`;

// 장면표. raw = 녹화 장면, from = 그 장면 json의 조작 시각(events) 이름, shift = 그 시각에서 더할 초. big·small = 자막. x = 다음 장면 교차 페이드(0 = 컷).
// hook = 첫 장면(자막 0.1초부터·위에서 내려옴), bottom = 훅 자막을 아래 기준선에, top = 위(y 290), yb = 아래 기준선(자막 아래 끝 y).
export const TIMELINE=[
 {id:'hook',raw:'string',dur:2.8,from:'zoom',shift:-.1,big:'가위로 툭…\n싹둑!',hook:true,bottom:true,x:0},                   // 다가간 화면 → 줄이 칼날을 지나는 순간 싹둑 → 큰 루돌프 떨어짐(자막은 아래, 얼굴 안 가림)
 {id:'enter',raw:'enter',dur:2.2,from:'in',shift:.25,big:'동동이 인형가게',small:'온라인 인형뽑기 · 무료'},                      // 문에서 걸어 들어옴(화면 요소 없음)
 {id:'stack1',raw:'stack',dur:1.5,from:'row5',shift:-.25,big:'별빛 탑 쌓기',small:'7줄이면 작은 인형'},                          // 5·6·7줄(고르기 카드 직전까지)
 {id:'stack2',raw:'stack',dur:3.1,from:'go',shift:.05,big:'11줄 꼭대기!',small:'큰 인형 겟 🎉'},                                  // 계속하기 → 8~11줄 → 큰 인형 나옴(고르기 카드 1.2초는 뺌)
 {id:'ball',raw:'ball',dur:4,from:'drop',shift:-.8,big:'공 떨어뜨리기',small:'노란 구멍에 쏙!',top:330},                           // 십자 판 → 떨어뜨리기 → 튀고 굴러 구멍(위 칩 아래)
 {id:'grab',raw:'claw',dur:2.4,from:'close',shift:-.4,big:'집게는 역시',small:'직접 잡는 손맛',yb:1240},                           // 집게가 조이고 올라옴
 {id:'chute',raw:'claw',dur:3,from:'release',shift:-.5,big:'꿀밤이 겟!',yb:1240},                                                 // 구멍에 떨어뜨림 → 성공 카드
 {id:'walk1',raw:'walk',dur:2.4,from:'in',shift:.1,big:'손에 들고',small:'🧸 꿀밤이'},                                            // 카메라 쪽으로(손 인형)
 {id:'walk2',raw:'walk',dur:2.6,from:'away',shift:.15,big:'등에 업고',small:'🦌 큰 루돌프'},                                       // 돌아서 멀어짐(등 인형). 돌아서는 1.5초는 카메라가 기계를 지나 뺌
 {id:'ending',raw:'walk',dur:2.5,from:'in',shift:.1,image:ENDING,x:0},
];

function ff(args,label){const r=spawnSync(FFMPEG,['-hide_banner','-loglevel','error','-y',...args],{stdio:['ignore','inherit','inherit']});if(r.status)throw new Error(`ffmpeg 실패(${label})`);}
const probe=f=>+spawnSync(FFPROBE,['-v','error','-show_entries','format=duration','-of','csv=p=0',f]).stdout.toString().trim();
const esc=s=>String(s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const textHTML=s=>esc(s).replace(/((?![▶◀])\p{Extended_Pictographic}️?)/gu,'<span class="emo">$1</span>').replace(/\n/g,'<br>');

const RING=[8,5.5,3].flatMap(r=>Array.from({length:r>5?32:16},(_,i)=>{const a=i/(r>5?32:16)*2*Math.PI;return `${(r*Math.cos(a)).toFixed(2)}px ${(r*Math.sin(a)).toFixed(2)}px 0 #2b1d0a`;})).join(',');
const CSS=`:root{--ring:${RING}}*{margin:0;padding:0;box-sizing:border-box}html,body{width:${W}px;height:${H}px;background:transparent;overflow:hidden}
body{font-family:'Apple SD Gothic Neo','Pretendard',sans-serif;color:#fff8e6;-webkit-font-smoothing:antialiased}
.cap{position:absolute;left:120px;width:840px;text-align:center;display:flex;flex-direction:column;align-items:center;gap:16px}
.cap .b,.cap .s{text-shadow:var(--ring);filter:drop-shadow(0 4px 8px rgba(0,0,0,.4));white-space:nowrap}
.cap .b{font-weight:800;font-size:76px;line-height:1.2;letter-spacing:-1px}.cap .s{font-weight:500;font-size:44px;line-height:1.25}
.cap.hook .b{font-size:96px}
.emo{font-family:'Apple Color Emoji';text-shadow:none}`;
async function renderPNGs(page,items){
 for(const it of items){
  await page.setContent(`<!doctype html><html><head><meta charset="utf-8"><style>${CSS}</style></head><body>${it.html}</body></html>`);
  await page.evaluate(()=>document.fonts.ready);
  await page.evaluate(()=>{for(const el of document.querySelectorAll('.cap .b,.cap .s')){let fs=parseFloat(getComputedStyle(el).fontSize);while(el.scrollWidth>840&&fs>30){fs-=2;el.style.fontSize=fs+'px';}}});
  if(it.anchorBottom)await page.evaluate(y=>{const c=document.querySelector('.cap');c.style.top=(y-c.offsetHeight)+'px';},it.anchorBottom);
  it.box=await page.evaluate(()=>{const c=document.querySelector('.cap');if(!c)return null;const r=c.getBoundingClientRect(),inner=[...c.children].map(e=>e.getBoundingClientRect());return {x:Math.min(...inner.map(r=>r.x)),y:r.y,w:Math.max(...inner.map(r=>r.right))-Math.min(...inner.map(r=>r.x)),h:r.height};});
  await page.screenshot({path:it.file,omitBackground:true});
 }
}
// top: true = y 290, 숫자 = 그 y(위 칩·간판을 피할 때)
const capHTML=(sc)=>`<div class="cap${sc.hook?' hook':''}"${sc.hook&&!sc.bottom?' style="top:300px"':sc.top?` style="top:${typeof sc.top==='number'?sc.top:290}px"`:''}><div class="b">${textHTML(sc.big)}</div>${sc.small?`<div class="s">${textHTML(sc.small)}</div>`:''}</div>`;

function cutScene(sc,i,next){
 const len=sc.dur+(next?(next.x??XF)||1/FPS:0),meta=JSON.parse(readFileSync(`${raw}/${sc.raw}.json`,'utf8'));
 const at=meta.events[sc.from];if(at===undefined)throw new Error(`${sc.raw}.json에 ${sc.from} 시각 없음`);
 const start=Math.max(0,at+(sc.shift??0));if(start+len>meta.seconds+.05)throw new Error(`${sc.id}: 녹화가 짧음(${meta.seconds}s < ${(start+len).toFixed(2)}s)`);
 const v=`${work}/${String(i).padStart(2,'0')}-${sc.id}.mp4`,a=`${work}/${String(i).padStart(2,'0')}-${sc.id}.wav`;
 const vf=`trim=start=${start.toFixed(3)}:duration=${len.toFixed(3)},setpts=PTS-STARTPTS,fps=${FPS},scale=${W}:${H},format=yuv420p`;
 if(sc.image)ff(['-loop','1','-framerate',String(FPS),'-t',len.toFixed(3),'-i',sc.image,'-vf',`scale=${W}:${H},format=yuv420p`,'-c:v','libx264','-crf','12','-preset','fast',v],sc.id);
 else ff(['-i',`${raw}/${sc.raw}.mp4`,'-vf',vf,'-c:v','libx264','-crf','12','-preset','fast',v],sc.id);
 ff(['-i',`${raw}/${sc.raw}.wav`,'-af',`atrim=start=${start.toFixed(3)}:duration=${len.toFixed(3)},asetpts=PTS-STARTPTS,aresample=48000`,'-ac','2',a],sc.id+' 소리');
 return {...sc,v,a,len,rawStart:+start.toFixed(3),errors:meta.errors?.length??0,captureFps:meta.captureFps};
}

rmSync(work,{recursive:true,force:true});mkdirSync(work,{recursive:true});
const browser=await chromium.launch({channel:'chrome',headless:true});
const page=await browser.newPage({viewport:{width:W,height:H},deviceScaleFactor:1});
// 0) 엔딩 카드 PNG(HTML → 1080×1920)
await page.goto(`file://${resolve(ENDING_HTML)}`);await page.evaluate(()=>document.fonts.ready);await page.screenshot({path:ENDING});
// 1) 자막 PNG
const pngs=[];
TIMELINE.forEach((sc,i)=>{if(sc.big)pngs.push({sc,file:`${work}/cap-${String(i).padStart(2,'0')}-${sc.id}.png`,html:capHTML(sc),anchorBottom:(sc.hook&&!sc.bottom)||sc.top?null:(sc.yb??1480)});});
await renderPNGs(page,pngs);await browser.close();
for(const p of pngs.filter(p=>p.box)){const b=p.box;if(b.x<119.5||b.x+b.w>960.5||b.y<249.5||b.y+b.h>1500.5)throw new Error(`자막이 안전 영역 밖: ${p.sc.id} ${JSON.stringify(b)}`);}

// 2) 장면 자르기
const clips=TIMELINE.map((sc,i)=>cutScene(sc,i,TIMELINE[i+1]));
let t=0;for(const c of clips){c.start=+t.toFixed(3);t+=c.dur;}const total=t;

// 3) 잇기
const inputs=[];clips.forEach(c=>inputs.push('-i',c.v));clips.forEach(c=>inputs.push('-i',c.a));
const n=clips.length,fc=[];let vPrev='[0:v]',aPrev=`[${n}:a]`;
for(let i=1;i<n;i++){const x=(clips[i-1].len-clips[i-1].dur)||1/FPS;
 fc.push(`${vPrev}[${i}:v]xfade=transition=fade:duration=${x.toFixed(4)}:offset=${clips[i].start.toFixed(4)}[v${i}]`);vPrev=`[v${i}]`;
 fc.push(`${aPrev}[${n+i}:a]acrossfade=d=${x.toFixed(4)}:c1=tri:c2=tri[a${i}]`);aPrev=`[a${i}]`;}
// 4) 자막 얹기
let cur=vPrev,k=0;const capInputs=[];
for(const p of pngs){const c=clips.find(c=>c.id===p.sc.id),idx=2*n+capInputs.length/6;
 const s=p.sc.hook?.1:c.start+.2,e=c.start+c.dur-.2,d=+(e-s).toFixed(3);
 capInputs.push('-loop','1','-t',d.toFixed(3),'-i',p.file);
 const y=p.sc.hook?`'-150*pow(max(0,1-t/0.35),3)'`:'0';
 fc.push(`[${idx}:v]format=rgba,fade=t=in:st=0:d=${p.sc.hook?'0.12':'0.15'}:alpha=1,fade=t=out:st=${(d-.15).toFixed(3)}:d=0.15:alpha=1,setpts=PTS+${s.toFixed(3)}/TB[c${k}]`);
 fc.push(`${cur}[c${k}]overlay=x=0:y=${y}:eof_action=pass:format=auto[o${k}]`);cur=`[o${k}]`;k++;}
fc.push(`${cur}format=yuv420p[vout]`);
fc.push(`${aPrev}loudnorm=I=-16:TP=-1.5:LRA=11,afade=t=out:st=${(total-1.2).toFixed(2)}:d=1.2,aresample=48000[aout]`);
const mp4=`${out}/reels-claw.mp4`;
ff([...inputs,...capInputs,'-filter_complex',fc.join(';'),'-map','[vout]','-map','[aout]','-t',total.toFixed(3),'-r',String(FPS),
 '-c:v','libx264','-profile:v','high','-level','4.1','-preset','slow','-crf','17','-pix_fmt','yuv420p','-c:a','aac','-b:a','192k','-ar','48000','-movflags','+faststart',mp4],'최종');
ff(['-ss','1.4','-i',mp4,'-frames:v','1',`${out}/cover.png`],'표지');
const dur=probe(mp4);
const timeline={file:mp4,seconds:+dur.toFixed(2),size:`${W}x${H}`,fps:FPS,
 scenes:clips.map(c=>({id:c.id,from:c.start,to:+(c.start+c.dur).toFixed(2),raw:c.raw,rawStart:c.rawStart,big:c.big??null,small:c.small??null,captureFps:c.captureFps,consoleErrors:c.errors}))};
writeFileSync(`${out}/reels-timeline.json`,JSON.stringify(timeline,null,1));
console.log(`✔ ${mp4} ${dur.toFixed(2)}초 · 장면 ${clips.length}개 · 표지 ${out}/cover.png`);
