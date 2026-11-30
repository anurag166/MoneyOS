export const collections = ['accounts','purposes','entries','budgets','goals','bills','contacts','categories','imports','templates','audit','expenses'];
export const empty = () => Object.fromEntries(collections.map(key => [key, []]));
export const localDay = (date = new Date()) => new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(date);
export const shift = (day, n) => { const d = new Date(day+'T12:00:00Z'); d.setUTCDate(d.getUTCDate()+n); return d.toISOString().slice(0,10); };
export const monthOffset = (day, months) => {
  const d = new Date(day.slice(0,7)+'-01T12:00:00Z');
  d.setUTCMonth(d.getUTCMonth()+months);
  const end = new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+1,0)).getUTCDate();
  return d.toISOString().slice(0,8)+String(Math.min(end,Number(day.slice(8)))).padStart(2,'0');
};
export function paise(value) {
  const match = String(value).trim().replaceAll(',','').match(/^(-?)(\d{1,10})(?:\.(\d{1,2}))?$/);
  if (!match) throw Error('Enter an amount with up to two decimal places.');
  return (match[1] ? -1 : 1) * (Number(match[2])*100+Number((match[3]||'').padEnd(2,'0')));
}
export const types = {
  income:'Income', expense:'Expense', transfer:'Transfer', refund:'Refund', reimburse:'Reimbursement received',
  lend:'Money lent', borrow:'Loan received', repay:'Loan repayment', collect:'Money held for others',
  adjustment:'Balance adjustment', allocate:'Allocate to purpose', release:'Release allocation',
  reallocate:'Move between purposes', reimbursable:'Reimbursable expense', settle:'Return money held',
};
export const categories = ['Groceries','Food & dining','Transport','Shopping','Housing','Utilities','Health','Entertainment','Travel','Education','Income','Other'];
const inflows = ['income','refund','reimburse','borrow','collect','adjustment'];
const earmarks = ['allocate','release','reallocate'];
const validDate = v => typeof v === 'string' && /^\d{4}-\d\d-\d\d$/.test(v) && Number.isFinite(Date.parse(v)) && new Date(v).toISOString().slice(0,10)===v;
const liquid = a => !['Credit card','Investment'].includes(a.type);
const ownKey = (a,b) => JSON.stringify([a,b]);
const money = v => Number.isSafeInteger(v) && Math.abs(v)<=1000000000000;

