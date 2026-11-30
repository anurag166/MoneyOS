import test from 'node:test';
import assert from 'node:assert/strict';
import {derive,empty,paise,summarize,validate} from '../src/ledger.mjs';
import {demo} from '../src/demo.mjs';

const date='2026-11-30';
function setup(){
  const d=empty();
  d.accounts.push({id:'a',name:'Savings',type:'Savings',opening:2000000,minimum:100000,date:'2026-11-01'},{id:'b',name:'Credit card',type:'Credit card',opening:0,minimum:0,date:'2026-11-01'},{id:'c',name:'Cash',type:'Cash',opening:0,minimum:0,date:'2026-11-01'});
  d.purposes.push({id:'p',name:'Education',target:800000,protected:true});
  return d;
}
function post(d,type,amount,fields={}){
  d.entries.push({id:'t'+d.entries.length,type,amount,date,account:'a',...fields});
}
const position=d=>derive(validate(d),date);
test('integer paise honours Indian separators and rejects fractional paise',()=>{
  assert.equal(paise('1,25,000.09'),12500009);
  assert.equal(paise('-0.01'),-1);
  assert.throws(()=>paise('1.001'));
});
test('a transfer moves balances and only its fee is an expense',()=>{
  const d=setup();post(d,'transfer',200000,{to:'c',fee:200});
  const r=position(d);assert.equal(r.balance.a,1799800);assert.equal(r.balance.c,200000);
  assert.equal(summarize(r.activity,date,date).expense,200);
});
test('allocated money can move, can be spent, and cannot be over-allocated',()=>{
  const d=setup();post(d,'allocate',800000,{purpose:'p'});
  post(d,'transfer',100000,{purpose:'p',to:'c'});post(d,'expense',150000,{purpose:'p'});
  const r=position(d);assert.equal(r.sums.p,650000);assert.equal(r.spent.p,150000);assert.equal(r.balance.c,100000);
  post(d,'allocate',2000000,{purpose:'p'});assert.throws(()=>validate(d),/already allocated/);
});
test('held money is excluded from owned liquidity and cannot fund a personal expense',()=>{
  const d=setup();post(d,'collect',1000000,{person:'Event'});
  const r=position(d);assert.equal(r.ownedHeld,1000000);assert.equal(r.net,2000000);assert.equal(r.safe,1900000);
  post(d,'expense',2100000);assert.throws(()=>validate(d),/already allocated/);
});
test('credit card purchase is an expense and repayment reduces the liability',()=>{
  const d=setup();post(d,'expense',150000,{account:'b'});post(d,'transfer',100000,{to:'b'});
  const r=position(d);assert.equal(r.balance.b,-50000);assert.equal(r.liabilities,50000);
  assert.equal(summarize(r.activity,date,date).expense,150000);
});
test('partial reimbursements reduce receivables without generating income',()=>{
  const d=setup();post(d,'reimbursable',120000,{person:'Rahul'});post(d,'reimburse',40000,{person:'Rahul'});
  const r=position(d);assert.equal(r.receivable,80000);assert.equal(r.activity.length,0);
  post(d,'reimburse',80001,{person:'Rahul'});assert.throws(()=>validate(d),/outstanding/);
});
test('replaying past balances includes edits and deletions to older activity',()=>{
  const d=setup();post(d,'income',5000,{date:'2026-11-03'});post(d,'expense',10000,{date:'2026-11-17'});
  assert.equal(derive(d,'2026-11-16').balance.a,2005000);
  d.entries[0].amount=7000;assert.equal(derive(d,'2026-11-16').balance.a,2007000);
  d.entries.shift();assert.equal(position(d).balance.a,1990000);
});
test('duplicate statement items and bill confirmations are rejected',()=>{
  const d=setup();post(d,'income',200,{fingerprint:'statement:0'});post(d,'income',200,{fingerprint:'statement:0'});
  assert.throws(()=>validate(d),/Duplicate statement/);
  d.entries.forEach(e=>{delete e.fingerprint;e.billKey='bill@'+date;});
  assert.throws(()=>validate(d),/Duplicate scheduled/);
});
test('safe spending accounts for one-off bill coverage and consumes each reserve once',()=>{
  const d=setup();post(d,'allocate',100000,{purpose:'p'});
  d.bills.push({id:'rent',name:'Rent',date:'2026-12-01',type:'expense',account:'a',amount:150000,repeat:'Once',purpose:'p'});
  assert.equal(position(d).obligations,50000);
  post(d,'expense',100000,{purpose:'p',billKey:'rent@2026-12-01'});
  assert.equal(position(d).obligations,0);
});
test('a JSON backup round-trip preserves financial state',()=>{
  const d=demo(date);const backup=JSON.parse(JSON.stringify({version:1,data:d}));
  assert.equal(position(backup.data).net,position(d).net);
  assert.throws(()=>validate({...backup.data,entries:null}));
});
