// From the project root compile src/phone_view.c and tests/test_phone_view.c
// with -Isrc -o build/phone_view, then run node tools/phone_preview.mjs.
import {execFileSync} from 'node:child_process';
import {readFileSync, writeFileSync} from 'node:fs';
import {resolve} from 'node:path';

const config=resolve('build/phone-fonts.conf');
const fontDir=resolve('mods').replaceAll('&','&amp;').replaceAll('<','&lt;');
writeFileSync(config,'<?xml version="1.0"?><fontconfig><include>/etc/fonts/fonts.conf</include><dir>'+fontDir+'</dir></fontconfig>');
const env={...process.env,FONTCONFIG_FILE:config};
const file=execFileSync('fc-match',['Source Han Sans SC','-f','%{file}'],{env,encoding:'utf8'});
if (!file.endsWith('SourceHanSansSC-Medium.otf')) throw Error('Missing Source Han Sans SC');
const art=readFileSync('tools/preview.mjs','utf8').match(/<linearGradient id="dusk"[^]*?<\/g>/)[0];
const station=readFileSync('mods/ViceWaveStation/logo.png').toString('base64');
const panels=[['0'],['2'],['0','resume']].map((args,i)=>{
  const calls=execFileSync(resolve('build/phone_view'),args,{encoding:'utf8'});
  return '<g transform="translate('+(78+586*i)+' 61)"><rect x="-10" y="-10" width="532" height="1044" rx="52" fill="#0e0e1b" stroke="#615a78" stroke-width="3"/><g clip-path="url(#panel)">'+calls+'</g></g>';
}).join('');
const svg='<svg width="1840" height="1170" xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" font-family="Source Han Sans SC"><defs>'+art+
  '<image id="station" width="100" height="100" xlink:href="data:image/png;base64,'+station+'"/>'+
  '<linearGradient id="sky" x2="0" y2="1"><stop stop-color="#40345e"/><stop offset="1" stop-color="#171721"/></linearGradient>'+
  '<linearGradient id="back" x2="1" y2="1"><stop stop-color="#211f35"/><stop offset="1" stop-color="#11131c"/></linearGradient>'+
  '<clipPath id="panel"><rect width="512" height="1024" rx="42"/></clipPath></defs><rect width="1840" height="1170" fill="url(#back)"/>'+
  panels+'<text x="920" y="1140" text-anchor="middle" font-size="21" fill="#bfb9d2">GDStudio 2.3.0　·　手机界面示意图　·　测试数据</text></svg>';
writeFileSync('build/phone.svg',svg);
execFileSync('inkscape',['build/phone.svg','-o',resolve('build/phone.png')],{env});
