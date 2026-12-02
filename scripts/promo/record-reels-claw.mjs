// 인형가게 릴스 녹화(월드마케팅, 2026-12-02, 대표 결정 「인스타 첫 릴스 = 인형뽑기」): 온라인 인형뽑기(/claw/)를 휴대폰 세로 1080×1920(360×640 ×3)으로
// 한 창에서 장면을 차례로 재생하고, 화면(CDP 스크린캐스트)과 가게 음악·효과음(AudioContext → MediaRecorder)을 같이 담는다. 방식은 record-reels-winter.mjs와 같다.
//   node scripts/promo/record-reels-claw.mjs [장면,...] [--out artifacts/reels-claw-2026-12-02/raw] [--port 5189]
// 장면: enter(문으로 들어오기) · stack(별빛 탑 11줄) · string(가위로 툭 싹둑) · ball(공 떨어뜨리기 쏙) · claw(집게 성공 → 손에 들기) · walk(인형 들고·업고 가게 걷기)
//  - 집게·공은 성공이 나올 때까지(최대 N판) 다시 찍고 성공한 판만 저장한다. 별빛 탑·가위는 점검용 정확한 누름(stackAimTs·stringAimTs)으로 늘 성공.
//  - 한 창을 끝까지 쓴다(든 인형이 다음 장면에 이어짐). 걷기·십자 판·판 단추는 진짜 화면 단추를 누른다.
//  - 손님 인형(private/claw/, 다른 회사 캐릭터)은 VITE_CLAW_PRIVATE가 없으면 코드가 아예 읽지 않는다. 이 스크립트는 시작할 때 그 값을 지우고, 끝에 guests 0을 확인한다.
// 결과: <out>/<장면>.mp4(30fps, 0초 = 녹화 시작), <장면>.wav, <장면>.json(조작 시각 events). 편집은 scripts/promo/edit-reels-claw.mjs.
import {chromium} from '@playwright/test';
import {writeFileSync,mkdirSync,rmSync,existsSync} from 'node:fs';
import {spawnSync} from 'node:child_process';

delete process.env.VITE_CLAW_PRIVATE;   // 손님 인형은 절대 화면에 안 나오게(공개판과 같은 조건)
const argv=process.argv.slice(2),opt={},names=[];
for(let i=0;i<argv.length;i++){const a=argv[i];if(a.startsWith('--'))opt[a.slice(2)]=argv[++i];else names.push(...a.split(','));}
const out=opt.out??'artifacts/reels-claw-2026-12-02/raw';
const PORT=Number(opt.port??5189);
const FFMPEG=['/opt/homebrew/bin/ffmpeg','/usr/local/bin/ffmpeg'].find(existsSync)??'ffmpeg';
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const UA='Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';
const MACH={claw:0,stack:16,string:17,ball:18};   // claw-rules.js MACHINES 순서(집게 1 · 별빛 탑 · 가위로 툭 · 공 떨어뜨리기)
const TRIES={claw:12,ball:16};

