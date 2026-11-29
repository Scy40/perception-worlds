import { pilotLamp, pathX, floorAt } from './cabin-route.mjs?survey=9';
import * as THREE from './vendor/three.module.js';
import { ReachGrab, EyeAim, Pinch, handCursor } from './gesture.mjs?survey=2';
import { ECHO_DURATION, fireflyEchoStrength, keepDockClear, makePond, shore } from './pond.mjs?survey=13';
import { eyeCenter, HeadWindow, WindowProjection, quietLook, followAngle } from './window-view.mjs?survey=9';

const $ = id => document.getElementById(id);
const enableSound = $('enableSound');
const anomalyArrow=$('anomalyMarker');
const findingBubble=$('findingBubble'), findingOutline=$('findingOutline');
const findingCue=$('findingCue'), findingEdge=$('findingEdge'), findingRecord=$('findingRecord');
const surveyDock=$('surveyDock'), surveyList=$('surveyList'), surveyToggle=$('surveyListToggle');
const surveyPrimary=$('surveyPrimary'), surveyCompare=$('surveyCompare');
const surveyControls=['surveyPrimary','surveyCompare','surveyListToggle','anomalyMarker','findingRecord'];
for(const id of surveyControls)$(id).addEventListener('click',()=>chapterAction(id));
$('backDoor').addEventListener('click',()=>chapterAction('backDoor'));
const video = $('camera');
const canvas = $('world'), overlay = $('trackingOverlay'), pen = overlay.getContext('2d');
const startup = window.lotusStartup;
$('startup').dataset.modules='ready';
startup.stage('正在绘制湖面和睡莲…','湖面场景准备超时，请重新加载。');
await new Promise(resolve => requestAnimationFrame(() => setTimeout(resolve, 0)));
const compact = matchMedia('(pointer: coarse)').matches || (navigator.hardwareConcurrency || 8) <= 4;
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: !compact, powerPreference: 'low-power' });
} catch (error) {
  console.error(error);
  startup.problem('无法启动 WebGL。请检查浏览器的图形加速，或换用支持 WebGL 2 的浏览器后重试。');
  throw error;
}
const camera = new THREE.PerspectiveCamera(46, 16 / 9, 0.07, 110);
const viewShift = new THREE.Vector3(), desiredShift = new THREE.Vector3();
const windowView = new WindowProjection(camera);
const tracker = new HeadWindow();
const { scene, update: updatePond, info: locate, reflect, steer, targetCount } = makePond({ reflections: !compact, compact });
canvas.addEventListener('webglcontextlost',event=>{
  event.preventDefault();
  releaseCamera();
  $('intro').hidden=false;
  startup.problem('图形连接已中断，请重新加载场景。');
});

const pinch=new Pinch();
let ringFlashUntil=-Infinity;
let releaseSince=0;
let routeStop=0,optionalWait=0,heldOpen=0,handGone=0;
const detector=new ReachGrab(), eyes=new EyeAim();
const explorer=new THREE.Vector3(), insect=new THREE.Vector3(), waypoint=new THREE.Vector3(), projected=new THREE.Vector3();
const currentNotes=new Set();
const handPaths=[[0,1,2,3,4],[0,5,6,7,8],[5,9,10,11,12],[9,13,14,15,16],[13,17,18,19,20],[17,0]];
const cabinPhases=['descent','observe','teach','choose','walk','inspect','complete','exitWalk','exitReady'];
const greenhousePhase=()=>cabinPhases.includes(phase);
const clamp=THREE.MathUtils.clamp;
let stream,hand,face,facePoints,handPoints,house;
let audio,gain,habitat,nextBird=0,soundOn=true;
let phase='idle',phaseAt=0,started=false,foundCount=0,phaseTime=0,gameTime=0;
let yaw=0,pitch=0,turnTo=0,tiltTo=0,headYaw=0,headTilt=0,echo=0,pulse=null,nextEcho=0;
const flightStart=new THREE.Vector3(),destination=new THREE.Vector3(),flightDirection=new THREE.Vector3();
let lastFrame=performance.now(),lastFaceAt=-Infinity,lastHandAt=-Infinity,lastVideo=-1,faceNext=true;

let faceHold=420, handHold=400, previousFace=-Infinity, previousHand=-Infinity;
let briefOcclusionUntil=-Infinity, missingFace=false;
let visibilityEpoch=0;
const facePresent=now=>tracker.neutral && (missingFace?now<briefOcclusionUntil:now-lastFaceAt<faceHold);
let screen=null,palm=null,ready=false,lockUntil=0,missUntil=0,anchored=false;
let cameraBusy=false, retryAt=0, startupProblem='', generation=0;
let introDrawn=false;

