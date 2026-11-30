import {createHash,createHmac,timingSafeEqual} from 'node:crypto';
import {createServer} from 'node:http';
import {pathToFileURL} from 'node:url';
import {MongoClient} from 'mongodb';
import {collections,empty,validate} from './ledger.mjs';

const maxBodyBytes=9_000_000;
const sessionSeconds=12*60*60;
const owner='owner';
const json=(value,status=200,extra={})=>Response.json(value,{status,headers:{'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer',...extra}});
const digest=value=>createHash('sha256').update(value).digest();

export function createSessionToken(secret,expiresAt=Math.floor(Date.now()/1000)+sessionSeconds){
  const payload=Buffer.from(JSON.stringify({sub:owner,exp:expiresAt})).toString('base64url');
  const signature=createHmac('sha256',secret).update(payload).digest('base64url');
  return payload+'.'+signature;
}

export function isValidSessionToken(token,secret,now=Math.floor(Date.now()/1000)){
  if(typeof token!=='string')return false;
  const [payload,signature,...extra]=token.split('.');
  if(!payload||!signature||extra.length)return false;
  const expected=createHmac('sha256',secret).update(payload).digest();
  let actual;
  try{actual=Buffer.from(signature,'base64url');}catch{return false;}
  if(actual.length!==expected.length||!timingSafeEqual(actual,expected))return false;
  try{
    const data=JSON.parse(Buffer.from(payload,'base64url').toString('utf8'));
    return data.sub===owner&&Number.isSafeInteger(data.exp)&&data.exp>now;
  }catch{return false;}
}

async function readJson(request,limit=maxBodyBytes){
  const length=Number(request.headers.get('content-length')||0);
  if(length>limit)throw Object.assign(Error('The request payload is too large.'),{status:413});
  const reader=request.body?.getReader();
  if(!reader)return {};
  const chunks=[];
  let size=0;
  while(true){
    const {done,value}=await reader.read();
    if(done)break;
    size+=value.byteLength;
    if(size>limit){
      await reader.cancel();
      throw Object.assign(Error('The request payload is too large.'),{status:413});
    }
    chunks.push(value);
  }
  try{return JSON.parse(Buffer.concat(chunks).toString('utf8'));}
  catch{throw Object.assign(Error('Request body must be valid JSON.'),{status:400});}
}

export function createMongoWorker({db,client,username,password,sessionSecret,allowedOrigins}){
  const workspaces=db.collection('workspaces');
  const records=db.collection('records');
  const allowed=new Set(allowedOrigins);
  const sameSecret=(actual,expected)=>timingSafeEqual(digest(actual),digest(expected));

  function cors(request){
    const origin=request.headers.get('origin');
    if(origin&&!allowed.has(origin))return null;
    const headers={
      'Access-Control-Allow-Methods':'GET, POST, PUT, OPTIONS',
      'Access-Control-Allow-Headers':'Content-Type, Authorization',
      'Vary':'Origin',
    };
    if(origin)headers['Access-Control-Allow-Origin']=origin;
    return headers;
  }
  async function ensureWorkspace(){
    try{
      await workspaces.updateOne({_id:owner},{$setOnInsert:{revision:0,createdAt:new Date()}},{upsert:true});
    }catch(error){
      if(error.code!==11000)throw error;
    }
  }
  async function readLedger(){
    await ensureWorkspace();
    const session=client.startSession();
    try{
      let result;
      await session.withTransaction(async()=>{
        const workspace=await workspaces.findOne({_id:owner},{session});
        if(!workspace)throw Error('Workspace could not be initialized.');
        const rows=await records.find({owner},{session}).sort({collection:1,position:1}).toArray();
        const data=empty();
        for(const row of rows)if(Object.hasOwn(data,row.collection))data[row.collection].push(row.value);
        result={data,revision:workspace.revision};
      },{readConcern:{level:'snapshot'},readPreference:'primary'});
      return result;
    }finally{await session.endSession();}
  }
  async function writeLedger(revision,data){
    await ensureWorkspace();
    const session=client.startSession();
    let updated=false;
    try{
      await session.withTransaction(async()=>{
        const result=await workspaces.updateOne(
          {_id:owner,revision},
          {$inc:{revision:1},$set:{updatedAt:new Date()}},
          {session},
        );
        updated=result.matchedCount===1;
        if(!updated)return;
        await records.deleteMany({owner},{session});
        const rows=collections.flatMap(collection=>data[collection].map((value,position)=>({owner,collection,id:value.id,position,value})));
        if(rows.length)await records.insertMany(rows,{session,ordered:true});
      },{readConcern:{level:'snapshot'},writeConcern:{w:'majority'},readPreference:'primary'});
      return updated;
    }finally{await session.endSession();}
  }

  return {async fetch(request){
    const headers=cors(request);
    if(!headers)return json({error:'Invalid request origin.'},403);
    if(request.method==='OPTIONS')return new Response(null,{status:204,headers});
    const url=new URL(request.url);
    if(url.pathname==='/health'&&request.method==='GET'){
      await db.command({ping:1});
      return json({ok:true},200,headers);
    }
    if(url.pathname==='/api/login'){
      if(request.method!=='POST')return json({error:'Method not allowed.'},405,headers);
      if(!request.headers.get('content-type')?.startsWith('application/json'))return json({error:'Expected JSON.'},415,headers);
      const credentials=await readJson(request,8192);
      if(typeof credentials.username!=='string'||typeof credentials.password!=='string'||
        credentials.username.length>64||credentials.password.length>256||
        !sameSecret(credentials.username,username)||!sameSecret(credentials.password,password)){
        return json({error:'Invalid username or password.'},401,headers);
      }
      return json({token:createSessionToken(sessionSecret),expiresIn:sessionSeconds},200,headers);
    }
    if(url.pathname!=='/api/ledger')return json({error:'Page could not be found.'},404,headers);
    if(!['GET','PUT'].includes(request.method))return json({error:'Method not allowed.'},405,headers);
    const authorization=request.headers.get('authorization')||'';
    const token=authorization.match(/^Bearer ([A-Za-z0-9._-]+)$/)?.[1];
    if(!isValidSessionToken(token,sessionSecret))return json({error:'Sign in is required.'},401,headers);
    if(request.method==='GET')return json(await readLedger(),200,headers);
    if(!request.headers.get('content-type')?.startsWith('application/json'))return json({error:'Expected JSON.'},415,headers);
    const body=await readJson(request);
    const {revision,data}=body||{};
    if(!Number.isSafeInteger(revision)||revision<0)return json({error:'Invalid workspace revision.'},400,headers);
    try{validate(data);}
    catch(error){return json({error:error.message},400,headers);}
    const raw=JSON.stringify(data);
    if(Buffer.byteLength(raw)>maxBodyBytes)return json({error:'The workspace payload is too large.'},413,headers);
    if(!await writeLedger(revision,data))return json({error:'Your ledger changed in another tab. It has been refreshed. Please review and retry.'},409,headers);
    return json({data,revision:revision+1},200,headers);
  }};
}