// ─── 소리 받기(record-reels-winter.mjs와 같음) ───
function audioTap(){
 const connect=AudioNode.prototype.connect;window.__taps=[];
 AudioNode.prototype.connect=function(dest,...rest){const r=connect.call(this,dest,...rest);
  if(dest instanceof AudioDestinationNode){const ctx=dest.context;if(!ctx.__tap){ctx.__tap=ctx.createMediaStreamDestination();window.__taps.push(ctx);}connect.call(this,ctx.__tap,...rest);}return r;};
 window.__recStart=()=>new Promise(res=>{const ctx=window.__taps[0];if(!ctx)return res(null);window.__chunks=[];
  const rec=new MediaRecorder(ctx.__tap.stream,{mimeType:'audio/webm;codecs=opus',audioBitsPerSecond:192000});window.__rec=rec;
  rec.ondataavailable=e=>e.data.size&&window.__chunks.push(e.data);rec.onstart=()=>res(Date.now());rec.start(250);});
 window.__recStop=()=>new Promise(res=>{const rec=window.__rec;if(!rec)return res(null);rec.onstop=async()=>{const b=new Blob(window.__chunks,{type:'audio/webm'});const buf=new Uint8Array(await b.arrayBuffer());let s='';for(let i=0;i<buf.length;i+=32768)s+=String.fromCharCode(...buf.subarray(i,i+32768));res(btoa(s));};rec.stop();});
}
// 시선 끌기(손가락 끌기). 인형가게는 #scene 캔버스에 pointer 이벤트(lounge/input.js)
const drag=(page,dx,dy,ms=0)=>page.evaluate(([dx,dy,ms])=>new Promise(res=>{Element.prototype.setPointerCapture=()=>{};
 const el=document.getElementById('scene')??document.querySelector('canvas');
 const x=innerWidth*.72,y=innerHeight*.45,ev=(t,px,py)=>el.dispatchEvent(new PointerEvent(t,{pointerId:9,pointerType:'touch',isPrimary:true,clientX:px,clientY:py,button:0,buttons:t==='pointerup'?0:1,bubbles:true}));
 ev('pointerdown',x,y);if(!ms){for(let i=1;i<=20;i++)ev('pointermove',x+dx*i/20,y+dy*i/20);ev('pointerup',x+dx,y+dy);return res();}
 const t0=performance.now(),step=()=>{const k=Math.min(1,(performance.now()-t0)/ms),e=k<.5?2*k*k:1-(-2*k+2)**2/2;ev('pointermove',x+dx*e,y+dy*e);if(k<1)requestAnimationFrame(step);else{ev('pointerup',x+dx,y+dy);res();}};requestAnimationFrame(step);}),[dx,dy,ms]);

// ─── 녹화기(record-reels-winter.mjs와 같음 + 버리기) ───
async function recorder(page){
 const cdp=await page.context().newCDPSession(page),frames=[];let t0=null,events={};
 let live=true;cdp.on('Page.screencastFrame',f=>{if(live)frames.push({t:f.metadata.timestamp*1000,data:f.data});cdp.send('Page.screencastFrameAck',{sessionId:f.sessionId}).catch(()=>{});});
 return {
  async start(){await cdp.send('Page.startScreencast',{format:'jpeg',quality:90,maxWidth:1080,maxHeight:1920,everyNthFrame:1});t0=Date.now();const a=await page.evaluate(()=>window.__recStart());this.audioT0=a;await sleep(200);},
  mark(name){events[name]=(Date.now()-t0)/1000;console.log(`    · ${name} ${events[name].toFixed(2)}s`);},
  async stop(id,meta={}){const audio=await page.evaluate(()=>window.__recStop());await cdp.send('Page.stopScreencast');await sleep(200);live=false;await cdp.detach().catch(()=>{});
   return save(id,{frames,t0,audioT0:this.audioT0,audio,events,meta,errors:page.errors});},
  async discard(){await page.evaluate(()=>window.__recStop());await cdp.send('Page.stopScreencast');live=false;await cdp.detach().catch(()=>{});console.log(`    (버림: ${frames.length}장)`);},
 };
}
function ff(args){const r=spawnSync(FFMPEG,['-hide_banner','-loglevel','error','-y',...args],{stdio:['ignore','inherit','inherit']});if(r.status)throw new Error(`ffmpeg 실패: ${args.join(' ')}`);}
function save(id,{frames,t0,audioT0,audio,events,meta,errors}){
 if(!frames.length)throw new Error(`${id}: 프레임 없음`);
 const dir=`${out}/${id}-frames`;rmSync(dir,{recursive:true,force:true});mkdirSync(dir,{recursive:true});
 const list=[];frames.forEach((f,i)=>{const file=`${String(i).padStart(5,'0')}.jpg`;writeFileSync(`${dir}/${file}`,Buffer.from(f.data,'base64'));
  const start=i===0?t0:f.t,end=i+1<frames.length?frames[i+1].t:f.t+100;list.push(`file '${file}'`,`duration ${Math.max(.001,(end-start)/1000).toFixed(4)}`);});
 list.push(`file '${String(frames.length-1).padStart(5,'0')}.jpg'`);writeFileSync(`${dir}/list.txt`,list.join('\n'));
 const span=(frames.at(-1).t+100-t0)/1000,fps=frames.length/((frames.at(-1).t-frames[0].t)/1000||1);
 ff(['-f','concat','-safe','0','-i',`${dir}/list.txt`,'-vf','fps=30,scale=1080:1920:flags=lanczos,format=yuv420p','-c:v','libx264','-preset','medium','-crf','14','-r','30',`${out}/${id}.mp4`]);
 if(audio){writeFileSync(`${out}/${id}.webm`,Buffer.from(audio,'base64'));const lag=Math.max(0,(audioT0-t0));
  ff(['-i',`${out}/${id}.webm`,'-af',`adelay=${lag}|${lag},apad`,'-t',span.toFixed(3),'-ar','48000','-ac','2',`${out}/${id}.wav`]);rmSync(`${out}/${id}.webm`);}
 else ff(['-f','lavfi','-i','anullsrc=r=48000:cl=stereo','-t',span.toFixed(3),`${out}/${id}.wav`]);
 rmSync(dir,{recursive:true,force:true});
 const info={id,seconds:+span.toFixed(2),captureFps:+fps.toFixed(1),frames:frames.length,audio:!!audio,audioLagMs:audio?audioT0-t0:null,events,...meta,errors};
 writeFileSync(`${out}/${id}.json`,JSON.stringify(info,null,1));console.log(`  ✔ ${id} ${info.seconds}s · 캡처 ${info.captureFps}fps · 소리 ${info.audio?'있음':'없음'} · 오류 ${errors.length}`);return info;
}