const tasks={daylight:'沿湖看日落',firstEcho:'听第一声回声',discovery:'发现萤火虫',hunt:'张手靠近，合手接住萤火虫',found:'张开手，让它带路',flight:'循着回声前进',end:'前往巡检灯',descent:'沿玻璃坡道进入水下温室',observe:'先看铃兰的外形',teach:'扫描并比对铃兰',choose:'自由选择下一处花台',walk:'沿步道前往花台',inspect:'每个花台归档一处发现',complete:'自由探索'};
function headingTo(target){
  const dx=target.x-explorer.x,dz=target.z-explorer.z;
  const angle=Math.atan2(-dx,-dz)-yaw;
  turnTo=yaw+Math.atan2(Math.sin(angle),Math.cos(angle));
  tiltTo=Math.atan2(target.y-explorer.y,Math.hypot(dx,dz));
}
let saved=false;
try{saved=localStorage.getItem('lotus-bay:glasshouse')==='1';}catch{}
let menu=false, focusPlant=null, viewed=null, handSpecimen=null, dwell=0, actionKey='';
let revealedFinding=null, announcedFinding=null, illustratedFinding=null;
let cursorPosition={x:.5,y:.5};
let reviewing=false,viewHeight=innerHeight;
const checkpoints=['backDoor','fromBay','fromHouse','resumeRun'];
function resetFocus(){focusPlant=viewed=handSpecimen=revealedFinding=announcedFinding=illustratedFinding=null;dwell=0;ready=false;detector.reset();screen=null;}
function openMenu(open){
  menu=open;ready=false;pinch.reset();
  anomalyArrow.hidden=findingOutline.hidden=true;
  findingBubble.hidden=true;
  surveyDock.inert=open;
  $('menuTitle').textContent=phase==='complete'?'温室 · 自由探索':'选择体验起点';
  $('fromBay').textContent=phase==='complete'?'回到睡莲湾':'从睡莲湾开始';actionKey='';detector.reset();silence();
  $('plantLabels').hidden=open;$('guideText').hidden=open;$('echoStatus').hidden=open;
  $('chapterMenu').hidden=!open;$('marker').hidden=open;$('fromHouse').classList.toggle('locked',!saved);
  $('fromHouse').textContent=saved?(phase==='complete'?'再巡检一次':'从温室开始'):'到达温室后解锁';
  $('resumeRun').textContent=phase==='complete'?'继续探索':'继续当前体验';
  for(const id of checkpoints)$(id).classList.toggle('hot',false);
  if(open)audio?.suspend();else if(soundOn)ensureAudio();
}
function chapterAction(id){
  if(id==='surveyListToggle'){setSurveyList(surveyList.hidden);return;}
  if(id==='anomalyMarker'){toggleFinding();return;}
  if(id==='surveyCompare'){
    if(revealedFinding===viewed)comparePlant();else toggleFinding();
    return;
  }
  if(id==='findingRecord'){recordFinding();return;}
  if(id==='surveyPrimary'){useSurveyPrimary();return;}
  if(id==='backDoor'){openMenu(true);return;}
  if(id==='fromHouse'&&!saved)return;
  openMenu(false);
  if(id==='fromBay')begin();
  if(id==='fromHouse')enterHouse();
}
function hitControl(id,point){
  const node=$(id);
  if(!point||node.hidden||node.disabled||(id==='fromHouse'&&!saved))return '';
  const r=(menu&&['fromBay','fromHouse'].includes(id)?node.parentElement:node).getBoundingClientRect();
  const x=point.x*innerWidth,y=point.y*innerHeight;
  return r.width&&r.height&&x>=r.left-7&&x<=r.right+7&&y>=r.top-6&&y<=r.bottom+6?id:'';
}
function controlAt(point){
  if(menu)return checkpoints.slice(1).find(id=>hitControl(id,point))||'';
  if(!greenhousePhase())return hitControl('backDoor',point);
  if(pinch.target==='anomalyMarker'&&!anomalyArrow.hidden&&!anomalyArrow.disabled)return 'anomalyMarker';
  if(pinch.target==='findingRecord'&&!findingBubble.hidden&&!findingRecord.hidden&&!findingRecord.disabled)return 'findingRecord';
  return ['backDoor',...surveyControls].find(id=>hitControl(id,point))||'';
}
function menuHand(now,pressed,id){
  if(actionKey!==id){detector.reset();actionKey=id;}
  for(const k of [...checkpoints,...surveyControls])$(k).classList.toggle('hot',k===id);
  if(!id&&!menu)return false;
  const g=detector.update(handPoints,video.videoWidth/video.videoHeight,!!id,now,handHold);
  if(id&&(pressed||(!greenhousePhase()&&g?.action==='grab'))&&facePresent(now))chapterAction(id);
  return true;
}
const stationNames = ['育苗台', '水培台'];
const stationViews = [
  {z:-29.25, aim:new THREE.Vector3(-.43,-4.10,-33.30)},
  {z:-34.3, aim:new THREE.Vector3(2.08,-4.10,-38.25)}
];
const junctionZ = -27.65;
const entranceAim = new THREE.Vector3(.02,-4.05,-33);
const stationSigns = [
  {name:'育苗台', point:new THREE.Vector3(-.78,-3.98,-32.3), station:0},
  {name:'水培台', point:new THREE.Vector3(2.22,-3.98,-32.3), station:1}
];
let station=-1, chosenSign=null, scanning=null, focusAge=0;
let nextHouseFocus=null, nextHouseFocusAge=0;
const crossSign={name:'',point:new THREE.Vector3(),station:0};
const exitAim=new THREE.Vector3(.76,-3.84,-41.64);
const exitStopZ=-38.55;
const returnSign={name:'回到过道',point:new THREE.Vector3(),station:-1};
let cabinLoad, cabinAttempts=0, enteringHouse=false;
function loadCabin(){
  if(!cabinLoad){
    const attempt=cabinAttempts++;
    cabinLoad=withTimeout(import('./cabin.mjs?survey=11&attempt='+attempt),30000)
      .catch(error=>{cabinLoad=null;throw error;});
  }
  return cabinLoad;
}
async function enterHouse(){
  if(enteringHouse)return;
  enteringHouse=true;
  $('intro').hidden=false;
  startup.stage('正在准备第二幕 · 水下温室…','温室加载超时，请重试。',32000);
  try{
    const {makeCabin}=await loadCabin();
    house??=makeCabin(scene,{compact,reducedMotion});
  }catch(error){
    console.warn(error);
    startup.problem('温室加载失败，请检查网络后重试。',enterHouse);
    return;
  }finally{enteringHouse=false;}
  startup.done();$('intro').hidden=true;
  house.restartSurvey();house.open();house.arrange();
  cursorPosition={x:.5,y:.5};palm=null;pinch.reset();
  try{localStorage.setItem('lotus-bay:glasshouse','1');}catch{}
  saved=true;
  resetFocus();station=-1;scanning=chosenSign=null;reviewing=false;pulse=null;echo=0;
  setSurveyList(false);surveyList.replaceChildren();
  explorer.set(pathX(-18),0,-18);insect.copy(pilotLamp);
  headingTo(entranceAim);yaw=turnTo;pitch=tiltTo;
  changePhase('descent');labelsReady();
}
function labelsReady(){
  const root=$('plantLabels');root.replaceChildren();
  anomalyArrow.hidden=findingOutline.hidden=true;
  for(const item of [...house.pots,...stationSigns,crossSign,returnSign]){
    const tag=document.createElement('button');
    tag.type='button';tag.className='plantLabel';tag.hidden=true;root.appendChild(tag);item.tag=tag;
    tag.addEventListener('click',()=>{
      chosenSign=item.point?item:null;focusPlant=item.group?item:null;
      confirmHouse(true);
    });
  }
}
function plantPoint(p){
  return p.group.position.clone().add(new THREE.Vector3(0,.43,0));
}
function plantProgress(){return house.pots.filter(p=>p.marked).length;}
function surveyComplete(){return house.pots.every(p=>!p.extra||p.marked);}
function recordCount(){return surveyComplete()?'巡检完成':plantProgress()?'继续查找形态变化':'寻找形态变化';}
function specimenLabel(plant){
  if(plant.demo)return plant.kind;
  const sameKind=house.pots.filter(p=>!p.demo&&p.station===plant.station&&p.kind===plant.kind);
  if(sameKind.length<2)return plant.kind;
  return (sameKind[0]===plant?'靠入口的':'靠内的')+plant.kind;
}
function specimenSymbol(plant){
  if(plant.marked)return '✓';
  if(!plant.scanned)return '◇';
  return plant.extra?'✦':'○';
}
function specimenTag(plant){
  const name=specimenLabel(plant);
  if(name===plant.kind)return name;
  return plant.kind+(name.startsWith('靠入口')?' · 近侧':' · 内侧');
}
function markPlant(p){
  if(!p.extra||p.marked)return;
  p.marked=true;
  if(surveyComplete() && phase!=='complete'){house.unlockExit();changePhase('complete');}
  $('count').textContent=recordCount();
  note(0,850,.16,.14);note(.15,1140,.19,.12);
}
function moveStation(next){
  anomalyArrow.hidden=findingOutline.hidden=true;
  station=next;reviewing=false;viewed=focusPlant=chosenSign=revealedFinding=null;focusAge=0;
  house.clearReading();house.setFocus(null);
  if(next<0)house.setRadar(false);
  changePhase('walk');
}
function toggleFinding(){
  if(menu||scanning||house.changingView()||!viewed?.scanned||!viewed.extra)return;
  revealedFinding=revealedFinding===viewed?null:viewed;
}
function recordFinding(){
  if(!viewed?.scanned||!viewed.extra||viewed.marked||scanning||house.changingView()||menu)return;
  markPlant(viewed);
  revealedFinding=null;
  reviewing=false;
  house.setRadar(false);
}
function comparePlant(){
  if(menu||scanning||house.changingView()||!viewed?.scanned||!viewed.extra)return;
  revealedFinding=viewed;
  reviewing=house.radarEnabled();
  house.setRadar(!reviewing,undefined,true);
}
function useSurveyPrimary(){
  if(menu||scanning||reviewing||house.changingView())return;
  if(phase==='exitReady'){moveStation(-1);return;}
  if(surveyComplete()&&phase!=='exitWalk'){
    viewed=focusPlant=chosenSign=null;
    house.clearReading();house.setFocus(null);
    house.setRadar(false);changePhase('exitWalk');return;
  }
  if(!chosenSign&&viewed?.extra&&!viewed.marked){recordFinding();return;}
  confirmHouse(true);
}
function confirmHouse(explicit=false){
  if(menu||scanning||reviewing||house.changingView())return;
  if(chosenSign && focusAge<.12)return;
  if(chosenSign){moveStation(chosenSign.station);return;}
  const p=focusPlant||(explicit?viewed:null);
  if(!p || !['teach','inspect','complete'].includes(phase) || (p.demo && p.scanned))return;
  if(p.scanned&&p.extra&&viewed===p&&!p.marked){revealedFinding=p;return;}
  const entering=!house.radarEnabled();
  scanning=p;house.scanAt(entering?plantPoint(p):explorer,p);
  if(entering)scanSound();
}
function progressHouse(dt){
  const atEntrance=['descent','observe','teach'].includes(phase);
  const atExit=phase==='exitWalk'||phase==='exitReady';
  const dest=atExit?exitStopZ:atEntrance||station<0?junctionZ:stationViews[station].z;
  explorer.z+=clamp(dest-explorer.z,-dt*2.4,dt*2.4);
  explorer.x=pathX(explorer.z);explorer.y=floorAt(explorer.z)+1.3;
  const aim=atExit?exitAim:atEntrance?(innerWidth<innerHeight?plantPoint(house.teacher):entranceAim):
    station<0?entranceAim:stationViews[station].aim;
  headingTo(aim);
  if(phase==='descent'){
    const t=clamp((-18-explorer.z)/(-18-junctionZ),0,1);
    insect.lerpVectors(pilotLamp,house.teacher.group.position,t);
    insect.y+=.30*t+.45*Math.sin(t*Math.PI);
    if(t>=.999)changePhase('observe');
  }
  if(phase==='observe'&&phaseTime>=3600)changePhase('teach');
  if(phase==='walk'&&Math.abs(dest-explorer.z)<.05){
    if(station>=0){
      const right=new THREE.Vector3(explorer.z-aim.z,0,aim.x-explorer.x).normalize();
      crossSign.station=1-station;
      crossSign.name=stationNames[crossSign.station];
      crossSign.point.copy(aim).addScaledVector(right,station===0?.82:-.82);
      crossSign.point.y+=.48;
      returnSign.point.copy(aim);returnSign.point.y-=.61;
    }
    changePhase(station<0?'choose':surveyComplete()?'complete':'inspect');
  }
  if(phase==='exitWalk'&&Math.abs(dest-explorer.z)<.05)changePhase('exitReady');
  if(scanning&&house.scanReady()){
    if(viewed!==scanning)revealedFinding=null;
    viewed=scanning;scanning.scanned=true;
    scanning=null;
  }
  if(phase==='teach'&&house.teacher.scanned&&house.scanReady()){
    resetFocus();focusAge=0;house.setRadar(false);changePhase('choose');
  }
}
function observeBeds(dt){
  let candidate=null, best=Infinity;
  handSpecimen=null;
  const old=focusPlant||chosenSign;
  const items=[...house.pots,...stationSigns,crossSign,returnSign];
  const overview=phase==='choose';
  const overviewPlants=overview ? [...house.pots.filter(p=>p.station===0&&p.kind==='鹿角蕨'),
    house.pots.find(p=>p.station===1&&!p.extra)] : [];
  for(const item of items){
    const sign=!!item.point;
    const hanging=sign&&stationSigns.includes(item);
    const allowed=sign?(item===returnSign?['inspect','complete'].includes(phase):item===crossSign?['inspect','complete'].includes(phase):phase==='choose'):
      item.demo?phase==='teach':overview?overviewPlants.includes(item):station===item.station&&['inspect','complete'].includes(phase);
    if(!allowed){item.tag.hidden=true;continue;}
    const caption=sign?item.name:specimenTag(item);
    if(item.tag.textContent!==caption)item.tag.textContent=caption;
    if(!sign){
      const state=item===scanning?'检测中':item.marked?'◆ 异常已记录':!item.scanned?'待检测':item.extra?'发现异常':'✓ 已检测 · 正常';
      if(item.tag.dataset.status!==state){
        item.tag.dataset.status=state;
        item.tag.classList.toggle('checkedNormal',item.scanned&&!item.extra&&item!==scanning);
        item.tag.classList.toggle('unchecked',!item.scanned&&item!==scanning);
        item.tag.classList.toggle('recorded',item.marked);
        item.tag.setAttribute('aria-label',caption+' · '+state);
      }
    }
    const name=sign?item.name:item.demo?item.kind:stationNames[item.station]+' · '+specimenLabel(item);
    if(item.tag.title!==name)item.tag.title=name;
    const pt=projectTarget(sign?item.point:plantPoint(item));
    const visible=hanging||item===returnSign||pt.inside;
    item.tag.hidden=!visible;
    if(!visible)continue;
    item.tag.classList.toggle('returnControl',item===returnSign);
    item.tag.classList.toggle('specimenTag',!sign);
    item.tag.classList.toggle('stationTag',sign&&item!==returnSign);
    item.tag.classList.toggle('hangingSign',hanging);
    item.tag.classList.toggle('crossSign',item===crossSign);
    item.tag.classList.toggle('tagLeft',!sign&&pt.x>.55);
    item.tag.style.left=hanging?(item.station===0?'27.5%':'72.5%'):item===returnSign?'68%':pt.x*100+'%';
    item.tag.style.top=hanging?'29%':
      item===returnSign?'8%':pt.y*100+'%';
    item.tag.classList.toggle('discovery',!!(item.scanned&&item.extra&&!item.marked));
    item.tag.disabled=!!scanning||reviewing||house.changingView()||(overview&&!sign);
  }
  // Position every label first, then read hit boxes in one layout pass.
  if(scanning)candidate=scanning;
  else if(old && pinch.target===old)candidate=handSpecimen=old;
  else{
    if(palm){
      const reach=clamp(innerHeight*.042,24,42);
      const px=palm.x*innerWidth,py=palm.y*innerHeight;
      for(const item of items){
        if(item.tag.hidden||item.tag.disabled)continue;
        const bounds=item.tag.getBoundingClientRect();
        const gap=Math.hypot(Math.max(bounds.left-px,0,px-bounds.right),Math.max(bounds.top-py,0,py-bounds.bottom));
        const center=Math.hypot(px-(bounds.left+bounds.right)/2,py-(bounds.top+bounds.bottom)/2);
        const score=gap+center*.22;
        if(gap<reach && score<best){candidate=item;best=score;}
      }
      handSpecimen=candidate;
    }
    if(candidate!==nextHouseFocus){
      nextHouseFocus=candidate;
      nextHouseFocusAge=0;
    }
    nextHouseFocusAge+=dt;
    if(candidate!==old && old && !old.tag.hidden && nextHouseFocusAge<(candidate?.point ? .16 : candidate ? .18 : .28)){
      candidate=old;
    }else if(!old && nextHouseFocusAge<.16)candidate=null;
  }
  // Hold an unresolved finding while the visitor looks from the plant to its controls.
  if(!scanning&&!candidate&&viewed?.extra&&(reviewing||!viewed.marked))candidate=viewed;
  focusAge=old===candidate?focusAge+dt:0;
  focusPlant=candidate?.group?candidate:null;
  chosenSign=candidate?.point?candidate:null;
  house.setFocus(focusPlant);
  for(const item of [...house.pots,...stationSigns,crossSign,returnSign]){
    item.tag.classList.toggle('selected',item===candidate);
  }
  showAnomalyHint();
  for(let i=0;i<house.bedLights.length;i++)house.bedLights[i].material.opacity=chosenSign?.station===i ? .95 : .26;
}


