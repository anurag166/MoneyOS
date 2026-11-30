import test from 'node:test';
import assert from 'node:assert/strict';
import {parseUPI,paymentLink} from '../src/upi.mjs';
import {empty,validate} from '../src/ledger.mjs';

test('open amount QR builds a UPI intent using integer paise',()=>{
  const qr=parseUPI('upi://pay?pa=shop@bank&pn=Corner%20Shop');
  const url=new URL(paymentLink(qr,1025));
  assert.equal(url.searchParams.get('am'),'10.25');
  assert.equal(url.searchParams.get('pa'),'shop@bank');
});
test('merchant payment reference and signature are preserved',()=>{
  const link='upi://pay?pa=shop@bank&pn=Corner%20Shop&am=50&tr=INV-01&sign=MQ%3D%3D';
  const qr=parseUPI(link);
  assert.equal(paymentLink(qr,5000),link);
  assert.throws(()=>paymentLink(qr,100),/merchant QR/);
});
test('web links, ambiguous recipients and foreign currency are rejected',()=>{
  for(const url of ['https://example.com','upi://pay?pa=shop@bank&pa=other@bank','upi://pay?pa=shop@bank&cu=USD']){
    assert.throws(()=>parseUPI(url));
  }
});
test('a saved expense needs a positive amount and purpose',()=>{
  const data=empty();
  data.expenses.push({id:'record',date:'2026-11-30',amount:2000,purpose:' ',merchant:'',method:'UPI'});
  assert.throws(()=>validate(data),/Invalid expense/);
  data.expenses[0].purpose='Lunch';
  assert.equal(validate(data).expenses[0].amount,2000);
});