// ─── 인형가게 열기·도우미 ───
async function openShop(browser){
 const context=await browser.newContext({viewport:{width:360,height:640},deviceScaleFactor:3,isMobile:true,hasTouch:true,userAgent:UA});
 // --carry 손인형,등인형: 걷기 장면만 다시 찍을 때 든 인형을 미리 넣음(도감에 있어야 들 수 있어 도감도 같이)
 const carry=opt.carry?opt.carry.split(','):null;
 await context.addInitScript(carry=>{if(sessionStorage.getItem('__reels'))return;sessionStorage.setItem('__reels','1');localStorage.clear();
  localStorage.setItem('aoworld:settings:v1',JSON.stringify({sound:true,volume:.7,music:true,hubTime:'auto'}));localStorage.setItem('gwanak-multi-name','동동');
  if(carry){const dex={};for(const id of carry)if(id)dex[id]={n:1,first:'2026-12-02'};
   localStorage.setItem('claw-world:v1',JSON.stringify({coins:30,lastGrant:null,coinV:3,plays:0,wins:0,dex,pity:{},seen:{},log:[],seenTip:false,mach:{}}));
   localStorage.setItem('aoworld:carry:v1',JSON.stringify({hand:carry[0]||null,back:carry[1]||null}));}},carry);
 await context.addInitScript(audioTap);
 // 알림·한 줄 안내·조이스틱 원은 늘 숨김(자막 자리). 전부 숨기기는 hideAll()
 await context.addInitScript(()=>{const css='.kh-toast,.kh-hint,.joy{display:none!important}';const add=()=>{const s=document.createElement('style');s.textContent=css;document.head.append(s);};if(document.head)add();else document.addEventListener('DOMContentLoaded',add);});
 const page=await context.newPage();page.errors=[];
 page.on('pageerror',e=>page.errors.push(e.message));page.on('console',m=>{if(m.type()==='error'&&!/WebSocket|favicon|ERR_|Failed to load resource/.test(m.text()))page.errors.push(m.text().slice(0,200));});
 await page.goto(`http://127.0.0.1:${PORT}/claw/?serverpick=off`);
 await page.waitForFunction(()=>window.claw&&window.claw.fps>0,null,{timeout:240000});
 await sleep(1500);await unlockSound(page);await sleep(400);await unlockSound(page);
 await page.evaluate(()=>{claw.seen(true);claw.setCoins(30);if(claw.hud.card)claw.hud.closeCard();});
 await page.waitForFunction(()=>claw.audio?.stats?.().unlocks>0||true,null,{timeout:3000}).catch(()=>{});
 const bgm=await page.evaluate(()=>!!window.__taps?.length);console.log(`  가게 열림 · 소리 받기 ${bgm?'연결됨':'없음'}`);
 return {context,page};
}
const unlockSound=page=>page.evaluate(()=>{for(const t of ['pointerdown','pointerup','click'])document.body.dispatchEvent(new PointerEvent(t,{bubbles:true}));dispatchEvent(new KeyboardEvent('keydown',{code:'KeyQ'}));});
const st=page=>page.evaluate(()=>claw.status());
const playSt=page=>page.evaluate(()=>claw.play.status());
const hideAll=(page,on)=>page.evaluate(on=>{let s=document.getElementById('reels-hide');if(!on){s?.remove();return;}if(s)return;s=document.createElement('style');s.id='reels-hide';
 s.textContent='.kh-pill,.uf-tr,.kh-acts,.kh-pad,.kh-tnum,.kh-timer,.kh-quit,.kh-mini,.kh-card,[data-uf]{visibility:hidden!important}';document.head.append(s);},on);