function showAnomalyHint(){
  const plant=viewed;
  if(scanning||!plant?.scanned||!plant.extra||(plant.marked&&revealedFinding!==plant)||plant.station!==station||chosenSign||
      !surveyList.hidden||!projectTarget(plant.group.localToWorld(plant.target.clone())).inside){
    anomalyArrow.hidden=findingOutline.hidden=true;
    return;
  }
  const {left,right,top,bottom,rows}=findingBounds(plant);
  findingOutline.style.left=left+'px';
  findingOutline.style.top=top+'px';
  findingOutline.style.width=(right-left)+'px';
  findingOutline.style.height=(bottom-top)+'px';
  findingEdge.setAttribute('d',leafOutline(rows,left,top));
  findingOutline.hidden=false;

  const markerLeft=right+114>innerWidth;
  const anchor=rows[Math.floor(rows.length*.40)];
  anomalyArrow.style.left=(markerLeft?anchor.left-4:anchor.right+4)+'px';
  anomalyArrow.style.top=anchor.y+'px';
  anomalyArrow.classList.toggle('markerLeft',markerLeft);
  anomalyArrow.disabled=house.changingView();
  anomalyArrow.hidden=false;
  anomalyArrow.classList.toggle('hot',!!hitControl('anomalyMarker',palm));
  if(announcedFinding!==plant){
    announcedFinding=plant;
    if(!reducedMotion)anomalyArrow.querySelector('.anomalyIcon').animate(
      [{transform:'translateY(0)'},{transform:'translateY(-5px)'},{transform:'translateY(0)'}],
      {duration:420,easing:'ease-out'}
    );
  }
  const opened=revealedFinding===plant;
  anomalyArrow.setAttribute('aria-expanded',String(opened));
  const label=opened?'收起异常对照':'点击查看异常';
  if(anomalyArrow.getAttribute('aria-label')!==label)anomalyArrow.setAttribute('aria-label',label);
  writeLabel(findingCue,opened?'收起对照':'发现异常');
}
const findingSummaries={
  '鹿角蕨':'原来的两叉叶尖展开成了扇形。',
  '羽叶蕨':'原本向上的叶轴反卷，小叶也翻了面。',
  '铃兰':'原先长钟形花的位置，展开了叶片。',
  '披针叶草':'高叶底部多出了一簇短芽。'
};
const findingPoint=new THREE.Vector3();
const findingProjection=new THREE.Matrix4();
const findingSamples=new Float32Array(1200);
function findingBounds(plant){
  const positions=plant.warningCloud.geometry.attributes.position;
  findingProjection.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
  let left=Infinity,right=-Infinity,top=Infinity,bottom=-Infinity,length=0;
  const stride=Math.max(1,Math.ceil(positions.count/(findingSamples.length/2)));
  for(let i=0;i<positions.count;i+=stride){
    findingPoint.fromBufferAttribute(positions,i).applyMatrix4(findingProjection);
    const x=(.5+findingPoint.x*.5)*innerWidth,y=(.5-findingPoint.y*.5)*viewHeight;
    findingSamples[length++]=x;
    findingSamples[length++]=y;
    left=Math.min(left,x);right=Math.max(right,x);
    top=Math.min(top,y);bottom=Math.max(bottom,y);
  }
  const rowHeight=Math.max(2,(bottom-top)/30);
  const rows=Array.from({length:Math.floor((bottom-top)/rowHeight)+1},(_,i)=>({
    left:Infinity,right:-Infinity,y:Math.min(bottom,top+(i+.5)*rowHeight)
  }));
  for(let i=0;i<length;i+=2){
    const x=findingSamples[i],y=findingSamples[i+1];
    const row=rows[clamp(Math.floor((y-top)/rowHeight),0,rows.length-1)];
    row.left=Math.min(row.left,x);
    row.right=Math.max(row.right,x);
  }
  return {left:left-6,right:right+6,top:top-6,bottom:bottom+6,rows:rows.filter(row=>Number.isFinite(row.left))};
}
function leafOutline(rows,left,top){
  const first=rows[0],last=rows.at(-1);
  const right=rows.map(row=>({x:row.right+4,y:row.y}));
  const outline=[{x:(first.left+first.right)/2,y:first.y-4},...right,
    {x:(last.left+last.right)/2,y:last.y+4},...rows.slice().reverse().map(row=>({x:row.left-4,y:row.y}))];
  const point=(x,y)=>((x-left).toFixed(1)+' '+(y-top).toFixed(1));
  const midpoint=(a,b)=>point((a.x+b.x)/2,(a.y+b.y)/2);
  let path='M '+midpoint(outline.at(-1),outline[0]);
  for(let i=0;i<outline.length;i++){
    const current=outline[i],next=outline[(i+1)%outline.length];
    path+=' Q '+point(current.x,current.y)+' '+midpoint(current,next);
  }
  return path+' Z';
}
const comparisonCamera=new THREE.PerspectiveCamera(42,160/104,.05,8);
const comparisonOffset=new THREE.Vector3(1.55,.73,2.95);
function drawFindingComparison(plant){
  if(illustratedFinding===plant)return;
  illustratedFinding=plant;
  const images=[$('findingPast'),$('findingCurrent')];
  comparisonCamera.position.copy(plant.group.position).add(comparisonOffset);
  comparisonCamera.lookAt(plantPoint(plant));
  comparisonCamera.updateMatrixWorld();
  const pointSets=[plant.archiveCloud,plant.warningCloud].map(cloud=>{
    const source=cloud.geometry.attributes.position;
    const points=[];
    const stride=Math.max(1,Math.floor(source.count/480));
    for(let i=0;i<source.count;i+=stride){
      findingPoint.fromBufferAttribute(source,i).project(comparisonCamera);
      points.push({x:findingPoint.x*images[0].width,y:-findingPoint.y*images[0].height});
    }
    return points;
  });
  let left=Infinity,right=-Infinity,top=Infinity,bottom=-Infinity;
  for(const points of pointSets)for(const {x,y} of points){
    left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y);
  }
  const {width,height}=images[0];
  const scale=Math.min((width-24)/Math.max(1,right-left),(height-18)/Math.max(1,bottom-top));
  pointSets.forEach((points,index)=>{
    const pen=images[index].getContext('2d');
    pen.clearRect(0,0,width,height);
    pen.fillStyle=index?'#ffd196b0':'#9ed8e9a0';
    for(const {x,y} of points)pen.fillRect(width/2+(x-(left+right)/2)*scale,
      height/2+(y-(top+bottom)/2)*scale,1.5,1.5);
  });
}
function placeFindingBubble(){
  const plant=viewed;
  if(anomalyArrow.hidden||revealedFinding!==plant){findingBubble.hidden=true;return;}
  writeLabel($('findingTitle'),specimenLabel(plant)+' · '+plant.finding[0]);
  writeLabel($('findingText'),findingSummaries[plant.kind]);
  writeLabel($('findingStatus'),plant.marked?'异常已记录':'发现异常');
  findingRecord.hidden=plant.marked;
  findingRecord.disabled=house.changingView();
  drawFindingComparison(plant);
  findingBubble.hidden=false;
  const bounds=findingOutline.getBoundingClientRect();
  const {offsetWidth:width,offsetHeight:height}=findingBubble;
  const [route,preview,status]=[document.querySelector('.route'),$('cameraPreview'),surveyDock];
  const obstacles=[bounds,anomalyArrow.getBoundingClientRect(),route.getBoundingClientRect(),
    preview.getBoundingClientRect(),status.getBoundingClientRect()];
  for(const tag of $('plantLabels').children)if(!tag.hidden)obstacles.push(tag.getBoundingClientRect());
  const top=clamp(bounds.top,42,Math.max(42,viewHeight-height-12));
  const left=clamp((bounds.left+bounds.right-width)*.5,12,innerWidth-width-12);
  const right=innerWidth-width-24;
  const lower=clamp(bounds.top+52,42,Math.max(42,viewHeight-height-12));
  const higher=clamp(bounds.top-70,42,Math.max(42,viewHeight-height-12));
  const spots=[[right,top],[right,lower],[right,higher],[bounds.right+24,top],[bounds.left-width-24,top],
    [left,bounds.top-height-16],[left,bounds.bottom+16]];
  const fits=([x,y])=>x>=12&&x+width<=innerWidth-12&&y>=42&&y+height<=viewHeight-10;
  const position=spots.filter(fits).find(([x,y])=>
    obstacles.every(r=>r.right<=r.left||x+width+6<=r.left||x-6>=r.right||y+height+6<=r.top||y-6>=r.bottom))
    || spots.filter(fits).find(([x,y])=>x+width<=bounds.left||x>=bounds.right||y+height<=bounds.top||y>=bounds.bottom)
    || [left,42];
  findingBubble.style.left=position[0]+'px';findingBubble.style.top=position[1]+'px';
}
function houseTarget(){
  if(scanning||reviewing||house.changingView())return null;
  if(!palm||handSpecimen!==(chosenSign||focusPlant))return null;
  if(focusPlant?.demo && focusPlant.scanned)return null;
  return handSpecimen;
}
function drawPinchRing(now,target){
  const cursor=$('palm'),done=now<ringFlashUntil;
  cursor.classList.toggle('onTarget',!!target && !done);
  cursor.classList.toggle('ringDone',done);
  cursor.style.setProperty('--sweep',(done?360:360*pinch.progress(now))+'deg');
}

