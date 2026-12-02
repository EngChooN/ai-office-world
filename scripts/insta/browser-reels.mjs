// 인스타 릴스를 "로그인된 크롬"으로 올리기. 공식 API는 쓰지 않는다(12-02 대표 결정).
// 로그인은 scripts/insta/browser-login.mjs 로 한 번 해 둔 .instagram/browser-profile 을 그대로 쓴다. 비밀번호는 다루지 않는다.
//   미리보기(기본): node scripts/insta/browser-reels.mjs 영상.mp4 caption.md
//       → 만들기 → 영상 올리기 → 원본(9:16) 비율 → 캡션 입력 → 「공유하기」 바로 앞에서 화면 캡처만 저장하고 닫는다. 절대 게시하지 않는다.
//   게시:            node scripts/insta/browser-reels.mjs 영상.mp4 caption.md --게시 --계정 <인스타 아이디>
//       (로그인한 계정이 --계정 과 다르면 멈춘다)
//       → 공유하기를 누르고, 올라간 릴스 주소를 찾아 출력한다.
// 캡션 파일: 「## 인스타 본문」 아래 ``` 덩어리가 있으면 그것만, 없으면 파일 전체를 캡션으로 쓴다.
// 같은 영상(내용 해시 기준)은 두 번 올리지 않는다. 기록: .instagram/browser-posts.json
// 로그인 풀림·계정 확인 요청이 보이면 그 자리에서 멈추고 알린다(종료 코드 2).
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {existsSync,mkdirSync,readFileSync,writeFileSync,renameSync,statSync} from 'node:fs';
import {join,resolve,basename} from 'node:path';
import {chromium} from 'playwright';

const ROOT=resolve(import.meta.dirname,'../..');
const DIR=join(ROOT,'.instagram');
const PROFILE=join(DIR,'browser-profile');
const LOG=join(DIR,'browser-posts.json');
const SHOTS=join(DIR,'browser-shots');
const CAPTION_MAX=2200;

// ---------- 입력 ----------
const args=process.argv.slice(2);
const publish=args.includes('--게시')||args.includes('--publish');
const acctAt=args.findIndex(a=>a==='--계정'||a==='--account');
const account=acctAt>=0?args[acctAt+1]?.replace(/^@/,''):null;
const [videoArg,captionArg]=args.filter((a,i)=>!a.startsWith('--')&&!(acctAt>=0&&i===acctAt+1));
if(!videoArg||!captionArg){
 console.log('쓰기: node scripts/insta/browser-reels.mjs 영상.mp4 caption.md [--게시]\n  --게시 없이 돌리면 「공유하기」 앞에서 캡처만 하고 멈춥니다.');
 process.exit(1);
}
const video=resolve(videoArg),captionFile=resolve(captionArg);
for(const p of[video,captionFile])if(!existsSync(p)){console.error(`파일이 없습니다: ${p}`);process.exit(1);}
if(publish&&!account){console.error('게시할 때는 --계정 <인스타 아이디> 를 꼭 적어 주세요(다른 계정에 올라가는 것을 막습니다).');process.exit(1);}
if(!/\.mp4$/i.test(video)){console.error('영상은 .mp4 만 받습니다.');process.exit(1);}
if(!existsSync(PROFILE)){console.error('로그인 프로필이 없습니다. 먼저 node scripts/insta/browser-login.mjs 로 로그인해 주세요.');process.exit(1);}
try{execFileSync('git',['-C',ROOT,'check-ignore','-q','.instagram/browser-posts.json'],{stdio:'ignore'});}
catch{console.error('.instagram/ 이 .gitignore 에 없습니다. 로그인 정보가 커밋될 수 있어 멈춥니다.');process.exit(1);}

