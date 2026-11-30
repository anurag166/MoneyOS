import {collections,empty,validate} from './ledger.mjs';

const headers={
  'Cache-Control':'private, no-store',
  'Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'self' https://chatgpt.com https://*.chatgpt.com; base-uri 'none'; form-action 'self'",
  'X-Content-Type-Options':'nosniff',
  'Referrer-Policy':'no-referrer',
};
const json=(value,status=200)=>Response.json(value,{status,headers});

export async function readLedger(db,owner){
  const rows=await db.prepare(`SELECT w.revision, r.collection, r.payload FROM workspaces w
    LEFT JOIN records r ON r.owner=w.owner WHERE w.owner=? ORDER BY r.rowid`).bind(owner).all();
  const data=empty();
  for(const row of rows.results)if(row.collection&&Object.hasOwn(data,row.collection)) data[row.collection].push(JSON.parse(row.payload));
  return {data,revision:rows.results[0]?.revision??0};
}

export async function writeLedger(db,owner,revision,data){
  const token=crypto.randomUUID();
  const records=collections.flatMap(collection=>data[collection].map(row=>({collection,id:row.id,payload:JSON.stringify(row)})));
  const statements=[
    db.prepare('INSERT OR IGNORE INTO workspaces(owner) VALUES (?)').bind(owner),
    db.prepare('UPDATE workspaces SET revision=revision+1, write_token=? WHERE owner=? AND revision=?').bind(token,owner,revision),
    db.prepare('DELETE FROM records WHERE owner=? AND EXISTS (SELECT 1 FROM workspaces WHERE owner=? AND write_token=?)').bind(owner,owner,token),
  ];
  // Insert bounded chunks so a backup does not exceed SQLite statement limits.
  for(let i=0;i<records.length;i+=300){
    statements.push(db.prepare(`INSERT INTO records(owner,collection,id,payload)
      SELECT ?, json_extract(r.value,'$.collection'), json_extract(r.value,'$.id'), json_extract(r.value,'$.payload')
      FROM json_each(?) r WHERE EXISTS (SELECT 1 FROM workspaces WHERE owner=? AND write_token=?)`)
      .bind(owner,JSON.stringify(records.slice(i,i+300)),owner,token));
  }
  const result=await db.batch(statements);
  return result[1].meta.changes===1;
}
export function createWorker(assets){
  return {async fetch(request,env){
    const url=new URL(request.url);
    if(url.pathname!=='/api/ledger'){
      if(request.method!=='GET'&&request.method!=='HEAD')return json({error:'Method not allowed.'},405);
      if(url.pathname==='/source.tar.gz'&&!request.headers.get('oai-authenticated-user-id'))return json({error:'Sign in is required.'},401);
      const asset=Object.hasOwn(assets,url.pathname)?assets[url.pathname]:null;
      if(!asset)return json({error:'Page could not be found.'},404);
      return new Response(request.method==='HEAD'?null:asset.body,{headers:{...headers,'Content-Type':asset.type,...(asset.download?{'Content-Disposition':'attachment; filename=MoneyOS-source.tar.gz'}:{})}});
    }
    const user=request.headers.get('oai-authenticated-user-id');
    if(!user)return json({error:'Sign in is required.'},401);
    if(!env.DB)return json({error:'Workspace storage is unavailable.'},503);
    try {
      if(request.method==='GET'){
        const session=await readLedger(env.DB,user);
        const name=request.headers.get('oai-authenticated-user-full-name');
        let display='Personal workspace';
        try{if(name)display=request.headers.get('oai-authenticated-user-full-name-encoding')==='percent-encoded-utf-8'?decodeURIComponent(name):name;}catch{}
        return json({...session,name:display});
      }
      if(request.method!=='PUT')return json({error:'Method not allowed.'},405);
      if(!request.headers.get('content-type')?.startsWith('application/json')||
        request.headers.get('sec-fetch-site')==='cross-site'||
        (request.headers.get('origin')&&request.headers.get('origin')!==url.origin))return json({error:'Invalid request origin or format.'},403);
      if(Number(request.headers.get('content-length'))>9000000)return json({error:'The workspace payload is too large.'},413);
      const raw=await request.text();
      if(raw.length>9000000)return json({error:'The workspace payload is too large.'},413);
      let revision,data;
      try {
        ({revision,data}=JSON.parse(raw));
        if(!Number.isSafeInteger(revision)||revision<0)throw Error('Invalid workspace revision.');
        validate(data);
      } catch(error){return json({error:error.message},400);}
      if(!await writeLedger(env.DB,user,revision,data))return json({error:'Your ledger changed in another tab. It has been refreshed. Please review and retry.'},409);
      return json({data,revision:revision+1});
    } catch {
      return json({error:'Could not access workspace storage.'},500);
    }
  }};
}