export function derive(data, until = localDay(), validate = false) {
  const accounts = Object.fromEntries(data.accounts.map(a=>[a.id,a]));
  const purposes = Object.fromEntries(data.purposes.map(p=>[p.id,p]));
  const balance = Object.fromEntries(data.accounts.map(a=>[a.id,a.date<=until?a.opening:0]));
  const reserves = Object.create(null), held = Object.create(null), contacts = Object.create(null);
  const spent = Object.create(null), funding=Object.create(null), activity=[];
  const reserved = id => data.purposes.reduce((n,p)=>n+(reserves[ownKey(id,p.id)]||0),0);
  const heldIn = id => Object.entries(held).reduce((n,[key,v])=>n+(JSON.parse(key)[0]===id?v:0),0);
  const changeReserve=(account,purpose,delta)=>{
    if (!purpose || !purposes[purpose]) throw Error('Select a valid purpose wallet.');
    if (!liquid(accounts[account])) throw Error('Purpose allocations require a liquid account.');
    const key=ownKey(account,purpose);
    reserves[key]=(reserves[key]||0)+delta;
    if (validate && reserves[key]<0) throw Error('This purpose has insufficient funds in the selected account.');
  };
  const ordered=data.entries.map((e,i)=>({e,i})).filter(({e})=>e.date<=until).sort((a,b)=>a.e.date.localeCompare(b.e.date)||String(a.e.time||'').localeCompare(String(b.e.time||''))||a.i-b.i);
  for (const {e} of ordered) {
    const {account:a, to:b, purpose:p, amount:v, type:t}=e;
    if (!accounts[a] || accounts[a].date>e.date) throw Error('Choose an account open on the transaction date.');
    if (p && !purposes[p]) throw Error('Purpose wallet could not be found.');
    const contact=(e.person||'').trim();
    const counter=contacts[contact]??={receivable:0,debt:0};
    const key=ownKey(a,contact);
    const fee=e.fee||0;
    if (t==='transfer') {
      if (a===b || !accounts[b] || accounts[b].date>e.date) throw Error('Transfers require two distinct accounts open on that date.');
      balance[a]-=v+fee; balance[b]+=v;
      if (p) {changeReserve(a,p,-v);changeReserve(b,p,v);}
      if (e.ownership==='held') {
        held[key]=(held[key]||0)-v;
        const destination=ownKey(b,contact);
        held[destination]=(held[destination]||0)+v;
      }
      if(fee) activity.push({...e,type:'expense',category:'Transfer fees',purpose:'',amount:fee});
    } else if (earmarks.includes(t)) {
      changeReserve(a,p,t==='allocate'?v:-v);
      if (t==='reallocate') {
        if (p===e.target) throw Error('Select two different purpose wallets.');
        changeReserve(a,e.target,v);
        funding[e.target]=(funding[e.target]||0)+v;
      }
      if(t==='allocate') funding[p]=(funding[p]||0)+v;
    } else {
      balance[a]+=inflows.includes(t)?v:-v;
      if (t==='collect'||t==='settle') held[key]=(held[key]||0)+(t==='collect'?v:-v);
      if (t==='reimbursable'||t==='lend'||t==='reimburse') counter.receivable+=(t==='reimburse'?-v:v);
      if (t==='borrow'||t==='repay') counter.debt+=(t==='repay'?-v:v);
      if (p && (t==='expense'||t==='refund'||t==='income')) {
        changeReserve(a,p,t==='expense'?-v:v);
        if(t!=='income') spent[p]=(spent[p]||0)+(t==='expense'?v:-v);
        else funding[p]=(funding[p]||0)+v;
      }
      if(['income','expense','refund'].includes(t)) activity.push(e);
    }
    if(validate) {
      if (Object.values(held).some(n=>n<0) || counter.receivable<0 || counter.debt<0) throw Error('Settlement exceeds the outstanding balance for this person.');
      for (const id of [a,...(t==='transfer'?[b]:[])]) {
        const encumbered=heldIn(id)+reserved(id);
        if(encumbered && balance[id]<encumbered) throw Error('This would spend money already allocated or held for others.');
      }
    }
  }
  const sums=Object.fromEntries(data.purposes.map(p=>[p.id,data.accounts.reduce((n,a)=>n+(reserves[ownKey(a.id,p.id)]||0),0)]));
  const ownedHeld=Object.values(held).reduce((n,v)=>n+v,0);
  const receivable=Object.values(contacts).reduce((n,v)=>n+v.receivable,0);
  const debt=Object.values(contacts).reduce((n,v)=>n+v.debt,0);
  const total=Object.values(balance).reduce((n,v)=>n+v,0);
  const assets=Object.values(balance).reduce((n,v)=>n+Math.max(0,v),0)+receivable;
  const liabilities=Object.values(balance).reduce((n,v)=>n+Math.max(0,-v),0)+debt+ownedHeld;
  const allocated=Object.values(sums).reduce((n,v)=>n+v,0);
  const liquidTotal=data.accounts.filter(liquid).reduce((n,a)=>n+balance[a.id],0);
  const liquidHeld=data.accounts.filter(liquid).reduce((n,a)=>n+heldIn(a.id),0);
  const minimum=data.accounts.filter(a=>liquid(a)&&a.date<=until&&!a.archived).reduce((n,a)=>n+Math.max(0,(a.minimum||0)-reserved(a.id)),0);
  const paid=new Set(ordered.map(({e})=>e.billKey).filter(Boolean));
  const upcoming=validate?[]:data.bills.filter(b=>b.type==='expense')
    .flatMap(b=>occurrences(b,shift(until,30)).filter(date=>!paid.has(b.id+'@'+date)).map(date=>({...b,date})))
    .sort((a,b)=>a.date.localeCompare(b.date));
  const coverage={...reserves};
  const obligations=upcoming.reduce((n,b)=>{
    const k=ownKey(b.account,b.purpose);
    const covered=Math.min(b.amount,coverage[k]||0); coverage[k]=(coverage[k]||0)-covered;
    return n+b.amount-covered;
  },0);
  const archivedFree=data.accounts.filter(a=>a.archived&&liquid(a)).reduce((n,a)=>n+Math.max(0,balance[a.id]-reserved(a.id)-heldIn(a.id)),0);
  const unallocated=liquidTotal-liquidHeld-allocated;
  return {balance,reserves,sums,spent,funding,contacts,held,ownedHeld,liquidHeld,receivable,debt,total,assets,liabilities,allocated,liquidTotal,minimum,upcoming,obligations,archivedFree,unallocated,safe:Math.max(0,unallocated-minimum-obligations-archivedFree),net:assets-liabilities,activity,reserved,heldIn};
}
export function validate(data) {
  if(!data || typeof data!=='object') throw Error('Invalid backup or ledger.');
  for(const key of collections) {
    if(!Array.isArray(data[key]) || data[key].length>20000) throw Error('Invalid '+key+' collection.');
    const ids=new Set();
    for(const item of data[key]) {
      if(!item || typeof item.id!=='string' || !/^[\w-]{1,100}$/.test(item.id) || ids.has(item.id)) throw Error('Invalid or duplicate record ID.');
      ids.add(item.id);
    }
  }
  for(const a of data.accounts) if(!a.name?.trim()||!validDate(a.date)||!money(a.opening)||!money(a.minimum)||a.minimum<0) throw Error('Invalid account details.');
  const accountIds=new Set(data.accounts.map(a=>a.id));
  for(const e of data.expenses){
    if(e.account!==undefined&&e.account!==''&&!accountIds.has(e.account))throw Error('Choose an existing payment account.');
    if(!validDate(e.date)||!money(e.amount)||e.amount<=0||typeof e.purpose!=='string'||!e.purpose.trim()||e.purpose.length>100||typeof e.merchant!=='string'||e.merchant.length>120||!['UPI','Manual'].includes(e.method))throw Error('Invalid expense details.');
  }
  const billKeys=new Set(), fingerprints=new Set();
  const fields=['account','to','purpose','target','person','category','subcategory','method','notes','tags','time'];
  for(const e of data.entries) {
    if(fields.some(key=>e[key]!==undefined&&(typeof e[key]!=='string'||e[key].length>5000))) throw Error('Invalid transaction field.');
    if(e.receipt&&(typeof e.receipt.name!=='string'||typeof e.receipt.bytes!=='string'||e.receipt.bytes.length>666668||!/^[-A-Za-z0-9+/]*={0,2}$/.test(e.receipt.bytes))) throw Error('Invalid receipt.');
    if(e.billKey){if(typeof e.billKey!=='string'||billKeys.has(e.billKey))throw Error('Duplicate scheduled payment.');billKeys.add(e.billKey);}
    if(e.fingerprint){if(typeof e.fingerprint!=='string'||fingerprints.has(e.fingerprint))throw Error('Duplicate statement transaction.');fingerprints.add(e.fingerprint);}

    if(!Object.hasOwn(types,e.type)||!validDate(e.date)||!money(e.amount)||(!['adjustment'].includes(e.type)&&e.amount<=0)||!money(e.fee||0)||(e.fee||0)<0) throw Error('Invalid transaction amount, date or type.');
    if(['reimburse','reimbursable','lend','borrow','repay','collect','settle'].includes(e.type)&&!e.person?.trim()) throw Error('Enter a person or organisation.');
    if(e.ownership==='held'&&e.type==='transfer'&&!e.person?.trim()) throw Error('Select the owner of the funds.');
  }
  for(const key of ['purposes','budgets','goals','bills','contacts','categories']) for(const row of data[key]) {
    if(!row.name?.trim()) throw Error('Enter a name.');
    if(['purposes','goals'].includes(key)&&(!money(row.target)||row.target<0||(key==='goals'&&(!validDate(row.date)||!data.purposes.some(p=>p.id===row.purpose))))) throw Error('Invalid savings target, date or linked purpose.');
    if(['budgets','bills'].includes(key)&&(!money(row.amount)||row.amount<=0||!validDate(row.date))) throw Error('Enter a positive amount and valid date.');
    if(key==='bills'&&(!data.accounts.some(a=>a.id===row.account)||!['income','expense'].includes(row.type))) throw Error('A bill needs a valid account and transaction type.');
  }
  if(data.purposes.reduce((n,p)=>n+(p.rule||0),0)>10000 || data.purposes.some(p=>p.rule!==undefined&&(!Number.isInteger(p.rule)||p.rule<0))) throw Error('Income rules must total at most 100%.');
  for(const row of data.audit) {
    if(typeof row.label!=='string'||!Number.isFinite(Date.parse(row.date))||!Array.isArray(row.changes)||row.changes.some(c=>!collections.includes(c.key)||c.key==='audit'||typeof c.id!=='string'||!Number.isInteger(c.index)||c.previous!==null&&c.previous?.id!==c.id)) throw Error('Invalid audit history.');
  }
  derive(data,'9999-12-31',true);
  return data;
}
export function summarize(activity,start,end) {
  const rows=activity.filter(e=>e.date>=start&&e.date<=end);
  const income=rows.reduce((n,e)=>n+(e.type==='income'?e.amount:0),0);
  const expense=rows.reduce((n,e)=>n+(e.type==='expense'?e.amount:e.type==='refund'?-e.amount:0),0);
  return {income,expense,savings:income-expense,rows};
}
export function occurrences(bill, end) {
  const dates=[]; let date=bill.date;
  const interval=Math.max(1,Number(bill.interval)||1);
  for(let i=0;date<=end && i<1000;i++) {
    dates.push(date);
    if(bill.repeat==='Once') break;
    date=bill.repeat==='Monthly'?monthOffset(bill.date,(i+1)*interval):shift(date,interval*(bill.repeat==='Weekly'?7:1));
  }
  return dates;
}
export function budgetWindow(budget,day) {
  if(budget.period==='Custom') return [budget.date,budget.end||day];
  if(budget.period==='Daily') return [day,day];
  if(budget.period==='Weekly') {const offset=(new Date(day).getUTCDay()+6)%7; return [shift(day,-offset),shift(day,6-offset)];}
  return [day.slice(0,7)+'-01',shift(monthOffset(day.slice(0,7)+'-01',1),-1)];
}