export function readCaption(text){
 const m=text.match(/##\s*인스타 본문\s*\n+```[^\n]*\n([\s\S]*?)\n```/);
 return(m?m[1]:text).replace(/\r\n/g,'\n').trim();
}
const caption=readCaption(readFileSync(captionFile,'utf8'));
if(!caption){console.error('캡션이 비어 있습니다.');process.exit(1);}
if([...caption].length>CAPTION_MAX){console.error(`캡션이 ${[...caption].length}자입니다. 인스타 한도 ${CAPTION_MAX}자를 넘습니다.`);process.exit(1);}

// ---------- 중복 게시 막기 ----------
const hash=createHash('sha256').update(readFileSync(video)).digest('hex');
const readLog=()=>{try{return JSON.parse(readFileSync(LOG,'utf8'));}catch{return{posts:{}};}};
function writeLog(entry){
 const log=readLog();log.posts[hash]={...log.posts[hash],...entry,file:basename(video),at:new Date().toISOString()};
 mkdirSync(DIR,{recursive:true});writeFileSync(LOG+'.tmp',JSON.stringify(log,null,1)+'\n',{mode:0o600});renameSync(LOG+'.tmp',LOG);
}
const prev=readLog().posts[hash];
if(prev&&(prev.status==='posted'||prev.status==='posting')){
 console.error(`이 영상은 이미 ${prev.status==='posted'?'게시됐습니다':'게시를 시도했습니다(결과 불명)'} — ${prev.at} ${prev.url??''}`);
 console.error(`정말 다시 올리려면 ${LOG} 에서 이 항목(${hash.slice(0,12)}…)을 지운 뒤 다시 돌려 주세요.`);
 if(publish)process.exit(1);
 console.log('(미리보기라 계속 진행합니다.)');
}

// ---------- 도우미 ----------
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const pause=(min=1500,max=3500)=>sleep(min+Math.random()*(max-min)); // 사람처럼 단계 사이 쉬기
const stamp=new Date().toISOString().replace(/[:.]/g,'-').slice(0,19);
mkdirSync(SHOTS,{recursive:true});
const say=m=>console.log(`· ${m}`);
function notify(msg){try{execFileSync('osascript',['-e',`display notification ${JSON.stringify(msg)} with title "인스타 릴스 올리기"`]);}catch{}}

class Stop extends Error{constructor(msg,code=1){super(msg);this.code=code;}}

let ctx;
try{
 ctx=await chromium.launchPersistentContext(PROFILE,{channel:'chrome',headless:false,viewport:{width:1280,height:900},locale:'ko-KR',args:['--window-size=1300,1000']});
}catch(e){
 console.error('크롬을 열지 못했습니다. 같은 프로필로 열린 창(browser-login 등)이 있으면 닫고 다시 해 주세요.\n'+e.message.split('\n')[0]);
 process.exit(1);
}
const page=ctx.pages()[0]??await ctx.newPage();
const shot=async name=>{const p=join(SHOTS,`${stamp}-${name}.png`);await page.screenshot({path:p}).catch(()=>{});return p;};
/** 올리기 창만 찍는다(뒤 피드의 남의 사진이 안 찍히게). 창이 없으면 전체 화면. */
const dialogShot=async name=>{const p=join(SHOTS,`${stamp}-${name}.png`);const d=page.locator('div[role="dialog"]').filter({has:page.locator('div[role="textbox"], svg')}).last();
 if(await d.isVisible().catch(()=>false)&&await d.screenshot({path:p}).then(()=>true,()=>false))return p;return shot(name);};

/** 로그인 풀림·계정 확인 요청이면 바로 멈춘다. */
async function guard(){
 const url=page.url();
 const loggedIn=(await ctx.cookies('https://www.instagram.com')).some(c=>c.name==='sessionid'&&c.value);
 const badUrl=/\/accounts\/login|\/challenge|\/auth_platform|\/accounts\/suspended|two_factor|\/checkpoint/.test(url);
 const body=await page.locator('body').innerText({timeout:3000}).catch(()=>'');
 const badText=/본인 확인|계정 확인|보안 코드|비정상적인 활동|의심스러운|Confirm it's you|Help us confirm|suspicious|unusual activity|security code|We suspended/i.test(body);
 if(!loggedIn||badUrl||badText){
  const p=await shot('stopped-login');
  throw new Stop(`로그인이 풀렸거나 계정 확인 요청이 떴습니다. 여기서 멈춥니다. (화면: ${p})\n  → node scripts/insta/browser-login.mjs 로 직접 다시 로그인·확인해 주세요.`,2);
 }
}

/** 보이는 첫 후보를 찾아 돌려준다(한국어·영어 화면 모두). */
async function firstVisible(locators,what,timeout=20e3){
 const end=Date.now()+timeout;
 while(Date.now()<end){
  for(const l of locators){
   const n=await l.count().catch(()=>0);
   for(let i=0;i<n;i++){const it=l.nth(i);if(await it.isVisible().catch(()=>false))return it;}
  }
  await sleep(500);
 }
 const p=await shot('not-found');
 throw new Stop(`「${what}」을(를) 찾지 못했습니다. 인스타 화면이 바뀌었을 수 있습니다. (화면: ${p})`);
}
const dialog=()=>page.locator('div[role="dialog"]');
const btn=(re,scope=dialog())=>[scope.locator('div[role="button"], button').filter({hasText:re})];
const exact=words=>new RegExp(`^\\s*(${words.join('|')})\\s*$`);

async function myReelLinks(user){
 if(!user)return[];
 await page.goto(`https://www.instagram.com/${user}/reels/`,{waitUntil:'domcontentloaded'});
 await pause(3000,5000);await guard();
 return page.locator('a[href*="/reel/"]').evaluateAll(as=>[...new Set(as.map(a=>new URL(a.href).pathname.match(/\/reel\/[^/]+/)?.[0]).filter(Boolean))]);
}

let code=0;
try{
 say(`영상: ${video} (${(statSync(video).size/1e6).toFixed(1)}MB)`);
 say(`캡션: ${[...caption].length}자 — 「${caption.split('\n')[0].slice(0,40)}」…`);
 say(publish?'모드: 게시 (공유하기까지 누릅니다)':'모드: 미리보기 (공유하기 앞에서 멈춥니다)');

 await page.goto('https://www.instagram.com/',{waitUntil:'domcontentloaded'});
 await pause(3000,5000);
 await guard();
 // 처음 뜨는 알림 켜기 등 팝업은 「나중에 하기」로 닫는다.
 for(let i=0;i<2;i++){
  const later=page.locator('div[role="dialog"] button, div[role="dialog"] div[role="button"]').filter({hasText:exact(['나중에 하기','Not Now','Not now'])});
  if(await later.first().isVisible().catch(()=>false)){await later.first().click();await pause();}
 }

 // 내 아이디(올라간 릴스 주소 찾기용)
 const user=await page.locator('a[href^="/"]').filter({has:page.locator('img[alt*="프로필 사진"], img[alt*="profile picture"]')}).evaluateAll(as=>as.map(a=>a.getAttribute('href').split('/')[1]).find(Boolean)).catch(()=>null);
 say(`계정: ${user??'(확인 못 함)'}`);
 if(account&&user!==account){const p=await shot('wrong-account');throw new Stop(`로그인한 계정(${user??'모름'})이 --계정 ${account} 와 다릅니다. 멈춥니다. (화면: ${p})`);}
 const before=publish?await myReelLinks(user):[];
 if(publish){await page.goto('https://www.instagram.com/',{waitUntil:'domcontentloaded'});await pause(3000,5000);await guard();}

 // 1) 만들기 → 게시물
 const create=await firstVisible([
  page.locator('a, div[role="button"]').filter({has:page.locator('svg[aria-label="새로운 게시물"], svg[aria-label="New post"]')}),
  page.locator('a, div[role="button"]').filter({hasText:exact(['만들기','Create'])}),
 ],'만들기');
 say('만들기 누름');await create.click();await pause();
 const postItem=page.locator('a, div[role="button"], div[role="menuitem"], span').filter({hasText:exact(['게시물','Post'])});
 await sleep(800);
 if(await postItem.first().isVisible().catch(()=>false)){
  const item=await firstVisible([postItem],'게시물',5e3);say('게시물 누름');await item.click();await pause();
 }
 await guard();

 // 2) 영상 고르기 (파일 창 대신 입력칸에 바로 넣는다)
 await firstVisible([dialog().locator('div[role="button"], button').filter({hasText:/컴퓨터에서 선택|Select from computer/})],'컴퓨터에서 선택');
 await pause(1000,2000);
 await dialog().locator('input[type="file"]').first().setInputFiles(video);
 say('영상 넣음, 올라가기를 기다립니다');await pause(4000,6000);
 // 「동영상 게시물은 이제 릴스로 공유됩니다」 안내
 const ok=page.locator('div[role="dialog"] button').filter({hasText:exact(['확인','OK'])});
 if(await ok.first().isVisible().catch(()=>false)){await ok.first().click();await pause();}
 await guard();

 // 3) 자르기 → 원본(9:16)
 const cropBtn=await firstVisible([dialog().locator('div[role="button"], button').filter({has:page.locator('svg[aria-label="자르기 선택"], svg[aria-label="Select crop"]')})],'자르기 선택',60e3);
 await cropBtn.click();await pause(1000,2000);
 const ratio=await firstVisible([
  dialog().getByText(exact(['원본','Original'])),
  dialog().getByText(exact(['9:16'])),
 ],'원본 비율');
 say(`비율: ${(await ratio.innerText()).trim()} 선택`);await ratio.click();await pause();
 await dialogShot('1-crop');

 // 4) 다음 → (편집) → 다음 → 캡션 화면
 for(const step of['자르기','편집']){
  const next=await firstVisible(btn(exact(['다음','Next'])),`다음(${step})`);
  await next.click();say(`다음 (${step} 끝)`);await pause(2500,4500);await guard();
 }

 // 5) 캡션 입력 — 줄마다 천천히
 const box=await firstVisible([dialog().locator('div[role="textbox"][contenteditable="true"]')],'캡션 입력칸');
 await box.click();await pause(800,1500);
 const lines=caption.split('\n');
 for(let i=0;i<lines.length;i++){
  if(lines[i])await page.keyboard.insertText(lines[i]);
  // 줄 끝이 #태그·@이름이면 추천 목록이 떠서 Enter가 추천 태그로 바뀔 수 있다 → 띄어쓰기로 목록을 닫는다.
  if(/[#@][^\s#@]+$/.test(lines[i])){await sleep(300);await page.keyboard.insertText(' ');}
  if(i<lines.length-1)await page.keyboard.press('Enter');
  await sleep(150+Math.random()*350);
 }
 await pause();
 const norm=t=>t.replace(/[ \t]+\n/g,'\n').replace(/\n+/g,'\n').trim();
 const typed=norm(await box.innerText()),want=norm(caption);
 if(typed!==want){
  const p=await shot('caption-mismatch');
  throw new Stop(`캡션이 다르게 들어갔습니다(입력 ${[...typed].length}자 / 원래 ${[...want].length}자). (화면: ${p})`);
 }
 say(`캡션 입력 확인 (${[...typed].length}자)`);

 // 6) 공유하기
 const share=await firstVisible(btn(exact(['공유하기','Share'])),'공유하기');
 await share.scrollIntoViewIfNeeded().catch(()=>{});await pause();
 const preview=await dialogShot(publish?'2-before-share':'preview');
 say(`공유하기 앞 화면: ${preview}`);
 if(!publish){
  writeLog({status:prev?.status==='posted'?'posted':'previewed',...(prev?.url?{url:prev.url}:{}),previewShot:preview});
  console.log(`PREVIEW_OK ${preview}`);
 }else{
  await guard();
  writeLog({status:'posting'});
  await share.click();say('공유하기 누름, 올라가기를 기다립니다');
  await firstVisible([page.getByText(/릴스가 공유되었습니다|게시물이 공유되었습니다|Your reel has been shared|Your post has been shared/)],'공유 완료 안내',5*60e3);
  await dialogShot('3-shared');await pause(3000,5000);
  // 새로 생긴 릴스 주소 찾기 (처리에 시간이 걸릴 수 있어 몇 번 다시 본다)
  let url=null;
  for(let i=0;i<6&&!url;i++){
   const after=await myReelLinks(user);
   const fresh=after.find(h=>!before.includes(h));
   if(fresh)url=`https://www.instagram.com${fresh}`;else await sleep(20e3);
  }
  writeLog({status:'posted',url});
  console.log(url?`POSTED ${url}`:`POSTED (주소는 못 찾았습니다. 프로필 릴스 탭에서 확인해 주세요: https://www.instagram.com/${user??''}/reels/)`);
  notify(url?`릴스가 올라갔습니다: ${url}`:'릴스가 올라갔습니다(주소 확인 필요)');
 }
}catch(e){
 code=e instanceof Stop?e.code:1;
 if(!(e instanceof Stop))await shot('error');
 console.error(`멈춤: ${e.message}`);
 notify(code===2?'로그인·계정 확인이 필요합니다. 멈췄습니다.':'릴스 올리기가 멈췄습니다.');
}finally{
 await pause(1000,2000);
 await ctx.close().catch(()=>{});
}
process.exit(code);
