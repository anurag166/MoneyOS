import test from 'node:test';
import assert from 'node:assert/strict';
import {createMongoWorker,createSessionToken,isValidSessionToken} from '../src/mongo-server.mjs';
import {empty} from '../src/ledger.mjs';

function fakeMongo(){
  const workspaces=new Map(), records=[];
  const clone=value=>structuredClone(value);
  const workspaceCollection={
    async updateOne(filter,update,{upsert}={}){
      const current=workspaces.get(filter._id);
      if(current){
        if(filter.revision!==undefined&&current.revision!==filter.revision)return {matchedCount:0};
        if(update.$inc)for(const [key,value] of Object.entries(update.$inc))current[key]+=value;
        if(update.$set)Object.assign(current,clone(update.$set));
        return {matchedCount:1};
      }
      if(upsert){workspaces.set(filter._id,{_id:filter._id,...clone(update.$setOnInsert)});return {matchedCount:0,upsertedCount:1};}
      return {matchedCount:0};
    },
    async findOne(filter){return clone(workspaces.get(filter._id)||null);},
  };
  const recordCollection={
    find(filter){
      let rows=records.filter(row=>row.owner===filter.owner);
      const cursor={
        sort(spec){rows=rows.sort((a,b)=>a.collection.localeCompare(b.collection)||a.position-b.position);return cursor;},
        async toArray(){return clone(rows);},
      };
      return cursor;
    },
    async deleteMany(filter){
      for(let i=records.length-1;i>=0;i--)if(records[i].owner===filter.owner)records.splice(i,1);
    },
    async insertMany(rows){records.push(...clone(rows));},
  };
  const db={
    collection(name){return name==='workspaces'?workspaceCollection:recordCollection;},
    async command(){return {ok:1};},
  };
  const client={startSession:()=>({withTransaction:callback=>callback(),endSession:async()=>{}})};
  return {db,client};
}

test('Mongo API requires sign-in and keeps revisioned ledger writes isolated',async()=>{
  const {db,client}=fakeMongo();
  const worker=createMongoWorker({db,client,username:'owner',password:'a-very-long-password',sessionSecret:'x'.repeat(32),allowedOrigins:['https://moneyos.vercel.app']});
  const call=(path,init={})=>worker.fetch(new Request('https://api.onrender.com'+path,{...init,headers:{origin:'https://moneyos.vercel.app',...init.headers}}));
  assert.equal((await call('/api/ledger')).status,401);
  assert.equal((await call('/api/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({username:'owner',password:'wrong-password'})})).status,401);
  const login=await call('/api/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({username:'owner',password:'a-very-long-password'})});
  assert.equal(login.status,200);
  const {token}=await login.json();
  const auth={'authorization':'Bearer '+token};
  const read=await call('/api/ledger',{headers:auth});
  assert.equal(read.status,200);
  assert.equal((await read.json()).revision,0);
  const data=empty();
  data.expenses.push({id:'expense-1',amount:1500,purpose:'Lunch',merchant:'Cafe',date:'2026-11-30',method:'Manual',account:''});
  const put=body=>call('/api/ledger',{method:'PUT',headers:{...auth,'content-type':'application/json'},body:JSON.stringify(body)});
  assert.equal((await put({revision:0,data})).status,200);
  assert.equal((await put({revision:0,data})).status,409);
  const saved=await (await call('/api/ledger',{headers:auth})).json();
  assert.equal(saved.revision,1);
  assert.deepEqual(saved.data.expenses,data.expenses);
  assert.equal((await worker.fetch(new Request('https://api.onrender.com/api/ledger',{headers:{...auth,origin:'https://untrusted.example'}}))).status,403);
});

test('Mongo session tokens are signed and expire',()=>{
  const now=1_800_000_000;
  const token=createSessionToken('x'.repeat(32),now+60);
  assert.equal(isValidSessionToken(token,'x'.repeat(32),now),true);
  assert.equal(isValidSessionToken(token,'x'.repeat(32),now+60),false);
  assert.equal(isValidSessionToken(token,'y'.repeat(32),now),false);
});