const tap=async(page,sel,ms=15000)=>{const el=await page.waitForSelector(sel,{state:'visible',timeout:ms});await el.tap();};
const waitCard=(page,kind,ms=40000)=>page.waitForFunction(k=>claw.hud.card===k,kind,{timeout:ms});
const goMachine=async(page,i)=>{await page.evaluate(i=>claw.goMachine(i),i);await sleep(1100);const s=await st(page);if(s.near!==i)throw new Error(`기계 ${i} 앞이 아님(near=${s.near})`);};
// 한 판 시작: 기계 앞 「한 판」 작은 단추(규칙 카드는 seen으로 건너뜀)
const startPlay=async page=>{await tap(page,'.kh-small[data-act=play]');await page.waitForFunction(()=>claw.play.mode==='play',null,{timeout:8000});};
// 십자 판 진짜 누르고 있기(d = right·left·up·down)
async function holdDir(page,d,ms){const b=await (await page.$(`.kh-dir[data-dir=${d}]`)).boundingBox();await page.mouse.move(b.x+b.width/2,b.y+b.height/2);await page.mouse.down();await sleep(ms);await page.mouse.up();}
// 걷기: 키보드(휴대폰 조이스틱과 같은 입력)
async function walk(page,code,ms){await page.keyboard.down(code);await sleep(ms);await page.keyboard.up(code);}
const setCam=(page,{yaw,pitch,dist})=>page.evaluate(c=>{if(c.yaw!=null)claw.cam.yaw=c.yaw;if(c.pitch!=null)claw.cam.pitch=c.pitch;if(c.dist!=null)claw.cam.dist=c.dist;},{yaw,pitch,dist});
// 집게 상태가 바뀌는 시각을 적기(drop → close → lift → … → result)
async function markClawStates(page,r,ms=40000){const seen=new Set();const t=Date.now();while(Date.now()-t<ms){const p=await page.evaluate(()=>({s:claw.play.status().claw?.state??null,card:claw.hud.card,res:claw.play.status().result?.kind??null}));
 if(p.s&&!seen.has(p.s)){seen.add(p.s);r.mark(p.s);}if(p.card==='result'){r.mark('result');return p.res;}await sleep(50);}throw new Error('집게 결과가 안 나옴');}

