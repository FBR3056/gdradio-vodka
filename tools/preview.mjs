// Render the HUD command stream over an original schematic background, entirely offline.
// Build tests/test_hud.c as build/hud first. Inkscape uses the packaged OTF.
import {execFileSync} from 'node:child_process';
import {writeFileSync} from 'node:fs';
import {join, resolve} from 'node:path';
const build=resolve(process.env.GD_HUD_BUILD || 'build');
const overlay=execFileSync(join(build,'hud'),['preview'],{encoding:'utf8'});
const config=join(build,'preview-fonts.conf');
const escapeXML=s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
writeFileSync(config,`<?xml version="1.0"?><fontconfig>
<include>/etc/fonts/fonts.conf</include><dir>${escapeXML(resolve('mods'))}</dir>
<cachedir>${escapeXML(build)}</cachedir></fontconfig>`);
const env={...process.env,FONTCONFIG_FILE:config};
const match=execFileSync('fc-match',['Source Han Sans SC','-f','%{file}'],{env,encoding:'utf8'});
if (!match.endsWith('SourceHanSansSC-Medium.otf')) throw Error('Missing Source Han Sans SC Medium');
let state=413;
function rand(){state=(state*48271)%2147483647;return state/2147483647}
const series=(n,draw)=>Array.from({length:n},(_,i)=>draw(i)).join('\n');
const buildings=(y,col,offset,start,end)=>series(Math.floor((end-start)/20),i=>{
  const x=start+i*20, h=offset+Math.round(rand()*115)+(i%7===2?54:0);
  return `<g transform="translate(${x} ${y-h})"><path fill="${col}" d="M0 0h36v${h}H0Z"/><path stroke="${col}" stroke-width="4" d="M20 0v-${Math.round(rand()*27)}"/>${series(Math.floor(h/11),j=>rand()<.4?'':`<path stroke="#ffb682" stroke-width="3" opacity="${rand()*.55}" d="M${rand()*12} ${10+j*11}h6m4 0h3"/>`)}</g>`;
});
const scene=`<svg width="1920" height="1080" viewBox="0 0 1920 1080" xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink">
<defs>
<linearGradient id="dusk" x2="0" y2="1"><stop stop-color="#0a2251"/><stop offset=".58" stop-color="#4b61b2"/><stop offset="1" stop-color="#ee93a1"/></linearGradient>
<linearGradient id="ocean" x2="0" y2="1"><stop stop-color="#77d8e4"/><stop offset=".36" stop-color="#2277a2"/><stop offset="1" stop-color="#07183b"/></linearGradient>
<g id="album">
  <rect width="100" height="64" fill="url(#dusk)"/>
  <circle cx="63" cy="43" r="20" fill="#ffe5ad"/>
  <path d="M0 54Q9 49 20 51L37 57L56 61H0ZM72 61L88 55L100 53V63Z" fill="#152762"/>
  <path d="M0 61H100V100H0Z" fill="url(#ocean)"/>
  <path d="M46 62H80L65 64L72 65H53L62 63ZM53 68H76L60 69ZM58 71H69L65 73H56ZM47 78H68L56 79Z" fill="#ffe1a9"/>
  <path d="M0 67L15 68L8 69H0ZM84 70L100 68V72ZM0 80L80 86L56 87L70 89L0 85ZM16 92L100 84V88Z" fill="#133568"/>
  <path d="M0 72L41 73L12 75ZM35 84L100 76V78ZM39 94L81 93L65 94Z" fill="#67c6d1"/>
  <path d="M14 29Q20 28 23 32Q27 26 31 27M25 19Q28 18 31 21Q34 16 38 17" fill="none" stroke="white" stroke-width="1.5"/>
  <path d="M78 7L79 12L84 13L79 14L78 19L77 14L72 13L77 12Z" fill="white"/>
</g>
<linearGradient id="sky" x2="0" y2="1"><stop stop-color="#18305b"/><stop offset=".45" stop-color="#745180"/><stop offset=".78" stop-color="#dd7585"/><stop offset="1" stop-color="#ffa371"/></linearGradient>
<linearGradient id="water" x2="0" y2="1"><stop stop-color="#d47e8c"/><stop offset=".6" stop-color="#544e77"/><stop offset="1" stop-color="#3e456c"/></linearGradient>
<linearGradient id="tar" x2="0" y2="1"><stop stop-color="#504661"/><stop offset=".4" stop-color="#292b44"/><stop offset="1" stop-color="#151e36"/></linearGradient>
<linearGradient id="sun" x2="0" y2="1"><stop stop-color="#ffe5aa"/><stop offset="1" stop-color="#ffa878"/></linearGradient>
<radialGradient id="halo"><stop stop-color="#ffb86f" stop-opacity=".57"/><stop offset="1" stop-color="#ffb86f" stop-opacity="0"/></radialGradient>
<g id="palm" fill="#1a213b">
  <path d="M-12 540Q38 242 0 2l6-4Q60 290 15 540Z"/>
  ${series(13,i=>`<path transform="rotate(${i*26+rand()*14-182}) scale(${.6+rand()*.5} ${.6+rand()*.5})" d="M0 2Q95-65 187 23Q148 1 134 3l-20-16 10 14-29-2-13-16 5 15Q50-8 0 2"/>`)}
</g>
<g id="lamp"><path fill="#252740" d="M-5 0L-3-369q0-25 22-27l118-5v5l-119 7q-14 2-14 24L6 0Z"/><path stroke="#ffe1b5" stroke-width="5" stroke-linecap="round" d="M90-394l52-3"/><circle cx="118" cy="-397" r="32" fill="url(#halo)"/></g>
</defs>
<rect width="1920" height="640" fill="url(#sky)"/>
${series(50,()=>`<circle cx="${rand()*1920}" cy="${rand()*325}" r="${rand()*1.6}" fill="white" opacity="${rand()*.68}"/>`)}
<circle cx="858" cy="572" r="551" fill="url(#halo)"/>
<circle cx="858" cy="571" r="98" fill="url(#sun)"/>
${series(14,()=>`<path stroke="#f9bcaa" stroke-width="${2+rand()*6}" opacity=".19" d="M${rand()*1900} ${330+rand()*250}h${40+rand()*450}"/>`)}
<rect y="635" width="1920" height="210" fill="url(#water)"/>
${series(190,()=>`<path stroke="#ffd2ac" stroke-width="2" opacity=".3" d="M${rand()*1920} ${640+rand()*136}h${rand()*94}"/>`)}
<g opacity=".82">${buildings(633,'#825679',12,0,582)}${buildings(642,'#835779',3,1145,1920)}</g>
<g>${buildings(640,'#473f64',32,0,350)}${buildings(642,'#494264',-1,1250,1420)}</g>
<path d="M-5 648Q100 620 215 634T642 633L934 644H0Z M1920 641H883Q1050 620 1130 634T1560 615Q1777 589 1920 608Z" fill="#393555"/>
<g>${series(10,i=>`<use xlink:href="#palm" transform="translate(${45+i*72} ${663+(1-i/10)*94-528*1.22*Math.pow(.79,i)}) scale(${1.22*Math.pow(.79,i)})"/>`)}</g>
<path fill="#242840" d="M0 693L790 639L0 739Z"/>
<path d="M0 704L795 639H930L1920 726V1080H0Z" fill="#252b44"/>
<path d="M0 847L813 640H919L1920 867V1080H0Z" fill="url(#tar)"/>
<path fill="#f6b58a" d="M0 907L818 640L0 921ZM0 930L820 640L0 936Z" opacity=".73"/>
<path fill="#cfa6ac" d="M1920 927L910 640L1920 945Z" opacity=".64"/>
${series(12,i=>{let p=Math.pow(.62,i),q=p*.76;return `<path fill="#dbb5af" opacity=".75" d="M${866+120*p} ${640+434*p}l${32*p} 0L${866+152*q} ${640+434*q}h${-32*q}Z"/>`})}
<path fill="#1d253e" d="M0 704L800 639L0 836ZM1920 731L919 640L1920 858Z"/>
${series(13,i=>{let p=Math.pow(.69,i);return `<use xlink:href="#lamp" transform="translate(${800-p*674} ${640+p*175}) scale(${p*1.48})"/><use xlink:href="#lamp" transform="translate(${918+p*887} ${640+p*207}) scale(${-p*1.64} ${p*1.64})"/>`})}
<path stroke="#162038" fill="none" stroke-width="10" d="M0 709L806 640M1920 736L917 640"/>
<path stroke="#ff9678" fill="none" stroke-width="4" opacity=".85" d="M0 738L803 641M1920 756L919 641"/>
${series(13,i=>{let p=Math.pow(.74,i);return `<circle cx="${915+p*955}" cy="${640+p*160}" r="${1+p*5}" fill="#ffc492"/><circle cx="${805-p*820}" cy="${641+p*151}" r="${1+p*5}" fill="#ffc492"/>`})}
<text font-family="Source Han Sans SC" fill="#bec7db" x="62" y="1025" font-size="19">界面示意图　·　非游戏截图</text>
${overlay}
</svg>`;
writeFileSync(join(build,'preview.svg'),scene);
execFileSync('inkscape',[join(build,'preview.svg'),'-o',join(build,'preview.png')],{env,stdio:'pipe'});
