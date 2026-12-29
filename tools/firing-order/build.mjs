import { gameProfiles } from './profiles.mjs';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';

const dir = fileURLToPath(new URL('.',import.meta.url));
if (!process.env.WASI_SDK_PATH) throw Error('WASI_SDK_PATH に WASI SDK のディレクトリを指定してください');
const cc = join(process.env.WASI_SDK_PATH,'bin',process.platform==='win32'?'clang++.exe':'clang++');
const source = readFileSync(join(dir, 'firing-order.hpp'), 'utf8').replaceAll('\r\n', '\n');
if (createHash('sha256').update(source).digest('hex') !== 'f55aee263b27f71fd4fd79f8eed48524954977a810d3f2f9ce53e740203ff528')
  throw Error('Unexpected upstream source');
const temp = mkdtempSync(join(tmpdir(),'fo-'));
const file = join(temp,'fo.wasm');
function compile(flags) {
  execFileSync(cc,['-std=c++17','-O3','-fno-access-control','-Wall','-Wextra','-fno-exceptions','-fno-rtti','-mexec-model=reactor',
    '-Wl,--strip-all','-I',temp,...flags,'bridge.cpp','-o',file],{cwd:dir,stdio:'inherit'});
}
try {
  writeFileSync(join(temp,'profiles.inc'), gameProfiles());
  compile(['-DCALIBRATE']);
  const mod = new WebAssembly.Module(readFileSync(file));

  const {exports:x} = new WebAssembly.Instance(mod, {wasi_snapshot_preview1:{
    fd_write:()=>8,fd_close:()=>8,fd_seek:()=>8,proc_exit:()=>{throw Error('WASI exit');}
  }});
  x._initialize();
  const levels=Array.from({length:x.count()},(_,i)=>{
    const ptr=x.setup(i);
    const v=[...new Float64Array(x.memory.buffer,ptr,4)];
    if(!v.every(g=>Number.isFinite(g)&&g>0)) throw Error(String(i));
    return '{'+v.join(',')+'}';
  });
  writeFileSync(join(temp,'levels.inc'),'static constexpr double gains[][4]={'+levels.join(',')+'};');
  compile([]);
  writeFileSync(join(dir,'firing-order.wasm'),readFileSync(file));
  console.log(levels.length, '種類の音源を校正し、firing-order.wasm を生成しました');
} finally { rmSync(temp,{recursive:true,force:true}); }
