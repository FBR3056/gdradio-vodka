'use strict';

const form = document.querySelector('form');
const save = document.querySelector('#save');
const cancel = document.querySelector('#cancel');
const error = document.querySelector('#error');
const cards = ['station','app'].map(kind => {
  const root = document.getElementById(kind);
  return {
    kind, limit:kind==='station' ? 12 : 8,
    title:root.querySelector('label').textContent,
    input:root.querySelector('input'), count:root.querySelector('.count'),
    name:root.querySelector('.preview'), image:root.querySelector('.logo'),
    reset:root.querySelector('.reset'), pick:root.querySelector('.pick')
  };
});
let defaultLogo, busy=false;

function render(message='') {
  let warning='';
  for (const card of cards) {
    const value=card.input.value.normalize('NFC').trim();
    const length=Array.from(value).length;
    const valid=length && length<=card.limit && /^[\p{L}\p{N}\p{M} .·_&-]+$/u.test(value) &&
                /[\p{L}\p{N}]/u.test(value);
    card.count.textContent=length+' / '+card.limit;
    card.input.setAttribute('aria-invalid',String(!valid));
    if (!valid && !warning) {
      warning=card.title+(!length || length>card.limit ?
        '需为 1 至 '+card.limit+' 个字符。' :
        '需含文字或数字，可使用空格和 . · _ - &。');
    }
    card.name.textContent=value || 'GDStudio';
    card.input.disabled=busy;
    card.reset.disabled=busy;
    card.pick.disabled=busy;
  }
  error.textContent=message || warning;
  cancel.disabled=busy;
  save.disabled=busy || !!warning;
}

async function pickImage(card) {
  if (busy) return;
  busy=true;
  render();
  let warning;
  try {
    const logo=await window.studio.pick(card.kind);
    if (logo) card.image.src=logo;
  } catch (e) { warning=e.message || '图片读取失败，请换一张。'; }
  busy=false;
  render(warning);
  card.pick.focus();
}

function resetCard(card) {
  card.input.value='GDStudio';
  card.image.src=defaultLogo;
  render();
}

form.addEventListener('submit', async event=>{
  event.preventDefault();
  if (save.disabled || event.isComposing) return;
  busy=true;
  render();
  save.querySelector('span').textContent='正在保存…';
  const data={};
  for (const card of cards) {
    data[card.kind+'Name']=card.input.value.normalize('NFC').trim();
    data[card.kind+'Logo']=card.image.src;
  }
  try {
    await window.studio.save(data);
  } catch (e) {
    busy=false;
    render(e.message || '设置保存失败，请重试。');
    save.querySelector('span').textContent='保存设置';
  }
});
cancel.addEventListener('click',()=>window.studio.cancel());
document.addEventListener('keydown',event=>{
  if (event.key==='Escape' && !event.isComposing && !busy) cancel.click();
});

async function init() {
  const data=await window.studio.load();
  defaultLogo=data.defaultLogo;
  for (const card of cards) {
    card.input.value=data[card.kind+'Name'];
    card.image.src=data[card.kind+'Logo'];
    card.input.addEventListener('input',event=>{ if (!event.isComposing) render(); });
    card.input.addEventListener('compositionend',()=>render());
    card.reset.addEventListener('click',()=>resetCard(card));
    card.pick.addEventListener('click',()=>pickImage(card));
  }
  render();
}

// Static dial marks and a mirrored signal either side of the station artwork.
function drawDial() {
  const ticks=document.getElementById('ticks');
  const peaks=document.getElementById('peaks');
  function stroke(parent,attributes) {
    const line=document.createElementNS('http://www.w3.org/2000/svg','line');
    for (const [name,value] of Object.entries(attributes)) line.setAttribute(name,value);
    parent.append(line);
  }
  for (let i=-20;i<=20;i++) {
    stroke(ticks,{y1:-86,y2:i%5 ? -90 : -94, transform:'rotate('+(i*4.5)+')',opacity:i%5 ? .4 : .9});
  }
  const heights=[5,10,15,6,9,13,22,25,7,14,18,12,5,11,8,12,21,29,13,8,17,10,6,8,3];
  heights.forEach((height,index)=>{
    const x=99+index*5.1;
    for (const sign of [-1,1]) {
      stroke(peaks,{x1:x*sign,y1:-height,x2:x*sign,y2:height,opacity:(1-index/heights.length)*.78});
    }
  });
}
drawDial();
init().catch(e=>{ error.textContent=e.message || '读取个性化设置失败，请重新打开设置。'; });
