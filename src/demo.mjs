import {empty,localDay,shift,monthOffset} from './ledger.mjs';
export function demo(day=localDay()) {
  const data=empty(), date=monthOffset(day,-5);
  data.accounts=[
    {id:'sbi',name:'SBI Savings',type:'Savings',bank:'State Bank of India',last:'4821',opening:9850000,minimum:300000,date,color:'#1b9a74'},
    {id:'hdfc',name:'HDFC Bank',type:'Savings',bank:'HDFC Bank',last:'6192',opening:3150000,minimum:500000,date,color:'#3a83bd'},
    {id:'cash',name:'Cash Wallet',type:'Cash',opening:780000,minimum:0,date,color:'#d6a755'},
    {id:'invest',name:'Investments',type:'Investment',opening:4100000,minimum:0,date,color:'#8577bb'},
  ];
  data.purposes=[
    {id:'emergency',name:'Emergency Fund',target:7500000,color:'#238d69',protected:true,priority:'High'},
    {id:'education',name:'Education',target:6000000,color:'#3eada1',priority:'High'},
    {id:'travel',name:'Travel',target:3000000,color:'#adc55e',priority:'Normal'},
    {id:'gifts',name:'Gifts & Donations',target:1200000,color:'#e1b167',priority:'Normal'},
  ];
  const entry=(id,type,amount,date,fields={})=>data.entries.push({id,type,amount,date,account:'sbi',...fields});
  const funding=[4200000,2000000,950000,450000];
  data.purposes.forEach((p,i)=>entry('allocate-'+i,'allocate',funding[i],date,{purpose:p.id, account:i===2?'hdfc':'sbi'}));
  const merchants=[['Groceries','BigBasket',3450],['Housing','Apartment rent',18500],['Food & dining','Swiggy',840],['Shopping','Amazon',5480],['Transport','Uber',720],['Utilities','Electricity bill',1940],['Food & dining','Blue Tokai',780],['Health','Apollo Pharmacy',1290]];
  let count=0;
  for(let m=3;m>=0;m--){
    const start=monthOffset(day.slice(0,7)+'-01',-m);
    const incomeDate=shift(start,Math.min(2,Number(day.slice(8))-1));
    entry('salary-'+m,'income',m===2?7150000:7800000,incomeDate,{person:'Salary',category:'Income'});
    merchants.forEach(([category,person,amount],i)=>{
      const when=shift(start,m?2+i*3:Math.floor((Number(day.slice(8))-1)*i/7));
      if(when<=day) entry('demo-'+count++,'expense',(amount+(m+1)*((i*71)%400))*100,when,{category,person,account:i===4?'cash':'sbi',method:i%3?'UPI':'Bank transfer'});
    });
  }
  entry('trip','reimbursable',125000,shift(day,-6),{person:'Rahul',category:'Travel'});
  entry('event-collection','collect',650000,shift(day,-4),{person:'Apartment event',account:'hdfc'});
  entry('reimbursement','reimburse',50000,shift(day,-2),{person:'Rahul'});
  data.goals=data.purposes.slice(0,3).map((p,i)=>({id:'goal-'+i,name:p.name,target:p.target,purpose:p.id,date:monthOffset(day,6+i),priority:p.priority}));
  data.bills=[
    {id:'rent',name:'Apartment rent',type:'expense',date:shift(day,4),amount:1850000,account:'sbi',repeat:'Monthly',interval:1,category:'Housing'},
    {id:'music',name:'Spotify',type:'expense',date:shift(day,11),amount:11900,account:'hdfc',repeat:'Monthly',interval:1,category:'Entertainment',subscription:true},
  ];
  data.budgets=[
    {id:'groceries-budget',name:'Groceries',scope:'Category',match:'Groceries',period:'Monthly',date:day,amount:850000},
    {id:'monthly-budget',name:'Monthly spending',scope:'Overall',period:'Monthly',date:day,amount:4800000},
  ];
  return data;
}
