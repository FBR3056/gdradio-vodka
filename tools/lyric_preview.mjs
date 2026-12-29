// From the repository root, run node tools/lyric_preview.mjs on Linux.
// The scene is an original illustration. Each lyric and shadow uses the C HUD's draw calls.
import {execFileSync} from 'node:child_process';
import {copyFileSync, mkdirSync, writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
const out=resolve('build/lyric-preview');
mkdirSync(out,{recursive:true});
const run=(bin,...args)=>execFileSync(bin,args,{encoding:'utf8',maxBuffer:4*1024*1024});
run('cc','-std=c11','-Isrc','tools/lyric_preview.c','src/hud.c','src/lyrics.c','-o',out+'/draw');
const layers=run(out+'/draw').split('<!--frame-->\n').slice(0,-1);
const config=out+'/fonts.conf';
const xml=s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;');
writeFileSync(config,'<fontconfig><include>/etc/fonts/fonts.conf</include><dir>'+xml(resolve('mods'))+'</dir></fontconfig>');
process.env.FONTCONFIG_FILE=config;
if (!run('fc-match','Source Han Sans SC','-f','%{file}').endsWith('SourceHanSansSC-Medium.otf')) throw Error('Missing Source Han Sans SC');
const seq=(n,f)=>Array.from({length:n},(_,i)=>f(i)).join('');
let seed=211;
const rand=()=> (seed=seed*48271%2147483647)/2147483647;
const skyline=(x0,n,scale,fill)=>seq(n,i=>{
    const x=x0+i*19,y=460-Math.round((13+rand()*41+30*(i%11===2))*scale);
    return '<g transform="translate('+x+' '+y+')"><path d="M0 0H27V'+(464-y)+'H0Z M6 2v-5h8v5" fill="'+fill+'"/>'+
        seq(Math.floor((460-y)/6),j=>rand()>.45?'<path d="M4 '+(4+j*6)+'h3m3 0h3m3 0h1" fill="none" stroke="#ffcb94" stroke-opacity="'+(.24+rand()*.55)+'"/>':'')+'</g>';
});
const scene='<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="1920" height="1080" viewBox="0 0 1280 720">'+
    '<defs>'+
    '<linearGradient id="sky" x2="0" y2="1"><stop stop-color="#10173a"/><stop offset=".57" stop-color="#3f386c"/><stop offset=".85" stop-color="#9c5986"/><stop offset="1" stop-color="#e47c88"/></linearGradient>'+
    '<radialGradient id="aura" cx=".3" cy=".98" r=".65"><stop stop-color="#ffd47e"/><stop offset=".30" stop-color="#f87e75" stop-opacity=".78"/><stop offset=".78" stop-color="#da6ba4" stop-opacity=".18"/><stop offset="1" stop-color="#dc63ae" stop-opacity="0"/></radialGradient>'+
    '<linearGradient id="night"><stop stop-color="#121a49" stop-opacity="0"/><stop offset="1" stop-color="#111b48" stop-opacity=".77"/></linearGradient>'+
    '<linearGradient id="sun" x2="0" y2="1"><stop stop-color="#fffbd2"/><stop offset=".9" stop-color="#ffbf79"/></linearGradient>'+
    '<linearGradient id="sea" x2="0" y2="1"><stop stop-color="#cd7585"/><stop offset=".6" stop-color="#55396b"/><stop offset="1" stop-color="#1b264b"/></linearGradient>'+
    '<linearGradient id="tar" x2="0" y2="1"><stop stop-color="#b66a7f"/><stop offset=".23" stop-color="#514068"/><stop offset="1" stop-color="#161b34"/></linearGradient>'+
    '<radialGradient id="bloom"><stop stop-color="#ffb064" stop-opacity=".64"/><stop offset="1" stop-color="#ff8766" stop-opacity="0"/></radialGradient>'+
    '<g id="palm" fill="#1c1e3c"><path d="M-5 208Q22 85 0 0h4Q26 82 5 208Z"/>'+
    seq(14,i=>'<path transform="rotate('+(i*21-148)+') scale('+(rand()*.37+.68)+')" d="M0 1Q25-20 58 4Q42-2 39 0L30-6L34 0L22-2L17-9L18-2Z"/>')+'</g>'+
    '<g id="lamp"><path d="M-5 0l1-405q0-34 39-34l85 0v7l-85 3q-31 1-31 29L6 0Z" fill="#151d3a"/><circle cx="101" cy="-428" r="34" fill="url(#bloom)"/><path d="M68-430l54-2" stroke="#ffe5b1" stroke-linecap="round" stroke-width="5"/></g>'+
    '</defs>'+
    '<rect width="1280" height="468" fill="url(#sky)"/><rect width="1280" height="468" fill="url(#aura)"/>'+
    seq(98,()=>'<circle cx="'+(rand()*1280)+'" cy="'+(rand()*290)+'" r="'+(.35+rand()*.76)+'" fill="#ffe7de" opacity="'+(.16+rand()*.69)+'"/>')+
    '<circle cx="334" cy="398" r="175" fill="url(#bloom)"/><circle cx="334" cy="398" r="70" fill="url(#sun)"/>'+
    seq(24,()=>'<path d="M'+(rand()*820-155)+' '+(232+rand()*196)+'l'+(60+rand()*224)+' -1" stroke="#ffcad1" stroke-width="'+(rand()*3+.5)+'" opacity=".23"/>')+
    '<path d="M0 447Q44 416 124 435T235 448L325 467H0Z M412 465Q523 381 679 429T873 405L1280 369V466Z" fill="#664775"/>'+
    skyline(554,40,1.11,'#744375')+skyline(651,35,.83,'#39305d')+
    '<path d="M0 441Q148 426 261 456H395V468H0ZM430 462L630 448L762 440Q1161 425 1280 448V467Z" fill="#2c2b4c"/>'+
    seq(10,i=>'<use xlink:href="#palm" transform="translate('+(28+i*23)+' '+(452-210*(1.45*Math.pow(.78,i)))+') scale('+(1.45*Math.pow(.78,i))+')"/>')+
    '<path d="M0 457H1280V682H0Z" fill="url(#sea)"/>'+
    seq(110,()=>'<path d="M'+rand()*1280+' '+(457+rand()*112)+'h'+(rand()*69)+'" stroke="#ffc7a5" stroke-width="1" opacity=".38"/>')+
    seq(35,i=>'<path d="M'+(243+rand()*130)+' '+(458+i*1.7)+'h'+(rand()*78)+'" stroke="#ffe2a4" stroke-width="2" opacity=".74"/>')+
    '<rect x="488" y="0" width="792" height="590" fill="url(#night)"/>'+
    '<path d="M0 544L428 456L1280 631V720H0Z" fill="url(#tar)"/>'+
    '<path fill="#e1a58e" d="M0 575L428 456L0 581ZM0 589L428 456L0 592Z"/>'+
    '<path fill="#b79db9" d="M428 456L1280 687V698Z"/>'+
    '<path fill="#141c3b" d="M0 503L428 456L0 570ZM428 456L1280 552V668Z"/>'+
    '<path fill="none" stroke="#834161" stroke-width="4" d="M0 519L428 456L1280 578"/>'+
    '<path fill="none" stroke="#f98e8a" stroke-width="2" d="M0 514L428 456L1280 573"/>';
const masthead='<g transform="translate(56 47)">'+[10,24,33,16,26].map((h,i)=>'<rect x="'+(i*7)+'" y="'+(-h/2)+'" width="4" height="'+h+'" rx="2" fill="#d3beff"/>').join('')+
    '<g fill="#f3ecff" font-family="Source Han Sans SC"><text x="47" y="9" font-weight="bold" font-size="24">GD Radio</text><text x="179" y="7" font-size="18" opacity=".77">歌词效果预览</text></g><path stroke="#c6a8ea" opacity=".58" d="M158-11V11"/></g>';
function moving(t) {
    // Equally spaced stripes and lamps moving along the road towards the camera.
    const lines=seq(17,i=>{
        const d=i+1-(t*1.7%1), a=1/d, b=1/(d+.32);
        return '<path fill="#c9abc4" d="M'+(428+122*a)+' '+(456+264*a)+'h'+(20*a)+'L'+(428+142*b)+' '+(456+264*b)+'h'+(-20*b)+'Z"/>';
    });
    const lamps=seq(12,i=>{
        const scale=.38/(12-i-(t*.36%1));
        return '<use xlink:href="#lamp" transform="translate('+(428-758*scale)+' '+(456+97*scale)+') scale('+scale+')"/>';
    });
    return lines+lamps;
}
// Cache the still illustration, then composite the moving foreground in RGB.
writeFileSync(out+'/base.svg',scene+'</svg>');
run('ffmpeg','-loglevel','error','-y','-i',out+'/base.svg','-frames:v','1',out+'/base.png');
const defs=scene.slice(0,scene.indexOf('</defs>')+7);
for (const [i,overlay] of layers.entries()) {
    // Magnify the HUD at fixed aspect ratio to show both shadow passes.
    writeFileSync(out+'/m'+String(i).padStart(4,'0')+'.svg',defs+moving(i/60)+masthead+
        '<g transform="translate(1214 290) scale(1.62) translate(-1858.56 -461.16)">'+overlay+'</g></svg>');
}
run('ffmpeg','-loglevel','error','-y','-framerate','60','-i',out+'/base.png',
    '-framerate','60','-i',out+'/m%04d.svg','-filter_complex',
    '[0:v]loop=loop=-1:size=1:start=0[bg];[1:v]format=rgba[fg];[bg][fg]overlay=shortest=1:format=rgb:alpha=premultiplied,scale=1280:720:flags=lanczos,format=yuv420p',
    '-an','-c:v','libx264','-crf','16','-preset','veryfast','-movflags','+faststart',out+'/preview.mp4');
copyFileSync(out+'/preview.mp4',resolve('../GDRadio-2.1.1-lyrics.mp4'));