function scanSound(){
  note(0,208,.18,.15,0,1.16);
  note(.15,520,.10,.09,0,1.14);
}
function playScanCue({pitch,duration,bend,position,warning}){
  let pan=0;
  if(position){
    const dx=position.x-camera.position.x,dz=position.z-camera.position.z;
    pan=clamp((dx*Math.cos(yaw)-dz*Math.sin(yaw))/Math.max(.4,Math.hypot(dx,dz)),-.70,.70);
  }
  note(0,pitch,duration,warning?.20:.10,pan,bend);
}
function fitPreview() {
  if (!video.videoWidth || !video.videoHeight) return;
  overlay.width = 320;
  overlay.height = Math.round(320 * video.videoHeight / video.videoWidth);
  $('cameraPicture').style.setProperty('--camera-ratio', video.videoWidth + ' / ' + video.videoHeight);
}
video.addEventListener('loadedmetadata', fitPreview);
video.addEventListener('resize', fitPreview);

function drawPreview() {
  pen.clearRect(0, 0, overlay.width, overlay.height);
  if (!stream || $('previewDetails').hidden) return;
  const pointX = point => point.x * overlay.width;
  const pointY = point => point.y * overlay.height;
  function path(points, color, width) {
    pen.beginPath();
    points.forEach((p, i) => i === 0 ? pen.moveTo(pointX(p), pointY(p)) : pen.lineTo(pointX(p), pointY(p)));
    pen.strokeStyle = color;
    pen.lineWidth = width;
    pen.lineCap = 'round';
    pen.lineJoin = 'round';
    pen.stroke();
  }
  function mark(point, radius, color, fill = true) {
    pen.beginPath();
    pen.arc(pointX(point), pointY(point), radius, 0, Math.PI * 2);
    if (fill) {
      pen.fillStyle = color;
      pen.fill();
    } else {
      pen.lineWidth = 1.4;
      pen.strokeStyle = color;
      pen.stroke();
    }
  }
  for (const i of [468,473]) if (facePoints?.[i]) mark(facePoints[i],3,'#a2f9f0');
  if (handPoints) {
    for (const chain of handPaths) path(chain.map(i => handPoints[i]), '#ffd88a', 1.8);
    handPoints.forEach((joint, i) => mark(joint, i % 4 === 0 ? 2.4 : 1.65, '#fff1cf'));
  }
}

function ensureAudio() {
  if (!soundOn) return;
  try {
    if (!audio) {
      audio = new AudioContext();
      gain = audio.createGain();
      gain.gain.value = 0.17;
      gain.connect(audio.destination);
      habitat = makeHabitat();
    }
    audio.resume().catch(() => {});
  } catch {}
}
enableSound?.addEventListener('click',ensureAudio);

function makeHabitat() {
  const mix = audio.createGain();
  mix.gain.value = 0;
  const waterFilter=audio.createBiquadFilter();
  waterFilter.type='lowpass';
  waterFilter.frequency.value=5800;
  mix.connect(waterFilter);
  waterFilter.connect(gain);
  const bed = audio.createBuffer(2, Math.floor(audio.sampleRate * 5.4), audio.sampleRate);
  for (let c = 0; c < 2; c++) {
    const samples = bed.getChannelData(c);
    let low = 0;
    for (let i = 0; i < samples.length; i++) {
      low = low * 0.77 + (Math.random() * 2 - 1) * 0.23;
      const fade = Math.min(i / 1700, (samples.length - 1 - i) / 1700, 1);
      samples[i] = low * fade;
    }
  }
  function bedLayer(type, frequency, level, pace, depth, offset, pan) {
    const source = audio.createBufferSource();
    source.buffer = bed;
    source.loop = true;
    const filter = audio.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = frequency;
    filter.Q.value = 0.56;
    const air = audio.createGain(), sway = audio.createOscillator(), amount = audio.createGain();
    air.gain.value = level;
    sway.frequency.value = pace;
    amount.gain.value = depth;
    const stereo = audio.createStereoPanner();
    stereo.pan.value = pan;
    source.connect(filter).connect(air).connect(stereo).connect(mix);
    sway.connect(amount).connect(air.gain);
    source.start(0, offset);
    sway.start();
    return stereo;
  }
  const water = bedLayer('lowpass', 550, 0.30, 0.29, 0.17, 0, -0.24);
  bedLayer('bandpass', 1580, 0.22, 0.71, 0.102, 1.31, 0.19);
  bedLayer('bandpass', 810, 0.18, 0.14, 0.108, 2.03, -0.52);
  bedLayer('bandpass', 2980, 0.097, 0.41, 0.059, 3.20, 0.47);
  return { mix, water, waterFilter, mode: '', lastPan: -Infinity };
}

function soundscape(now, listening) {
  if (!habitat || !audio || audio.state !== 'running') return;
  const mode = !started?'quiet':house?.radar.visible&&greenhousePhase()?'scanning':greenhousePhase()&&explorer.y<-1.42?'submerged':listening?'dark':'day';
  if (mode === 'day' && now - habitat.lastPan > 160) {
    const dockX = -1.6 - explorer.x, dockZ = -5.7 - explorer.z;
    const side = (dockX * Math.cos(yaw) - dockZ * Math.sin(yaw)) / Math.max(1, Math.hypot(dockX, dockZ));
    habitat.water.pan.setTargetAtTime(side * 0.78, audio.currentTime, 0.13);
    habitat.lastPan = now;
  }
  if (mode !== habitat.mode) {
    habitat.mode = mode;
    habitat.waterFilter.frequency.setTargetAtTime(mode==='submerged'?960:mode==='scanning'?650:5800,
      audio.currentTime,.30);
    habitat.mix.gain.setTargetAtTime(mode==='day'?.79:mode==='dark'?.085:mode==='submerged'?.20:mode==='scanning'?.072:0,
      audio.currentTime, mode==='dark'||mode==='scanning'?.13:.42);
    if (mode === 'day') nextBird = now + 1800 + Math.random() * 3200;
  }
  if (mode === 'day' && now > nextBird && soundOn) {
    const side = (Math.random() - 0.5) * 1.35;
    const pitch = 2120 + Math.random() * 830;
    note(0, pitch, 0.14, 0.061, side, 1.28);
    note(0.17, pitch * 1.11, 0.12, 0.049, side, 0.86);
    if (Math.random() > 0.55) note(0.34, pitch * 0.91, 0.18, 0.044, side, 0.73);
    nextBird = now + 4600 + Math.random() * 4900;
  }
}