// ═══════════════ 장면 ═══════════════
const SHOTS={
 // 문으로 들어오기: 카메라가 가게 안(섬 쪽)에서 문을 보고, 동동이가 문에서 카메라 쪽으로 걸어 들어온다(얼굴이 보임). 화면 요소 없음
 async enter(page){await hideAll(page,true);
  await page.evaluate(()=>claw.teleport(0,4.6,0));await setCam(page,{yaw:Math.PI,pitch:.22,dist:3.0});await sleep(900);
  const r=await recorder(page);await r.start();await sleep(300);r.mark('in');await walk(page,'KeyS',2600);r.mark('stop');await sleep(500);
  r.mark('look');await drag(page,-150,0,1600);await sleep(900);
  const i=await r.stop('enter',{in:'in',st:(await st(page)).player});await hideAll(page,false);return i;},
 // 별빛 탑: 7줄(작은 인형) → 계속하기 → 11줄 꼭대기(큰 인형) → 업기
 async stack(page){await goMachine(page,MACH.stack);await sleep(600);
  const r=await recorder(page);await r.start();await sleep(300);r.mark('in');await startPlay(page);r.mark('play');
  const waitRun=()=>page.waitForFunction(()=>claw.play.status().stack?.phase==='run',null,{timeout:8000});
  const stopAt=async()=>{await waitRun();await sleep(120);const ok=await page.evaluate(()=>{const t=claw.play.stackAimTs(0);return t!=null&&claw.play.bigDown(t);});if(!ok)throw new Error('별빛 탑 누름 실패');};
  for(let row=1;row<=7;row++){await stopAt();r.mark(`row${row}`);}
  await waitCard(page,'choice',6000);r.mark('choice');await sleep(1100);await tap(page,'.kh-card [data-c=sgo]');r.mark('go');
  for(let row=8;row<=11;row++){await stopAt();r.mark(`row${row}`);}
  await waitCard(page,'result',9000);r.mark('result');const res=await page.evaluate(()=>claw.play.status().result);
  await sleep(1800);if(await page.$('.kh-card [data-c=carry]')){await tap(page,'.kh-card [data-c=carry]');r.mark('carry');await sleep(1600);}else{await tap(page,'.kh-card [data-c=stop]');await sleep(600);}
  const i=await r.stop('stack',{in:'in',result:res});return i;},
 // 가위로 툭: 진짜 누르고 있기로 가위를 줄 1(0.22)까지 → 카메라 다가감 → 줄이 칼날 가운데를 지나는 순간 싹둑(큰 루돌프) → 업기
 async string(page){await goMachine(page,MACH.string);await sleep(600);
  const r=await recorder(page);await r.start();await sleep(300);r.mark('in');await startPlay(page);r.mark('play');await sleep(700);
  r.mark('move');await page.evaluate(()=>claw.play.bigDown());
  await page.waitForFunction(()=>(claw.play.status().string?.u??0)>=.215,null,{timeout:6000,polling:8});await page.evaluate(()=>claw.play.bigUp());r.mark('stop');
  await page.waitForFunction(()=>claw.play.status().string?.phase==='k2',null,{timeout:8000});r.mark('zoom');await sleep(1200);
  const ok=await page.evaluate(()=>{const t=claw.play.stringAimTs(0,0);return t!=null&&claw.play.bigDown(t);});if(!ok)throw new Error('가위 누름 실패');r.mark('cut');
  await waitCard(page,'result',9000);r.mark('result');const res=await page.evaluate(()=>claw.play.status().result);
  await sleep(1800);if(res?.kind==='win'&&await page.$('.kh-card [data-c=carry]')){await tap(page,'.kh-card [data-c=carry]');r.mark('carry');await sleep(1600);}else{await tap(page,'.kh-card [data-c=stop]');await sleep(600);}
  const i=await r.stop('string',{in:'in',result:res});return i;},
  // 공 떨어뜨리기: 십자 판 진짜 누르기 → 노랑 구멍(1,1) 위로 맞춤 → 떨어뜨리기 → 쏙(성공이 나올 때까지 다시, 성공 판만 저장)
 async ball(page){await goMachine(page,MACH.ball);await sleep(600);let kinds=[];
  for(let k=1;k<=TRIES.ball;k++){
   if(k===1)await startPlay(page);else{await tap(page,'.kh-card [data-c=again]');await page.waitForFunction(()=>claw.play.mode==='play',null,{timeout:8000});}
   await page.waitForFunction(()=>claw.play.status().ball?.phase==='move',null,{timeout:8000});
   const r=await recorder(page);await r.start();await sleep(300);r.mark('in');
   await holdDir(page,'right',650);await sleep(150);await holdDir(page,'up',1250);await sleep(200);await page.evaluate(()=>claw.play.ballTo(-.03,-.03));await sleep(500);
   r.mark('drop');await tap(page,'.kh-big.kh-bar');await waitCard(page,'result',12000);r.mark('result');
   const res=await page.evaluate(()=>claw.play.status().result);kinds.push(res?.kind);console.log(`    공 ${k}판: ${res?.kind} ${res?.ball?.hole??''}`);
   if(res?.kind==='win'){await sleep(2200);await tap(page,'.kh-card [data-c=stop]');await sleep(500);return r.stop('ball',{in:'in',result:res,tries:kinds});}
   await r.discard();await sleep(300);}
  throw new Error(`공 떨어뜨리기 ${TRIES.ball}판 모두 실패: ${kinds.join(',')}`);},
 // 집게: 직원 도움(구멍 뒤에 인형 세움)으로 가장 위 인형을 겨눠 뽑기 → 내려감·조임·올라옴·구멍 → 성공 카드 「들고 다니기」(손). 성공 판만 저장
 async claw(page){await goMachine(page,MACH.claw);await sleep(600);let kinds=[];
  for(let k=1;k<=TRIES.claw;k++){
   await page.evaluate(()=>{claw.state.pity['claw-1']=5;});
   if(k===1)await startPlay(page);else{await tap(page,'.kh-card [data-c=again]');await page.waitForFunction(()=>claw.play.mode==='play',null,{timeout:8000});}
   await sleep(500);const r=await recorder(page);await r.start();await sleep(300);r.mark('in');
   await holdDir(page,'right',450);await sleep(120);await holdDir(page,'up',450);await sleep(200);const aim=await page.evaluate(()=>claw.aim(0));r.mark('aim');await sleep(600);
   r.mark('press');await tap(page,'.kh-big[data-act=press]');const kind=await markClawStates(page,r);kinds.push(kind);console.log(`    집게 ${k}판: ${kind} ${JSON.stringify(aim)}`);
   if(kind==='win'){await sleep(1800);await tap(page,'.kh-card [data-c=carry]');r.mark('carry');await sleep(1800);return r.stop('claw',{in:'in',result:await page.evaluate(()=>claw.play.status().result),tries:kinds});}
   await r.discard();await sleep(300);}
  throw new Error(`집게 ${TRIES.claw}판 모두 실패: ${kinds.join(',')}`);},
 // 인형 들고·업고 가게 걷기: 뒤쪽 통로(z −3.8, 진열장·벤치 배경. 큰 장식 공 (0,2.6)·(±3.2,−2.2)는 카메라가 들어가면 화면이 막혀 1.5m 이상 떨어짐)를
 //  카메라 쪽(+X)으로 걸어오며(손 인형) → 돌아서 멀어지며(등 인형). 화면 요소 없음. cam.yaw π/2 = −X를 봄, S = 카메라 쪽으로
 async walk(page){const carry=await page.evaluate(()=>JSON.parse(localStorage.getItem('aoworld:carry:v1')??'null'));console.log('    든 인형',JSON.stringify(carry));
  await hideAll(page,true);await page.evaluate(()=>claw.teleport(-3.0,-3.8,-Math.PI/2));await setCam(page,{yaw:Math.PI/2,pitch:.2,dist:2.6});await sleep(900);
  const r=await recorder(page);await r.start();await sleep(300);r.mark('in');await walk(page,'KeyS',2200);r.mark('front');await sleep(500);
  r.mark('turn');await drag(page,-525,0,1500);await sleep(300);r.mark('away');await walk(page,'KeyW',2600);await sleep(600);
  const i=await r.stop('walk',{in:'in',carry,st:(await st(page)).player});await hideAll(page,false);return i;},
};
export const SHOT_ORDER=Object.keys(SHOTS);

