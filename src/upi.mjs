import {paise} from './ledger.mjs';

export function parseUPI(raw) {
  const text=String(raw).trim();
  if(text.length>3000||!/^upi:\/\/pay\?/i.test(text)) throw Error('This QR does not contain a UPI payment link.');
  const url=new URL(text);
  const input=url.searchParams;
  const address=input.get('pa')?.trim()||'';
  if(url.hash||input.getAll('pa').length!==1||!/^[\w.+-]{1,100}@[\w.-]{1,50}$/.test(address)) throw Error('This QR has an invalid UPI ID.');
  if(input.getAll('am').length>1||input.getAll('cu').length>1) throw Error('This UPI QR has conflicting payment details.');
  if(input.get('cu')&&input.get('cu').toUpperCase()!=='INR') throw Error('This QR does not request payment in INR.');
  const amount=input.get('am') ? paise(input.get('am')) : 0;
  if(amount<0) throw Error('This QR has an invalid payment amount.');
  const merchant=(input.get('pn')||address).trim().slice(0,120);
  const params=new URLSearchParams({pa:address,pn:merchant,cu:'INR'});
  for(const key of ['mc','tid','tr','tn','mode','orgid','mid','msid','mtid','qrMedium','mam','sign','url']){
    if(input.get(key))params.set(key,input.get(key));
  }
  // Preserve the original merchant payload for fixed-amount and signed codes.
  return {address,merchant,amount,link:text,params:params.toString(),signed:input.has('sign')};
}

export function paymentLink(qr, amount) {
  if(!Number.isSafeInteger(amount)||amount<=0||amount>1000000000000) throw Error('Enter a valid payment amount.');
  if(qr.amount){
    if(qr.amount!==amount)throw Error('Use the amount set by the merchant QR.');
    return qr.link;
  }
  if(qr.signed)return qr.link;
  const params=new URLSearchParams(qr.params);
  params.set('am',(amount/100).toFixed(2));
  return 'upi://pay?'+params.toString();
}