function note(offset, pitch, duration, amount, pan = 0, drop = 0.71) {
  if (audio?.state !== 'running' || !soundOn) return;
  const at = audio.currentTime + offset;
  const tone = audio.createOscillator(), level = audio.createGain(), stereo = audio.createStereoPanner();
  tone.type = 'sine';
  tone.frequency.setValueAtTime(pitch, at);
  tone.frequency.exponentialRampToValueAtTime(pitch * drop, at + duration);
  stereo.pan.value = pan;
  level.gain.setValueAtTime(0.0001, at);
  level.gain.exponentialRampToValueAtTime(amount, at + 0.009);
  level.gain.exponentialRampToValueAtTime(0.0001, at + duration);
  tone.connect(level);
  level.connect(stereo);
  stereo.connect(gain);
  currentNotes.add(tone);
  tone.start(at);
  tone.stop(at + duration + 0.012);
  tone.onended = () => { currentNotes.delete(tone); tone.disconnect(); level.disconnect(); stereo.disconnect(); };
}

function silence() {
  for (const tone of currentNotes) {
    try { tone.stop(); } catch {}
  }
  currentNotes.clear();
}

let trackingWorker, pendingFrame=false, lastSample=-Infinity;
let fallbackTracking=false;
let trackingAttempts=0;
let modelDownload;
function getModelFiles(){
  if(!modelDownload){
    const attempt=trackingAttempts++;
    modelDownload=import('./assets/tracking-model.mjs?models=parallel&attempt='+attempt)
      .then(async module=>{
        const controller=new AbortController();
        const timeout=setTimeout(()=>controller.abort(),35000);
        try{return {module,models:await module.downloadModels(controller.signal)};}
        finally{clearTimeout(timeout);controller.abort();}
      }).catch(error=>{modelDownload=null;throw error;});
  }
  return modelDownload;
}
function withTimeout(promise,ms){
  let timeout;
  return Promise.race([promise,new Promise((_,reject)=>{
    timeout=setTimeout(()=>reject(Error('Timed out')),ms);
  })]).finally(()=>clearTimeout(timeout));
}

async function prepareTracking(){
  if(trackingWorker || (face && hand))return;
  const {module,models}=await getModelFiles();
  startup.stage('正在启动眼动与手势识别…','设备正在初始化识别，请稍候。');
  if(!fallbackTracking && typeof Worker==='function' && typeof createImageBitmap==='function'){
    let worker;
    try{
      worker=new Worker('./assets/tracking-worker.js?models=parallel');
      await new Promise((resolve,reject)=>{
        const timeout=setTimeout(()=>reject(Error('Tracker startup timed out')),12000);
        worker.onmessage=({data})=>{clearTimeout(timeout);data.ready?resolve():reject(Error(data.error));};
        worker.onerror=e=>{clearTimeout(timeout);reject(Error(e.message));};
        worker.postMessage({init:true,models,preferCPU:compact});
      });
      trackingWorker=worker;
      worker.onerror=useFallback;
      worker.onmessage=({data})=>{
        pendingFrame=false;
        if(data.error){useFallback();return;}
        if(data.generation===generation && data.epoch===visibilityEpoch && stream && !document.hidden)
          receiveTracking(data.kind,data.points,data.now);
      };
      return;
    }catch(error){worker?.terminate();console.warn('Background tracking unavailable',error);}
  }
  fallbackTracking=true;
  startup.stage('正在兼容模式中启动识别…','兼容模式仍在初始化，请稍候。');
  const {makeTracker}=module;
  let expired=false;
  const create=kind=>makeTracker(kind,models[kind],{preferCPU:compact}).then(model=>{
    if(expired){model.close();throw Error('Tracker initialization expired');}
    return model;
  });
  const pending=(async()=>{
    const results=[];
    for(const kind of ['face','hand']){
      if(expired)break;
      try{results.push({status:'fulfilled',value:await create(kind)});}
      catch(error){results.push({status:'rejected',reason:error});break;}
    }
    return results;
  })();
  let results;
  try{results=await withTimeout(pending,18000);}
  catch(error){
    expired=true;
    pending.then(items=>{for(const item of items)item.value?.close();});
    throw error;
  }
  if(results.some(result=>result.status==='rejected')){
    for(const result of results)result.value?.close();
    throw Error('Tracker initialization failed');
  }
  [face,hand]=results.map(result=>result.value);
}
function useFallback(){
  trackingWorker?.terminate();trackingWorker=null;pendingFrame=false;fallbackTracking=true;
  cameraProblem('正在切换摄像头识别模式…');
}