mkdirSync(out,{recursive:true});
const {createServer}=await import('vite');
const vite=await createServer({server:{port:PORT,host:'127.0.0.1',strictPort:true,hmr:false,watch:null},logLevel:'warn'});await vite.listen();
const browser=await chromium.launch({channel:'chrome',headless:true,args:['--enable-webgl','--ignore-gpu-blocklist','--use-angle=metal','--autoplay-policy=no-user-gesture-required']});
const done={},failed={};
try{const {context,page}=await openShop(browser);
 for(const id of names.length?names:SHOT_ORDER){if(!SHOTS[id])throw new Error(`장면 없음: ${id} (있는 것: ${SHOT_ORDER.join(',')})`);
  console.log(`● claw/${id}`);
  try{done[id]=await SHOTS[id](page);}catch(e){failed[id]=e.message;console.log(`  ✖ ${id}: ${e.message.split('\n')[0]}`);
   await page.evaluate(()=>{try{if(claw.hud.card)claw.hud.closeCard();claw.play.quit?.();claw.play.done?.();}catch{}}).catch(()=>{});await hideAll(page,false).catch(()=>{});}
 }
 const g=await st(page);console.log(`손님 인형(다른 회사 캐릭터) ${g.guests}개 · 콘솔 오류 ${page.errors.length}`);if(g.guests)failed.guests='손님 인형이 켜져 있음';
 await context.close();}
finally{await browser.close();await vite.close();}
console.log(JSON.stringify({done:Object.keys(done),failed},null,1));if(Object.keys(failed).length)process.exitCode=1;
