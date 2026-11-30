import test from 'node:test';
import assert from 'node:assert/strict';
import {sqlite} from '../local.mjs';
import {createWorker} from '../src/server.mjs';
import {empty} from '../src/ledger.mjs';

test('server rejects unsigned requests and isolates users across concurrent writes',async()=>{
  const DB=sqlite(), worker=createWorker({});
  const ledger=empty();
  ledger.accounts.push({id:'account',name:'Savings',type:'Savings',opening:10000,minimum:0,date:'2026-11-30'});
  const call=(owner,init={})=>worker.fetch(new Request('https://money.test/api/ledger',{...init,headers:{...init.headers,...(owner?{'oai-authenticated-user-id':owner}:{})}}),{DB});
  assert.equal((await call()).status,401);
  const put={method:'PUT',headers:{'content-type':'application/json'},body:JSON.stringify({revision:0,data:ledger})};
  const results=await Promise.all([call('alice',put),call('alice',put)]);
  assert.deepEqual(results.map(r=>r.status).sort(),[200,409]);
  assert.equal((await (await call('alice')).json()).data.accounts[0].opening,10000);
  assert.equal((await (await call('bob')).json()).data.accounts.length,0);
  const cross=await call('alice',{...put,headers:{...put.headers,origin:'https://example.test'}});
  assert.equal(cross.status,403);
  const wipe={...put,body:JSON.stringify({revision:1,data:empty()})};
  assert.equal((await call('alice',wipe)).status,200);
  assert.equal((await (await call('alice')).json()).data.accounts.length,0);
  DB.close();
});
