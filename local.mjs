import {createHash,timingSafeEqual} from 'node:crypto';
import {createServer} from 'node:http';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import worker from './dist/server/index.js';

export function sqlite(path=':memory:'){
  const db=new DatabaseSync(path);
  db.exec('PRAGMA foreign_keys=ON');
  db.exec(readFileSync(new URL('./drizzle/0001_ledger.sql',import.meta.url),'utf8'));
  return {
    prepare(sql){
      const stmt=db.prepare(sql);
      return {bind(...args){return {
        all:()=>({results:stmt.all(...args)}),
        run:()=>({meta:{changes:Number(stmt.run(...args).changes)}}),
      };}};
    },
    batch(statements){
      db.exec('BEGIN IMMEDIATE');
      try{const results=statements.map(s=>s.run());db.exec('COMMIT');return results;}
      catch(error){db.exec('ROLLBACK');throw error;}
    },
    close:()=>db.close(),
  };
}
if(pathToFileURL(process.argv[1]).href===import.meta.url){
  const arg=name=>{const i=process.argv.indexOf(name);return i<0?undefined:process.argv[i+1];};
  const port=Number(arg('--port')||process.env.PORT||3000);
  const host=arg('--host')||process.env.MONEYOS_BIND||'127.0.0.1';
  const standalone=process.argv.includes('--standalone');
  const loopback=['127.0.0.1','::1','localhost'].includes(host);
  if(!loopback)throw Error('Bind MoneyOS to loopback and use a reverse proxy for public HTTPS.');
  let origin, credential;
  const digest=value=>createHash('sha256').update(value).digest();
  if(standalone){
    const username=process.env.MONEYOS_USERNAME||'owner';
    const password=process.env.MONEYOS_PASSWORD||'';
    const configured=process.env.MONEYOS_ORIGIN||'';
    if(!/^[a-zA-Z0-9_.-]{1,64}$/.test(username)||password.length<16)throw Error('Set MONEYOS_USERNAME and a unique MONEYOS_PASSWORD of at least 16 characters.');
    const url=new URL(configured);
    if(url.protocol!=='https:'||url.origin!==configured)throw Error('Set MONEYOS_ORIGIN to your public HTTPS origin without a trailing slash.');
    origin=url.origin;
    credential=digest(username+':'+password);
  }
  process.umask(0o077);
  const DB=sqlite(process.env.MONEYOS_DB_PATH||'moneyos.local.sqlite');
  createServer(async(req,res)=>{
    if(standalone){
      const supplied=req.headers.authorization?.match(/^Basic ([A-Za-z0-9+/]+={0,2})$/i)?.[1];
      if(!supplied||!timingSafeEqual(credential,digest(Buffer.from(supplied,'base64')))){
        res.writeHead(401,{'WWW-Authenticate':'Basic realm="MoneyOS", charset="UTF-8"','Cache-Control':'no-store'});
        res.end('Sign in to MoneyOS.');return;
      }
    }
    try{
      const {method}=req;
      const effectiveOrigin=origin||'http://'+(req.headers.host||'localhost:'+port);
      if(!standalone&&!['127.0.0.1','localhost','[::1]'].includes(new URL(effectiveOrigin).hostname)){
        res.writeHead(400);res.end('Invalid local host.');return;
      }
      const requestHeaders={...req.headers,'oai-authenticated-user-id':'local-personal'};
      delete requestHeaders.authorization;
      delete requestHeaders['oai-authenticated-user-full-name'];
      const target=new URL(req.url,effectiveOrigin);
      if(target.origin!==effectiveOrigin){res.writeHead(400);res.end('Invalid request URL.');return;}
      const request=new Request(target,{method,headers:requestHeaders,...(['GET','HEAD'].includes(method)?{}:{body:req,duplex:'half'})});
      const response=await worker.fetch(request,{DB});
      res.writeHead(response.status,Object.fromEntries(response.headers));
      res.end(Buffer.from(await response.arrayBuffer()));
    }catch{res.writeHead(500);res.end('MoneyOS server error.');}
  }).listen(port,host,()=>process.stdout.write('MoneyOS listening on '+host+':'+port+'\n'));
}
