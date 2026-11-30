import {execFileSync} from 'node:child_process';
import {readFile,writeFile,mkdir,copyFile,cp} from 'node:fs/promises';

const text=path=>readFile(path,'utf8');
const configuredApiUrl=(process.env.MONEYOS_API_URL||'').replace(/\/$/,'');
if(configuredApiUrl&&new URL(configuredApiUrl).protocol!=='https:')throw Error('MONEYOS_API_URL must use HTTPS.');
if(process.env.VERCEL&&!configuredApiUrl)throw Error('Set MONEYOS_API_URL in Vercel to the deployed Render API URL.');
const app=await text('src/app.mjs');
const names=new Set([...app.matchAll(/['"]([a-z]+(?:-[a-z0-9]+)*)['"]/g)].map(m=>m[1]));
const icons={};
for(const name of names){
  try{icons[name]=await text('node_modules/lucide/icons/'+name+'.svg');}catch(error){if(error.code!=='ENOENT')throw error;}
}
const assets={
  '/':{type:'text/html; charset=utf-8',body:await text('src/index.html')},
  '/style.css':{type:'text/css; charset=utf-8',body:await text('src/style.css')},
  '/icons.mjs':{type:'text/javascript; charset=utf-8',body:'export const icons='+JSON.stringify(icons)+';'},
  '/config.mjs':{type:'text/javascript; charset=utf-8',body:'export const apiBaseUrl='+JSON.stringify(configuredApiUrl)+';'},
};
for(const file of ['app.mjs','upi.mjs','ledger.mjs','analysis.mjs']){
  assets['/'+file]={type:'text/javascript; charset=utf-8',body:file==='app.mjs'?app:await text('src/'+file)};
}
assets['/qr.js']={type:'text/javascript; charset=utf-8',body:await text('node_modules/jsqr/dist/jsQR.js')};
try{assets['/inter.woff2']={type:'font/woff2',body:(await readFile('src/inter.woff2')).toString('base64'),binary:true};}catch(error){if(error.code!=='ENOENT')throw error;}
const source=execFileSync('tar',['-czf','-','.openai/hosting.json','.env.example','.gitignore','README.md','package.json','package-lock.json','build.mjs','local.mjs','drizzle','src','test']);
assets['/source.tar.gz']={type:'application/gzip',body:source.toString('base64'),binary:true,download:true};
const ledger=(await text('src/ledger.mjs')).replace(/^export /gm,'');
const server=(await text('src/server.mjs')).replace(/^import .*\n/m,'').replace(/^export /gm,'');
const worker=ledger+'\n'+server+'\nconst assets='+JSON.stringify(assets)+';\nfor(const asset of Object.values(assets))if(asset.binary)asset.body=Uint8Array.from(atob(asset.body),c=>c.charCodeAt(0));\nexport default createWorker(assets);\n';
await mkdir('dist/server',{recursive:true});
await mkdir('dist/public',{recursive:true});
await mkdir('dist/.openai',{recursive:true});
await cp('drizzle','dist/.openai/drizzle',{recursive:true});
await copyFile('.openai/hosting.json','dist/.openai/hosting.json');
await writeFile('dist/server/index.js',worker);
for(const [pathname,asset] of Object.entries(assets)){
  if(asset.download)continue;
  const file=pathname==='/'?'index.html':pathname.slice(1);
  await writeFile('dist/public/'+file,asset.binary?Buffer.from(asset.body,'base64'):asset.body);
}