function surveyViewHeight(){
  return surveyDock.hidden||surveyList.hidden?innerHeight:Math.max(1,Math.floor(surveyDock.getBoundingClientRect().top-8));
}
function resize() {
  introDrawn=false;
  viewHeight=surveyViewHeight();
  document.body.style.setProperty('--survey-space',innerHeight-viewHeight+'px');
  renderer.setPixelRatio(Math.min(devicePixelRatio,compact?.8:1,Math.sqrt(1500000/(innerWidth*viewHeight))));
  renderer.setSize(innerWidth,viewHeight,false);
  windowView.setViewport(innerWidth,viewHeight);
}
window.addEventListener('resize',resize);
new ResizeObserver(()=>{if(viewHeight!==surveyViewHeight())resize();}).observe(surveyDock);
function changePhase(next,now=gameTime) {
  phase=next; phaseTime=0; phaseAt=now;
  const indoors=greenhousePhase();
  if(surveyDock.hidden===indoors){
    surveyDock.hidden=!indoors;
    document.body.classList.toggle('survey-mode',indoors);
    resize();
  }
  nextHouseFocus=null;nextHouseFocusAge=0;
  lockUntil=missUntil=0; ready=false;
  if(next!=='found')detector.reset();
  $('mode').textContent=greenhousePhase()?'水下观测舱':
    phase==='daylight'?'日常视角 · 睡莲湾':'蝙蝠 · 自动回声';
  $('task').textContent=phase==='hunt'&&routeStop>0?'可再捕捉，也可跟随':tasks[phase]||'';
  $('mode').textContent=greenhousePhase()?'温室 · 激光巡检':$('mode').textContent;
  $('count').textContent=greenhousePhase()?recordCount():'已捧起 '+foundCount+' 次';

}
function begin() {
  reviewing=false;anomalyArrow.hidden=findingOutline.hidden=true;findingBubble.hidden=true;
  cursorPosition={x:.5,y:.5};palm=null;
  resetFocus();$('plantLabels').replaceChildren();foundCount=routeStop=optionalWait=0;station=-1;scanning=chosenSign=null;pinch.reset(); explorer.set(0,0,0); house?.reset();
  insect.copy(locate(0).point);
  turnTo=yaw=0;tiltTo=pitch=0;
  started=true; nextEcho=0; pulse=null; echo=0;

  $('intro').hidden=true; $('experience').hidden=false; changePhase('daylight');
  ensureAudio();
}
function resetTracking(){
  briefOcclusionUntil=-Infinity;missingFace=false;
  previousFace=previousHand=lastFaceAt=lastHandAt=-Infinity;
  faceHold=420;handHold=400;
  tracker.reset();eyes.reset();pinch.reset();detector.reset();
  facePoints=handPoints=palm=null;ready=anchored=false;
  releaseSince=heldOpen=handGone=0;
}
function releaseCamera(){
  generation++;resetTracking();
  stream?.getTracks().forEach(t=>t.stop()); stream=null;video.srcObject=null;
  headYaw=headTilt=0;anchored=false;lastVideo=-1; $('cameraPreview').hidden=true;
}
async function startCamera(){
  if(cameraBusy||document.hidden)return;
  cameraBusy=true; const request=++generation;
  let step='camera';
  try{
    if(!stream){
      getModelFiles().catch(()=>{});
      startup.stage('湖面已就绪，请允许摄像头访问。','请在浏览器的摄像头提示中选择允许。');
      let expired=false;
      const permission=navigator.mediaDevices.getUserMedia({video:{width:{ideal:compact?480:640},height:{ideal:compact?360:480},facingMode:'user'},audio:false}).then(acquired=>{
        if(expired || request!==generation){acquired.getTracks().forEach(t=>t.stop());throw Error('Camera request expired');}
        return acquired;
      });
      stream=await withTimeout(permission,45000).finally(()=>{expired=true;});
      video.srcObject=stream;
      await withTimeout(video.play(),15000);
      const acquired=stream;
      acquired.getVideoTracks()[0].addEventListener('ended',()=>{if(stream===acquired)cameraProblem('摄像头已断开，请重新连接后重试。');});
    }
    step='models';
    startup.stage('正在并行下载眼动与手势模型…','识别模型仍在下载，请稍候。',12000);
    await withTimeout(prepareTrackingOnce(),69000);
    if(request!==generation)return;
    startup.done();fitPreview(); $('cameraPreview').hidden=false; startupProblem='';
    $('intro').hidden=true;$('experience').hidden=false;
    if(!started)enterExperience();
  }catch(e){
    if(request!==generation)return;
    if(step==='models'){
      console.warn(e);
      releaseCamera();
      startup.problem('眼动与手势识别未能启动，请点击重试识别。',startCamera);
      $('startupRetry').textContent='重试识别';
    }else cameraProblem(e.name==='NotAllowedError'?'请在浏览器地址栏允许摄像头访问，再点击重试。':e.name==='NotFoundError'?'请连接摄像头，再点击重试。':'摄像头连接失败或超时，请检查设备后重试。',false);
  }finally{cameraBusy=false;}
}
function enterExperience(){
  begin();
  if(new URLSearchParams(location.search).get('start')==='greenhouse')enterHouse();
  else if(saved)openMenu(true);
}
let trackingLoad;
function prepareTrackingOnce(){
  return trackingLoad??=prepareTracking().finally(()=>{trackingLoad=null;});
}
function cameraProblem(text,auto=true){
  releaseCamera();startupProblem=text;retryAt=auto?performance.now()+6000:Infinity;
  startup.problem(text,startCamera);$('intro').hidden=false;$('experience').hidden=true;
}
document.addEventListener('visibilitychange',()=>{
  visibilityEpoch++;lastFrame=performance.now();resetTracking();
  if(document.hidden){silence();audio?.suspend();}
  else{if(started)ensureAudio();if(!stream)startCamera();}
});
window.addEventListener('pagehide',()=>{releaseCamera();trackingWorker?.terminate();face?.close();hand?.close();audio?.close();});
function distanceTo(point){return screen&&point?Math.hypot((point.x-screen.x)*innerWidth,(point.y-screen.y)*innerHeight):Infinity;}
function track(now){
  if(trackingWorker && pendingFrame && now-lastSample>6000){
    useFallback();
    return;
  }
  if(!stream||cameraBusy||(!trackingWorker&&!(face&&hand))||pendingFrame||video.readyState<2||video.currentTime===lastVideo)return;
  if(now-lastSample<(trackingWorker?(compact?55:32):85))return;
  lastSample=now;lastVideo=video.currentTime;faceNext=!faceNext;
  const kind=faceNext?'face':'hand';
  if(trackingWorker){
    const request=generation, epoch=visibilityEpoch, worker=trackingWorker;
    pendingFrame=true;
    createImageBitmap(video).then(bitmap=>{
      if(request!==generation || epoch!==visibilityEpoch || document.hidden){bitmap.close();pendingFrame=false;return;}
      worker.postMessage({kind,bitmap,now,generation:request,epoch},[bitmap]);
    }).catch(()=>{if(worker===trackingWorker)useFallback();});
    return;
  }
  const result=(faceNext?face:hand).detectForVideo(video,now);
  receiveTracking(kind,(faceNext?result.faceLandmarks:result.landmarks)[0],now);
}
function receiveTracking(kind,points,sampledAt){
  const now=performance.now(), latency=now-sampledAt;
  // Face and hand share one inference slot. Allow a full round trip to each.
  const previous=kind==='face'?previousFace:previousHand;
  const interval=Number.isFinite(previous)?now-previous:0;
  const hold=clamp(Math.max(latency*2,interval)*1.4+100,kind==='face'?420:400,4000);
  if(kind==='face'){previousFace=now;faceHold=hold;}
  else{previousHand=now;handHold=hold;}
  applyTracking(kind,latency<=4000?points:null,now);
}
function applyTracking(kind,points,now){
  if(kind==='face'){
    facePoints=points;
    const seen=tracker.update(facePoints,video.videoWidth/video.videoHeight,now);
    eyes.update(facePoints);
    if(seen && tracker.neutral){
      const c=eyeCenter(facePoints),w=Math.hypot(c.eyes[3].x-c.eyes[0].x,(c.eyes[3].y-c.eyes[0].y)*video.videoHeight/video.videoWidth);
      headYaw=clamp(((facePoints[1].x-c.x)/w-tracker.neutral.yaw)*2.2,-1.45,1.45);
      const relativeY=(facePoints[1].y-c.y)/w;
      if(!anchored){tracker.noseY=relativeY;anchored=true;}
      headTilt=clamp((tracker.noseY-relativeY)*1.65,-.48,.48);
      lastFaceAt=now;
      missingFace=false;briefOcclusionUntil=-Infinity;
    }else{
      if(!missingFace && now-lastFaceAt<faceHold && (pinch.target||phase==='found')){
        briefOcclusionUntil=now+260;
      }
      missingFace=true;
      if(now<briefOcclusionUntil)return;
      lastFaceAt=-Infinity;
      ready=false;palm=null;pinch.reset();detector.reset();releaseSince=heldOpen=handGone=0;
    }
  }else{
    handPoints=points;
    const aspect=video.videoWidth/video.videoHeight;
    const nextPalm=handPoints?handCursor(handPoints,tracker.neutral,aspect):null;
    if(palm && nextPalm && now-lastHandAt<250){
      const weight=1-Math.exp(-(now-lastHandAt)/55);
      palm.x+=(nextPalm.x-palm.x)*weight;
      palm.y+=(nextPalm.y-palm.y)*weight;
    }else palm=nextPalm;
    if(palm)cursorPosition=palm;
    lastHandAt=now;
    const indoors=greenhousePhase();
    const heldTarget=!menu && indoors && pinch.target===houseTarget() ? pinch.target : null;
    const control=heldTarget?'':controlAt(palm);
    if(indoors && !menu && !control && facePresent(now))observeBeds(0);
    const target=heldTarget || control || (!menu && indoors?houseTarget():null);
    const pressed=pinch.update(handPoints,aspect,now,facePresent(now)?target:null,indoors?320:55,handHold);
    if(pressed && indoors)ringFlashUntil=performance.now()+240;
    if(!heldTarget&&menuHand(now,pressed,control)){drawPreview();return;}
    if(!facePresent(now)){ready=false;return;}
    if(greenhousePhase()){if(pressed)confirmHouse();drawPreview();return;}
    const radius=clamp(innerHeight*(ready?.21:.17),60,185);
    const near=catchAvailable()&&screen?.inside&&distanceTo(palm)<radius;
    const gesture=detector.update(handPoints,aspect,near,now,handHold);
    ready=!!gesture?.ready;
    if(phase==='found'){
      if(gesture?.open){if(!releaseSince)releaseSince=now;heldOpen=(now-releaseSince)/1000;}
      else {releaseSince=0;heldOpen=0;}
    }else if(near&&gesture?.action==='grab'){releaseSince=0;captureFirefly();}
    else if(phase==='hunt'&&gesture?.action==='miss')missUntil=gameTime+1000;

  }
  drawPreview();
}
function catchAvailable(){
  return phase==='hunt'&&phaseTime>=900&&pulse&&fireflyEchoStrength(insect,pulse,(gameTime-pulse.at)/1000)>.16;
}
const sunsetDuration=18400;
const sunsetView=new THREE.Vector3(-8.1,1.15,-36);
const duskFirefly=new THREE.Vector3(1.7,-.68,-5.4);
const lotusHeart=new THREE.Vector3(-.485,-.880,-3.955);
const lotusLook=new THREE.Vector3(-.38,-.84,-4.12);
function echoActive(){
  return ['firstEcho','discovery','hunt','found','flight'].includes(phase);
}
function startFlight(){
  flightStart.copy(insect);
  flightDirection.set(0,0,0);
  routeStop++;
  if(routeStop===targetCount)loadCabin().catch(console.warn);
  destination.copy(routeStop<targetCount?locate(routeStop).point:pilotLamp);
  changePhase('flight');
  pulse=null;
  nextEcho=gameTime+1350;
}
function captureFirefly(){
  foundCount++;heldOpen=0;handGone=0;
  changePhase('found');note(0,760,.13,.17);note(.14,1110,.22,.15);
}
const handWorld=new THREE.Vector3();
function underPalm(depth){
  const p=palm||cursorPosition;
  handWorld.set(2*p.x-1,1-2*p.y*innerHeight/viewHeight,.5).unproject(camera).sub(camera.position).normalize();
  return handWorld.multiplyScalar(depth).add(camera.position);
}
function advanceBay(dt){
  if(phase==='daylight'){
    const travel=THREE.MathUtils.smoothstep(phaseTime,0,sunsetDuration-800);
    explorer.set(1.62*travel,.13*Math.sin(Math.PI*travel),-2.72*travel);
    keepDockClear(explorer);
    headingTo(sunsetView);
    const towardLotus=THREE.MathUtils.smoothstep(phaseTime,12400,17700);
    if(towardLotus>0){
      const sunsetYaw=turnTo,sunsetPitch=tiltTo;
      headingTo(lotusLook);
      turnTo=THREE.MathUtils.lerp(sunsetYaw,turnTo,towardLotus);
      tiltTo=THREE.MathUtils.lerp(sunsetPitch,tiltTo,towardLotus);
    }
    insect.copy(duskFirefly);
    insect.x+=.68*Math.sin((phaseTime-11000)*.00085);
    insect.y+=.16*Math.sin(phaseTime*.002);
    insect.lerp(lotusHeart,THREE.MathUtils.smoothstep(phaseTime,14500,17600));
    if(phaseTime>=sunsetDuration+1000){
      changePhase('firstEcho');
      nextEcho=gameTime;
    }
  }else if(phase==='firstEcho'){
    headingTo(lotusLook);
    if(pulse && gameTime-pulse.at>=Math.max(1350,(pulse.marker.delay+.54)*1000)){
      changePhase('discovery');
    }
  }else if(phase==='discovery'){
    const t=THREE.MathUtils.smoothstep(phaseTime,0,2700);
    insect.lerpVectors(lotusHeart,locate(0).point,t);
    insect.y+=.37*Math.sin(Math.PI*t);
    headingTo(insect);
    if(phaseTime>=2700)changePhase('hunt');
  }else if(phase==='hunt'){
    waypoint.copy(locate(routeStop).point);
    const settle=1-THREE.MathUtils.smoothstep(phaseTime,0,900);
    waypoint.y+=.018*Math.sin(gameTime*.003)+.17*settle;
    waypoint.x+=.19*settle*Math.sin(phaseTime*.004);
    if(catchAvailable()&&palm&&distanceTo(palm)<innerHeight*.24){
      waypoint.lerp(underPalm(camera.position.distanceTo(waypoint)),.21);
    }
    insect.lerp(waypoint,1-Math.exp(-dt*9));headingTo(locate(routeStop).point);
    if(routeStop>0){
      const finalPerch=routeStop===targetCount-1;
      const reaching=palm&&distanceTo(palm)<innerHeight*.23;
      if(reaching)optionalWait=0;else optionalWait+=dt;
      // Later stops offer another catch. A resting hand cannot hold the route forever.
      if(optionalWait>(finalPerch?8:6.5) || phaseTime>=(finalPerch?15000:11500))startFlight();
    }
  }else if(phase==='found'){
    if(palm){
      handGone=0;insect.lerp(underPalm(1.5),1-Math.exp(-dt*12));
    }else handGone+=dt;
    if(phaseTime>=1050 && (heldOpen>=.23||handGone>1.7))startFlight();
  }else if(phase==='flight'){
    const t=clamp(phaseTime/4400,0,1);
    flightDirection.copy(insect);
    insect.lerpVectors(flightStart,destination,t*(.7+t*(1.6-1.3*t)));
    insect.y+=.44*Math.sin(Math.PI*t);
    flightDirection.subVectors(insect,flightDirection);
    waypoint.copy(insect);waypoint.z=Math.min(explorer.z,waypoint.z+3.05);waypoint.y=0;
    explorer.lerp(waypoint,1-Math.exp(-dt*2));steer(explorer);keepDockClear(explorer);headingTo(insect);
    if(t===1){
      if(routeStop===targetCount)changePhase('end');
      else {optionalWait=0;changePhase('hunt');}
    }
  }else if(phase==='end'){
    waypoint.set(pathX(-18),0,-18);explorer.lerp(waypoint,1-Math.exp(-dt*1.35));
    if(explorer.z< -17.65 && phaseTime>2200){
      if(!enteringHouse && $('intro').hidden){enterHouse();note(0,912,.18,.16);}
    }
  }
}
function advance(dt){
  if(greenhousePhase())progressHouse(dt);else advanceBay(dt);
}