async function start(){
  const uri=process.env.MONGODB_URI||'';
  const databaseName=process.env.MONGODB_DB||'moneyos';
  const username=process.env.MONEYOS_USERNAME||'';
  const password=process.env.MONEYOS_PASSWORD||'';
  const sessionSecret=process.env.MONEYOS_SESSION_SECRET||'';
  const allowedOrigins=(process.env.MONEYOS_ALLOWED_ORIGINS||'').split(',').map(value=>value.trim()).filter(Boolean);
  if(!uri)throw Error('Set MONGODB_URI to your Atlas connection string.');
  if(!/^[a-zA-Z0-9_.-]{1,64}$/.test(username)||password.length<16)throw Error('Set MONEYOS_USERNAME and a unique MONEYOS_PASSWORD of at least 16 characters.');
  if(sessionSecret.length<32)throw Error('Set MONEYOS_SESSION_SECRET to a random value of at least 32 characters.');
  if(!allowedOrigins.length||allowedOrigins.some(origin=>{try{const url=new URL(origin);return url.protocol!=='https:'||url.origin!==origin;}catch{return true;}}))throw Error('Set MONEYOS_ALLOWED_ORIGINS to exact HTTPS website origins, comma-separated.');
  const client=new MongoClient(uri);
  await client.connect();
  const db=client.db(databaseName);
  await Promise.all([
    db.collection('records').createIndex({owner:1,collection:1,position:1}),
    db.collection('records').createIndex({owner:1,collection:1,id:1},{unique:true}),
  ]);
  const worker=createMongoWorker({db,client,username,password,sessionSecret,allowedOrigins});
  const server=createServer(async(req,res)=>{
    try{
      const request=new Request(new URL(req.url,'http://localhost'),{
        method:req.method,
        headers:req.headers,
        ...(['GET','HEAD'].includes(req.method)?{}:{body:req,duplex:'half'}),
      });
      const response=await worker.fetch(request);
      res.writeHead(response.status,Object.fromEntries(response.headers));
      res.end(Buffer.from(await response.arrayBuffer()));
    }catch(error){
      console.error('MoneyOS API request failed:',error);
      if(!res.headersSent){res.writeHead(error.status||500,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify({error:error.status?error.message:'MoneyOS server error.'}));}
      else res.destroy(error);
    }
  });
  server.listen(Number(process.env.PORT)||3001,'0.0.0.0',()=>console.log('MoneyOS MongoDB API listening.'));
  const close=()=>server.close(async()=>{await client.close();});
  process.once('SIGTERM',close);
  process.once('SIGINT',close);
}

if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  start().catch(error=>{console.error(error.message);process.exitCode=1;});
}
