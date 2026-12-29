'use strict';
const fs=require('node:fs/promises');
const path=require('node:path');

// Only accept the two messages printed by the standalone mixer. A stock
// station with the same slot is not evidence that ViceWave took it over.
function selectedStation(log) {
  const normal=log.lastIndexOf('vicewave: a station of its own is on the radio wheel');
  const fallback=log.lastIndexOf("vicewave: taking WKTT's place:");
  return normal<0 && fallback<0 ? null : fallback>normal;
}
async function detect(root) {
  let file;
  try {
    file=await fs.open(path.join(root,'ViceHook.log'),'r');
    const {size}=await file.stat();
    const length=Math.min(size,262144);
    if (length===0) return null;
    const buffer=Buffer.alloc(length);
    const {bytesRead}=await file.read(buffer,0,length,size-length);
    return selectedStation(buffer.toString('utf8',0,bytesRead));
  } catch { return null; }
  finally { if(file) await file.close().catch(()=>{}); }
}
module.exports={detect,selectedStation};