function autoEcho(){
  const marker=locate(Math.min(routeStop,targetCount-1),explorer,yaw,insect);
  pulse={kind:phase==='flight'?'passage':'confirm',aim:2,marker,at:gameTime};
  nextEcho=gameTime+3000;
  note(0,1510,.085,.16);note(.22,700,.09,.055,-.3);
  note(Math.min(2.5,marker.delay),1030,.16,.17,marker.pan);
}

function projectTarget(target){
  projected.copy(target).applyMatrix4(camera.matrixWorldInverse);
  const rear=projected.z>=0;
  const lateral=projected.x,up=projected.y;
  projected.copy(target).project(camera);
  const x=.5+projected.x/2,y=.5-projected.y/2;
  const height=viewHeight/innerHeight;
  const inside=!rear && x>.065&&x<.935&&y>.1&&y<.91;
  if(inside)return {x,y:y*height,inside};
  let dx=rear?(Math.abs(lateral)<.001?1:lateral):x-.5,dy=rear?-up:y-.5;
  const scale=Math.max(Math.abs(dx)/.42,Math.abs(dy)/.36,.001);
  return {x:.5+dx/scale,y:(.5+dy/scale)*height,inside,angle:Math.atan2(dy*viewHeight,dx*innerWidth)*180/Math.PI};
}
let lastMapAt=-Infinity;
function drawMap(){
  const ctx=$('map').getContext('2d');
  const at=v=>[13+(12-v.z)*5.98,76+v.x*6.1];
  const line=(list)=>{ctx.beginPath();list.forEach((v,i)=>ctx[i?'lineTo':'moveTo'](...at(v)));};
  ctx.clearRect(0,0,352,146);
  const shorePoints=Array.from({length:100},(_,i)=>shore(i*2*Math.PI/100));
  line(shorePoints);ctx.closePath();ctx.fillStyle='#28515a';ctx.fill();ctx.strokeStyle='#688a86';ctx.lineWidth=1.5;ctx.stroke();
  const stops=Array.from({length:targetCount},(_,i)=>locate(i).point);
  const corridor=[{x:-1,z:-18},{x:2.6,z:-18},{x:2.6,z:-41.3},{x:-1,z:-41.3}];
  line(corridor);ctx.closePath();ctx.fillStyle='#45535b';ctx.fill();ctx.stroke();
  const route=[{x:0,z:0},...stops.map(v=>({x:v.x,z:v.z+3.05})),pilotLamp,{x:.78,z:-27.05},{x:.78,z:-33.85}];
  line(route);ctx.lineWidth=4;ctx.strokeStyle='#97c7b9';ctx.stroke();
  const places=[...stops,pilotLamp,{x:.72,z:-29.1},{x:.72,z:-38}];
  const index=greenhousePhase()?targetCount+(['descent','observe','teach'].includes(phase)?1:2):Math.min(routeStop,targetCount);
  places.forEach((v,i)=>{ctx.beginPath();ctx.arc(...at(v),i===index?5:3,0,Math.PI*2);ctx.fillStyle=i===index?'#ffc76f':'#9db4ae';ctx.fill();});
  ctx.font='16px "Microsoft YaHei", sans-serif';ctx.fillStyle='#dcece6';
  ctx.fillText('睡莲湾',55,28);ctx.fillText('坡道',181,126);ctx.fillText('温室',267,52);
  const [x,y]=at(camera.position);
  const dir=camera.getWorldDirection(projected);const facing=Math.atan2(dir.x,-dir.z);
  ctx.beginPath();ctx.moveTo(x,y);ctx.arc(x,y,23,facing-.52,facing+.52);ctx.closePath();ctx.fillStyle='#e4fff494';ctx.fill();
  ctx.beginPath();ctx.arc(x,y,4,0,Math.PI*2);ctx.fillStyle='#fff';ctx.fill();
}

function setSurveyList(open){
  surveyList.hidden=!open;
  surveyToggle.setAttribute('aria-expanded',String(open));
  surveyToggle.textContent=open?'收起巡检单':'巡检单';
  surveyDock.classList.toggle('listOpen',open);
  resize();
}
function writeLabel(node,text){
  if(node.textContent!==text)node.textContent=text;
}
let surveyListKey='';
function renderSurveyList(){
  if(surveyList.hidden)return;
  const specimens=house.pots.filter(p=>!p.demo);
  const key=specimens.map(p=>p.marked?'3':p.scanned?(p.extra?'2':'1'):'0').join('');
  if(key===surveyListKey&&surveyList.hasChildNodes())return;
  surveyListKey=key;
  const sections=stationNames.map((name,station)=>{
    const section=document.createElement('section');
    const heading=document.createElement('h3'), list=document.createElement('ul');
    const plants=specimens.filter(p=>p.station===station);
    const complete=plants.every(p=>!p.extra||p.marked);
    heading.textContent=name+(complete?' · 已巡检':'');
    for(const plant of plants){
      const item=document.createElement('li');
      const status=plant.marked?'已归档 · '+plant.finding[0]:!plant.scanned?'待扫描':
        plant.extra?'发现异常':'与旧记录相符';
      item.textContent=specimenSymbol(plant)+' '+specimenLabel(plant)+' · '+status;
      if(plant.scanned&&plant.extra){
        const detail=document.createElement('small');
        detail.textContent=plant.finding[1];item.append(detail);
      }
      list.append(item);
    }
    section.append(heading,list);return section;
  });
  surveyList.replaceChildren(...sections);
}
function drawSurvey(){
  const done=surveyComplete();
  const pending=viewed?.extra&&!viewed.marked;
  const p=scanning||(reviewing||pending?viewed:focusPlant||viewed);
  const finding=viewed?.extra&&viewed.scanned;
  const changing=house.changingView();
  let hint='',action='';
  if(phase==='exitWalk')hint='沿步道前往上行门';
  else if(phase==='exitReady'){hint='已抵达温室尽头的上行门';action='返回花台';}
  else if(reviewing)hint=viewed.finding[0]+' · 看看这处形态在自然光下如何融入周围';
  else if(scanning||changing)hint=house.scanStage();
  else if(phase==='walk')hint=station<0?'正在返回过道':'正在前往'+stationNames[station];
  else if(done){
    hint='巡检完成 · 前往温室尽头的上行门';
    action='前往上行门';
  }else if(phase==='descent')hint='跟着巡检灯，沿玻璃步道下潜';
  else if(phase==='observe')hint='先看看花台边的铃兰';
  else if(chosenSign){hint='把手势光标移到标记上，轻捏确认';action=chosenSign.name;}
  else if(phase==='choose')hint='选择花台，开始巡检';
  else if(p){
    const label=p.demo?p.kind:specimenLabel(p);
    if(p===viewed&&p.extra){
      hint=p.marked?'异常已记录 · 可以继续检查下一株':p===revealedFinding?'发现异常 · '+label+' · '+p.finding[0]:'发现异常 · 点击感叹号查看';
      if(!p.marked&&revealedFinding!==p)action='记录异常';
    }else if(p.scanned&&!p.extra){
      hint='✓ '+label+' · 已检测，正常。可以选择下一株。';
    }else{
      hint=label+(p.demo?' · 轻捏开启巡检':' · 轻捏扫描，与旧记录比对');
      action=p.demo?'开启铃兰巡检':'扫描这株植物';
    }
  }else hint=phase==='teach'?'把手势光标移到铃兰名称上，轻捏开启巡检':'把手势光标移到植物名称上，轻捏扫描';
  writeLabel($('surveyGoal'),done?'巡检完成':'温室巡检');
  writeLabel($('surveyHint'),hint);
  surveyPrimary.hidden=!action;
  writeLabel(surveyPrimary,action);
  surveyCompare.hidden=!!scanning||!finding||viewed.marked;
  surveyCompare.disabled=changing;
  writeLabel(surveyCompare,reviewing?'回到雷达对照':viewed===revealedFinding?'用肉眼复看':'查看异常');
  $('surveyStatus').classList.toggle('hasFinding',!!finding);
  renderSurveyList();
}
function drawUI(now,dt,present){
  if(enableSound)enableSound.hidden=audio?.state!=='suspended';
  const marker=$('marker');
  const trackingHint=present?'':facePoints && tracker.status(now)==='calibrating'?'正在校准视线，请看屏幕中央':'已暂停，正在等待人脸识别';
  if($('tracking').textContent!==trackingHint)$('tracking').textContent=trackingHint;
  drawHandCursor();
  $('palmStatus').textContent=phase==='found'?'已捧住萤火虫':present&&palm?'已看到手':'待伸手';
  $('maskEdge').style.opacity=greenhousePhase()?house.lensShade():0;
  marker.hidden=true;
  if(now-lastMapAt>=100){drawMap();lastMapAt=now;}
  if(!present){
    anomalyArrow.hidden=findingOutline.hidden=true;
    findingBubble.hidden=true;
    focusPlant=chosenSign=nextHouseFocus=null;focusAge=nextHouseFocusAge=0;
    if(greenhousePhase()){house.setFocus(null);drawSurvey();}
    return;
  }
  if(greenhousePhase()){
    $('mode').textContent=house.radar.visible?'激光雷达 · 点云视野':'温室 · 日常视野';
    observeBeds(dt);
    placeFindingBubble();
    drawSurvey();
  }
  drawPinchRing(now,greenhousePhase() && (controlAt(palm)||houseTarget()));
  const target=chosenSign?.point||(focusPlant?plantPoint(focusPlant):insect);
  screen=projectTarget(target);
  let hint='';
  if(phase==='daylight')hint=phaseTime<9000?'夕阳正在落下，沿着湖岸看看':phaseTime<15500?'太阳沉到岸线后，水边有一点光':'花瓣间有一点微光';
  if(phase==='firstEcho')hint=pulse&&(gameTime-pulse.at)/1000>=pulse.marker.delay?'回声扫过花心':'听听蝙蝠的第一声回响';
  if(phase==='discovery')hint='回声勾出了萤火虫的轮廓';
  if(phase==='hunt')hint=phaseTime<900?'它正在落下':!catchAvailable()?'等回声照出萤火虫，再伸手靠近':ready?'手指轻轻合拢，捧住萤火虫':gameTime<missUntil?'再张开手，让掌心光标靠近它':
    routeStop===0?'手放在脸侧或胸前，把掌心光标移近萤火虫':'再捧一次，或放下手跟它走';
  if(phase==='found')hint=phaseTime<1050?'看看掌心里的萤火虫，轻轻移动你的手':'张开手，让萤火虫飞出去';
  if(phase==='flight')hint='松手后，跟着萤火虫尾端的光点前进';
  if(phase==='end')hint='萤火虫飞向巡检灯，跟着它去看看';
  $('guideText').textContent=hint;
  const guideOffscreen=!screen.inside&&['hunt','flight','end','descent'].includes(phase);
  if(guideOffscreen||(phase==='hunt'&&ready)){
    marker.hidden=false;
    marker.className=[screen.inside?'':'edge',ready?'ready':'',['firstEcho','discovery','hunt','found'].includes(phase)?'echoMarker':''].join(' ');
    marker.style.left=screen.x*100+'%';marker.style.top=screen.y*100+'%';
    $('arrow').hidden=screen.inside;
    $('arrow').style.transform='rotate('+(screen.angle||0)+'deg)';
    $('bubble').hidden=true;
  }
  const listening=echoActive();
  const echoAge=pulse?(gameTime-pulse.at)/1000:-1;
  $('echoStatus').textContent=listening&&echoAge>=0?
    echoAge<.48?'回声发出':echoAge<pulse.marker.delay?'声波掠过水面':echoAge<pulse.marker.delay+1.05?'回声返回 · '+(pulse.marker.name||'前方'):'':'';
}

function drawHandCursor(){
  const cursor=$('palm');
  cursor.hidden=$('experience').hidden||!$('intro').hidden;
  cursor.style.left=cursorPosition.x*100+'%';
  cursor.style.top=cursorPosition.y*100+'%';
  cursor.classList.toggle('idleHand',!palm);
  cursor.classList.toggle('holding',phase==='found'&&!menu);
  cursor.classList.toggle('reaching',phase==='hunt'&&ready&&!menu);
  cursor.textContent=phase==='found'&&!menu?'':'✧';
}


function frame(now){
  requestAnimationFrame(frame);
  const frameSeconds=clamp((now-lastFrame)/1000,0,.75);
  const dt=Math.min(.08,frameSeconds);lastFrame=now;
  if(document.hidden)return;
  if(startupProblem && !stream && !cameraBusy && now>=retryAt)startCamera();
  // Leave CPU and GPU time for model initialization behind the startup panel.
  if(!started && introDrawn)return;
  try{track(now);}catch(error){console.warn(error);cameraProblem('识别中断，正在重新连接…');}
  now=performance.now();
  const present=started && stream && !cameraBusy && facePresent(now);
  if(now-lastHandAt>=handHold){palm=null;ready=false;detector.reset();pinch.reset();releaseSince=heldOpen=0;}
  const pos=tracker.step(dt,now,faceHold);
  if(menu){
    $('tracking').textContent=present?'':'正在等待人脸识别，请看向屏幕中央';
    drawPinchRing(now,controlAt(palm));
    drawHandCursor();
    return;
  }
  if(present && !enteringHouse && $('intro').hidden){
    // Keep route time in real seconds even when rendering or CPU inference is slow.
    let remaining=frameSeconds;
    while(remaining>0){
      const step=Math.min(.08,remaining);
      gameTime+=step*1000;phaseTime+=step*1000;advance(step);remaining-=step;
    }
  }
  const indoors=greenhousePhase();
  const gaze=eyes.point;
  const touring=phase==='daylight'||phase==='firstEcho';
  const catching=phase==='hunt'||phase==='found';
  const eyeWeight=indoors?.48:touring?.88:catching?.16:.42;
  const gazeRange=phase==='firstEcho'?.53:touring?1-0.42*THREE.MathUtils.smoothstep(phaseTime,3100,8400):1;
  const headWeight=indoors?.15:touring?.08:catching?.23:.56;
  const lookYaw=headWeight*quietLook(headYaw,.10,1.45)+gazeRange*quietLook(.5-(gaze?.x??.5),indoors?.14:.09,.46)*1.55*eyeWeight;
  const lookPitch=headWeight*quietLook(headTilt,.055,.48)+gazeRange*quietLook(.5-(gaze?.y??.5),indoors?.12:.07,.45)*.95*eyeWeight;
  const selected=focusPlant||chosenSign;
  const aiming=indoors && selected && !scanning;
  // Keep the camera stable while the hand confirms the selected card.
  const overAnomaly=indoors&&(hitControl('anomalyMarker',palm)||hitControl('findingRecord',palm)||
    anomalyArrow.matches(':hover, :focus-visible')||findingRecord.matches(':hover, :focus-visible'));
  const settlingPinch=indoors&&['anomalyMarker','findingRecord'].includes(pinch.target);
  const settle=overAnomaly||settlingPinch||(aiming && (focusAge<.45 || pinch.target===selected))
    || (indoors && (house.changingView()||scanning||reviewing)) || (phase==='hunt' && ready);
  if(!settle){
    yaw=followAngle(yaw,turnTo+lookYaw,dt,indoors?(aiming?.30:.58):catching?.42:.92);
    pitch=followAngle(pitch,tiltTo+lookPitch,dt,indoors?(aiming?.20:.38):catching?.32:.62);
    const weight=1-Math.exp(-dt*(aiming?2.2:5));
    viewShift.lerp(desiredShift.copy(pos).multiplyScalar(indoors?.17:catching?.25:.32),weight);
  }
  windowView.viewFrom(viewShift,yaw,pitch,explorer);camera.updateMatrixWorld();

  const listening=echoActive();
  if(present && listening && !['found','discovery'].includes(phase) && gameTime>=nextEcho &&
      (phase!=='firstEcho'||!pulse))autoEcho();
  const night=listening||phase==='end'||phase==='descent';
  const dusk=phase==='daylight'?.87*clamp((phaseTime-1300)/(sunsetDuration-1300),0,1):night?.87:0;
  if(phase==='daylight')echo=.39*THREE.MathUtils.smoothstep(dusk,.56,.87);
  else if(present)echo+=((night?1:0)-echo)*(1-Math.exp(-frameSeconds*(phase==='firstEcho'?4.7:2.3)));
  const age=pulse?(gameTime-pulse.at)/1000:-1;
  updatePond(gameTime/1000,echo,age,insect,started?1:0,listening?pulse:null,camera,phase=== 'hunt'?phaseTime/1000:-1,phase,phaseTime/1000,dusk,flightDirection);
  const submerged=greenhousePhase() && explorer.y < -1.65;
  scene.fog=submerged?house.waterFog:null;
  if(house?.room.visible){
    house.setObservation(phase==='observe'||phase==='teach'&&!house.teacher.scanned&&!scanning);
    house.tick(present?frameSeconds:0,gameTime,playScanCue);
  }
  soundscape(now,listening||echo>.48);
  if(started)drawUI(now,dt,present);
  camera.layers.set(submerged?1:0);
  if(started && present && !submerged && !compact)reflect(renderer,camera,now);
  renderer.render(scene,camera);
  if(!started)introDrawn=true;
  camera.layers.set(0);
}
resize();
requestAnimationFrame(frame);
startCamera();
