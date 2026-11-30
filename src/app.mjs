import {empty,localDay,monthOffset,paise} from './ledger.mjs';
import {parseUPI,paymentLink} from './upi.mjs';
import {expenseHistory,filterHistory,totalSpent,spendingGroups} from './analysis.mjs';
import {icons} from './icons.mjs';
import {apiBaseUrl} from './config.mjs';

const app=document.querySelector('#app'), modal=document.querySelector('#modal');
const date=localDay();
const todayMonth=date.slice(0,7);
const pendingKey='moneyos.upi.pending.v1';
const dates=new Intl.DateTimeFormat('en-IN',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'});
const months=new Intl.DateTimeFormat('en-IN',{month:'long',year:'numeric',timeZone:'UTC'});
const currency=new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR',minimumFractionDigits:0,maximumFractionDigits:2});
const fmt=n=>currency.format(n/100);
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const icon=name=>icons[name]||'';
const button=(label,action,graphic='',kind='',arg='')=>'<button type="button" class="button '+kind+'" data-action="'+action+'" data-id="'+esc(arg)+'" aria-label="'+esc(label)+'" title="'+esc(label)+'">'+icon(graphic)+(kind==='ghost'?'':esc(label))+'</button>';
const field=(label,name,value='',extra='')=>'<label class="field">'+label+'<input name="'+name+'" value="'+esc(value)+'" '+extra+'></label>';
const suggest='<datalist id="purposes"><option>Food &amp; drinks</option><option>Groceries</option><option>Transport</option><option>Shopping</option><option>Bills</option><option>Health</option><option>Other</option></datalist>';
const purpose=value=>field('Purpose','purpose',value,'required maxlength="100" list="purposes" placeholder="e.g. Lunch or groceries"')+suggest;
let state=empty(), revision=0, month=todayMonth, loading=true, failed='', saving=false, scanner=null, sequence=0, raf=0, currentQR=null, draft=null, noticeTimer;
let apiToken='';
try{apiToken=sessionStorage.getItem('moneyos.auth.token.v1')||'';}catch{}
let loginRequired=false;
try{draft=JSON.parse(sessionStorage.getItem(pendingKey));}catch{}
const savedExpenses=()=>state.expenses;
let accountFilter='', query='', allTime=false, analysisOpen=false;
const accountName=id=>{
  const a=state.accounts.find(a=>a.id===id);
  return a?a.name+(a.last?' · ••'+a.last:''):'Unassigned';
};
const options=(items,value)=>items.map(([key,label])=>'<option value="'+esc(key)+'" '+(key===value?'selected':'')+'>'+esc(label)+'</option>').join('');
const accountOptions=()=>state.accounts.map(a=>[a.id,accountName(a.id)]);
const accountField=value=>'<label class="field">Paid from<select name="account">'+options([['','Unassigned'],...accountOptions()],value)+'</select></label>';
const monthLabel=value=>months.format(new Date(value+'-01T12:00Z'));
function breakdown(groups,total){
  return groups.length?'<ol class="breakdown">'+groups.map(g=>'<li><div><span>'+esc(g.name)+'</span><strong>'+fmt(g.amount)+'</strong></div><meter min="0" max="'+total+'" value="'+g.amount+'" aria-label="'+esc(g.name)+' share of spending"></meter></li>').join('')+'</ol>':'<p class="muted">No spending in this period.</p>';
}
function analysis(history, expenses, total){
  const prior=monthOffset(month+'-01',-1).slice(0,7);
  const priorRows=filterHistory(history,{month:prior,account:accountFilter});
  const difference=total-totalSpent(priorRows);
  const compare=!allTime&&priorRows.length
    ?'<p class="compare">'+(difference===0?'Same spending as ':fmt(Math.abs(difference))+(difference>0?' more than ':' less than '))+monthLabel(prior)+'.</p>':'';
  return '<details class="insights" '+(analysisOpen?'open':'')+'><summary>Spending breakdown</summary>'+compare+'<div class="insight-grid"><div><h3>By purpose</h3>'+
    breakdown(spendingGroups(expenses,'purpose',name=>name||'Other'),total)+'</div><div><h3>By account</h3>'+
    breakdown(spendingGroups(expenses,'account',accountName),total)+'</div></div></details>';
}
function renderHistory(expenses){
  const list=app.querySelector('.list');
  list.innerHTML=loading?'<div class="empty">Loading expenses…</div>':expenses.length?expenses.map(expenseRow).join(''):
    '<div class="empty"><span class="tile">'+icon('receipt')+'</span><h3>No matching expenses</h3><p>'+(query||accountFilter?'Try a different search or account.':'Add an expense or scan a UPI QR to get started.')+'</p></div>';
}
function render(){
  const history=expenseHistory(state), filters={month:allTime?'':month,account:accountFilter};
  const expenses=filterHistory(history,filters), total=totalSpent(expenses);
  const label=allTime?'All time':monthLabel(month);
  app.innerHTML='<header class="bar"><div class="wrap"><div class="brand"><span class="mark">'+icon('wallet')+'</span>MoneyOS</div><div class="toolbar">'+(apiBaseUrl&&apiToken?button('Sign out','logout','log-out'):'')+button('Accounts','accounts','landmark')+'</div></div></header>'+
  '<main class="wrap"><div class="intro"><div><h1>My expenses</h1><p>See where your money went.</p></div><div class="toolbar">'+button('Scan UPI QR','scan','scan-line','primary')+button('Add expense','add','plus')+'</div></div>'+
  (failed?'<div class="banner"><p>'+esc(failed)+'</p>'+button(loginRequired?'Sign in':'Retry',loginRequired?'login':'retry')+'</div>':'')+
  (draft?'<div class="banner"><p><strong>Payment awaiting confirmation</strong><br><span class="muted">'+esc(draft.merchant)+' · '+fmt(draft.amount)+'</span></p>'+button('Review payment','review')+'</div>':'')+
  '<section class="summary" aria-label="Spending total"><p>Total spent · '+label+(accountFilter?' · '+esc(accountName(accountFilter)):'')+'</p><strong>'+(loading?'—':fmt(total))+'</strong><small>'+(loading?'Loading expenses…':expenses.length+' '+(expenses.length===1?'expense':'expenses'))+'</small></section>'+
  analysis(history,expenses,total)+
  '<section class="activity"><div class="history-head"><h2>Expense history</h2><div class="month">'+(allTime?'':button('Previous month','previous','chevron-left','ghost')+'<span>'+label+'</span>'+button('Next month','next','chevron-right','ghost'))+
  '<button type="button" class="button" data-action="allTime" aria-pressed="'+allTime+'">'+(allTime?'Show by month':'All time')+'</button></div></div>'+
  '<div class="history-filters"><label class="field">Account<select id="filter-account">'+options([['','All accounts'],['@unassigned','Unassigned'],...accountOptions()],accountFilter)+'</select></label>'+
  field('Search history','query',query,'type="search" id="history-query" placeholder="Purpose or merchant"')+'</div><div class="list"></div></section></main>';
  const next=app.querySelector('[data-action=next]');if(next)next.disabled=month===todayMonth;
  app.querySelector('.insights').addEventListener('toggle',event=>{analysisOpen=event.target.open;});
  renderHistory(filterHistory(expenses,{query}));
}
app.addEventListener('input',event=>{
  if(event.target.id!=='history-query')return;
  query=event.target.value;
  renderHistory(filterHistory(expenseHistory(state),{month:allTime?'':month,account:accountFilter,query}));
});
app.addEventListener('change',event=>{
  if(event.target.id==='filter-account'){accountFilter=event.target.value;render();}
});
function expenseRow(e){
  const meta=[e.merchant,accountName(e.account),dates.format(new Date(e.date+'T12:00Z')),e.method==='UPI'?'UPI':''].filter(Boolean).map(esc).join(' · ');
  return '<div class="record"><span class="tile">'+icon(e.method==='UPI'?'smartphone':'receipt')+'</span><div class="description"><strong>'+esc(e.purpose)+'</strong><small>'+meta+'</small></div><span class="amount">'+fmt(e.amount)+'</span>'+(e.legacy?'':button('Edit expense','edit','pencil','ghost',e.id))+'</div>';
}
function tell(message){
  const status=document.querySelector('#status');status.textContent=message;
  clearTimeout(noticeTimer);noticeTimer=setTimeout(()=>status.textContent='',3000);
}
async function load(){
  try{
    const response=await apiFetch('/api/ledger');
    if(response.status===401&&apiBaseUrl){clearToken();loginRequired=true;throw Error('Sign in to load your expenses.');}
    if(!response.ok)throw Error(response.status===401?'Sign in to load your expenses.':'Could not load expenses. Please try again.');
    const result=await response.json();
    state=result.data;revision=result.revision;failed='';loginRequired=false;
    if(draft&&savedExpenses().some(e=>e.id===draft.id))setDraft(null);
  }catch(error){failed=error.message;}
  finally{loading=false;render();}
}
function clearToken(){
  apiToken='';
  try{sessionStorage.removeItem('moneyos.auth.token.v1');}catch{}
}
function apiFetch(path,options={}){
  const headers=new Headers(options.headers||{});
  if(apiToken)headers.set('Authorization','Bearer '+apiToken);
  return fetch(apiBaseUrl+path,{...options,headers,cache:'no-store'});
}
function loginDialog(){
  show('Sign in to MoneyOS','Use the account credentials configured for your hosted service.',
    '<form data-form="login"><div class="fields">'+
    field('Username','username','','required autocomplete="username"')+
    field('Password','password','','type="password" required autocomplete="current-password"')+
    '</div>'+errorLine+actions(submit('Sign in'))+'</form>');
}
async function save(edit,collection='expenses'){
  if(saving)throw Error('A change is already being saved.');
  if(loading||failed)throw Error('Load your expense history before saving.');
  saving=true;
  try{
    for(let i=0;i<2;i++){
      const data=structuredClone(state);edit(data[collection]);
      const response=await apiFetch('/api/ledger',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({data,revision})});
      if(response.status===401&&apiBaseUrl){clearToken();loginRequired=true;render();throw Error('Your sign-in expired. Sign in again to continue.');}
      if(response.status===409){await load();if(failed)throw Error(failed);continue;}
      const result=await response.json();
      if(!response.ok)throw Error(result.error||'Could not save the expense. Try again.');
      state=result.data;revision=result.revision;return;
    }
    throw Error('Expenses changed in another tab. Please try again.');
  }finally{saving=false;}
}
function upsert(expenses, expense) {
  const i=expenses.findIndex(e=>e.id===expense.id);
  if(i===-1)expenses.push(expense);
  else expenses[i]=expense;
}
function show(heading,description,body){
  stopCamera();
  modal.innerHTML='<div class="sheet-head"><div><h2>'+heading+'</h2>'+(description?'<p>'+description+'</p>':'')+'</div>'+button('Close','close','x','ghost')+'</div>'+body;
  if(!modal.open)modal.showModal();
}
const errorLine='<p class="error" role="alert"></p>';
const actions=body=>'<div class="actions">'+body+'</div>';
const submit=label=>'<button type="submit" class="button primary">'+label+'</button>';
function manual(e){
  const item=e||{};
  show(e?'Edit expense':'Add expense','', '<form data-form="manual" data-id="'+esc(item.id)+'"><div class="fields">'+
    field('Amount (₹)','amount',item.amount?item.amount/100:'','required inputmode="decimal" placeholder="0.00"')+purpose(item.purpose)+
    accountField(item.account || (e?'':accountFilter))+field('Paid to (optional)','merchant',item.merchant,'maxlength="120" placeholder="Name or shop"')+
    field('Date','date',item.date||date,'type="date" max="'+date+'" required')+
    '</div>'+errorLine+actions((e?button('Delete expense','remove','trash-2','',item.id):button('Cancel','close'))+submit('Save expense'))+'</form>');
}
function accountsDialog(){
  const list=state.accounts.map(a=>'<div class="record"><span class="tile">'+icon('landmark')+'</span><strong class="description">'+esc(accountName(a.id))+'</strong>'+button('Edit account','editAccount','pencil','ghost',a.id)+'</div>').join('');
  show('Bank accounts','Choose a payment account when adding an expense or confirming a UPI payment.',
    (list?'<div class="list">'+list+'</div>':'<p class="notice">Add an account using a nickname. You can also record expenses as unassigned.</p>')+
    actions(button('Add bank account','newAccount','plus','primary')));
}
function accountForm(item){
  show(item?'Edit bank account':'Add bank account','', '<form data-form="account" data-id="'+esc(item?.id)+'"><div class="fields">'+
    field('Account nickname','name',item?.name,'required maxlength="80" placeholder="e.g. SBI Savings"')+
    field('Last four digits (optional)','last',item?.last,'inputmode="numeric" pattern="[0-9]{4}" maxlength="4"')+
    '</div>'+errorLine+actions(button('Back','accounts')+submit('Save account'))+'</form>');
}
function setDraft(value){
  if(value)sessionStorage.setItem(pendingKey,JSON.stringify(value));
  else sessionStorage.removeItem(pendingKey);
  draft=value;
}
function stopCamera(){
  sequence++;cancelAnimationFrame(raf);
  scanner?.getTracks().forEach(track=>track.stop());scanner=null;
}
function decodeImage(image,w,h){
  if(!w||!h)return null;
  const size=Math.min(1,1080/Math.max(w,h));
  const canvas=document.createElement('canvas');canvas.width=Math.round(w*size);canvas.height=Math.round(h*size);
  const context=canvas.getContext('2d',{willReadFrequently:true});
  context.drawImage(image,0,0,canvas.width,canvas.height);
  const pixels=context.getImageData(0,0,canvas.width,canvas.height);
  return window.jsQR(pixels.data,pixels.width,pixels.height,{inversionAttempts:'attemptBoth'})?.data;
}
function error(message){const el=modal.querySelector('.error');if(el)el.textContent=message;}
function acceptQR(raw){currentQR=parseUPI(raw);preparePayment(currentQR);}
function scan(){
  show('Scan a UPI QR','Use your camera or upload a photo of the QR code.',
    '<video class="preview" hidden playsinline muted></video><div class="scan-actions">'+button('Use camera','camera','camera')+
    '<label class="button">'+icon('image')+'Upload QR image<input class="visually-hidden" id="qr-file" type="file" accept="image/*"></label></div>'+
    '<form data-form="paste">'+field('Or paste a UPI payment link','link','','required placeholder="upi://pay?…"')+errorLine+actions(submit('Read UPI link'))+'</form>');
}
async function camera(){
  stopCamera();const ticket=sequence;
  if(!navigator.mediaDevices?.getUserMedia){error('Camera unavailable here. Upload a QR photo instead.');return;}
  try{
    const stream=await navigator.mediaDevices.getUserMedia({audio:false,video:{facingMode:{ideal:'environment'}}});
    if(ticket!==sequence){stream.getTracks().forEach(t=>t.stop());return;}
    scanner=stream;
    const video=modal.querySelector('video');video.hidden=false;video.srcObject=stream;await video.play();
    let last=0;
    function frame(time){
      if(ticket!==sequence)return;
      if(time-last>180&&video.readyState>=2){
        last=time;
        try{
          const raw=decodeImage(video,video.videoWidth,video.videoHeight);
          if(raw){stopCamera();acceptQR(raw);return;}
        }catch(e){stopCamera();error(e.message||'Could not read this QR code.');return;}
      }
      raf=requestAnimationFrame(frame);
    }
    error('');raf=requestAnimationFrame(frame);
  }catch{if(ticket===sequence){stopCamera();error('Camera access is unavailable. Upload a QR photo or paste the UPI link.');}}
}
async function upload(file){
  if(!file)return;
  stopCamera();const ticket=sequence;
  const video=modal.querySelector('video');if(video)video.hidden=true;
  try{
    if(file.size>15000000)throw Error('Choose an image under 15 MB.');
    const image=await createImageBitmap(file);
    if(ticket!==sequence){image.close();return;}
    let raw;
    try{raw=decodeImage(image,image.width,image.height);}finally{image.close();}
    if(!raw)throw Error('Could not find a QR code. Try a clearer, closer photo.');
    acceptQR(raw);
  }catch(e){if(ticket===sequence)error(e.message||'Could not read this image.');}
}
function preparePayment(qr){
  show('Review UPI payment','Check the recipient and tell MoneyOS what the payment is for.',
    '<form data-form="prepare"><div class="fields"><p class="notice"><strong>'+esc(qr.merchant)+'</strong><br>'+esc(qr.address)+'</p>'+
    field('Amount (₹)','amount',qr.amount?qr.amount/100:'','required inputmode="decimal" '+(qr.amount?'readonly':'placeholder="0.00"'))+
    purpose('')+accountField(accountFilter)+'</div>'+errorLine+actions(button('Scan another','scan')+submit('Continue'))+'</form>');
}
function launchView(expense,link){
  show('Open your UPI app','A compatible UPI app must be installed on this device.',
    '<p class="notice"><strong>'+fmt(expense.amount)+' · '+esc(expense.merchant)+'</strong><br>'+esc(expense.purpose)+'</p>'+
    '<p style="margin-top:12px">After paying, return here to confirm and save the expense.</p>'+errorLine+actions(button('Cancel','close')+
    '<a class="button primary" data-action="launch" href="'+esc(link)+'" target="_top">'+icon('smartphone')+'Open UPI app</a>'));
}
function review(){
  if(!draft)return;
  show('Did the payment go through?','Check the payment status in your UPI app before saving.',
    '<form data-form="confirm"><div class="fields"><p class="notice"><strong>'+esc(draft.merchant)+'</strong><br>'+esc(draft.upiId)+'</p>'+
    field('Amount actually paid (₹)','amount',draft.amount/100,'required inputmode="decimal"')+purpose(draft.purpose)+accountField(draft.account)+'</div>'+errorLine+
    actions(button('Discard draft','discard')+submit('Yes, save expense'))+'</form>');
}
function makeExpense(form,id,method='Manual'){
  const amount=paise(form.amount);
  if(amount<=0)throw Error('Enter an amount greater than zero.');
  const purpose=form.purpose.trim();
  if(!purpose)throw Error('Enter the purpose of this expense.');
  return {id,amount,purpose,merchant:(form.merchant||'').trim(),date:form.date||localDay(),method,account:form.account||''};
}
let readyPayment=null;
modal.addEventListener('close',()=>{if(!modal.open)stopCamera();});
window.addEventListener('pagehide',stopCamera);
modal.addEventListener('change',event=>{if(event.target.id==='qr-file')upload(event.target.files[0]);});
document.addEventListener('click',async event=>{
  const control=event.target.closest('[data-action]');if(!control)return;
  const {action,id}=control.dataset;
  try{
    if(action==='launch'){
      if(!readyPayment){event.preventDefault();return;}
      try{setDraft(readyPayment);}catch(e){event.preventDefault();throw Error('Could not save the pending payment in this tab.');}
      readyPayment=null;setTimeout(()=>{render();review();},0);return;
    }
    if(action==='close')modal.close();
    if(action==='retry')await load();
    if(action==='login')loginDialog();
    if(action==='logout'){clearToken();state=empty();revision=0;loading=false;failed='Sign in to load your expenses.';loginRequired=true;render();}
    if(action==='previous'||action==='next'){month=monthOffset(month+'-01',action==='next'?1:-1).slice(0,7);render();}
    if(action==='allTime'){allTime=!allTime;render();}
    if(action==='accounts')accountsDialog();
    if(action==='newAccount')accountForm();
    if(action==='editAccount')accountForm(state.accounts.find(a=>a.id===id));
    if(action==='add')manual();
    if(action==='edit')manual(savedExpenses().find(e=>e.id===id));
    if(action==='scan')draft?review():scan();
    if(action==='camera')await camera();
    if(action==='review')review();
    if(action==='discard'){setDraft(null);modal.close();render();tell('Draft discarded');}
    if(action==='remove')show('Delete this expense?','It will be removed from your expense history.',errorLine+actions(button('Cancel','edit','','',id)+button('Delete expense','confirmRemove','trash-2','',id)));
    if(action==='confirmRemove'){
      control.disabled=true;
      try{await save(rows=>{const i=rows.findIndex(e=>e.id===id);if(i>=0)rows.splice(i,1);});modal.close();render();tell('Expense deleted');}
      finally{control.disabled=false;}
    }
  }catch(e){error(e.message);}
});
modal.addEventListener('submit',async event=>{
  event.preventDefault();
  const form=event.target, values=Object.fromEntries(new FormData(form)), control=event.submitter;
  if(control)control.disabled=true;
  try{
    if(form.dataset.form==='login'){
      const response=await fetch(apiBaseUrl+'/api/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:values.username,password:values.password})});
      const result=await response.json();
      if(!response.ok)throw Error(result.error||'Sign-in failed.');
      apiToken=result.token;
      try{sessionStorage.setItem('moneyos.auth.token.v1',apiToken);}catch{throw Error('This browser cannot save your sign-in session.');}
      loginRequired=false;modal.close();await load();render();return;
    }
    if(form.dataset.form==='account'){
      const name=values.name.trim(), last=values.last.trim(), id=form.dataset.id||crypto.randomUUID();
      if(!name||name.length>80||last&&!/^\d{4}$/.test(last))throw Error('Enter a nickname and, optionally, four digits.');
      await save(accounts=>{
        const account=accounts.find(a=>a.id===id);
        const base=account||{id,type:'Savings',opening:0,minimum:0,date:localDay()};
        upsert(accounts,{...base,name,last});
      },'accounts');
      render();accountsDialog();tell('Account saved');return;
    }
    if(form.dataset.form==='paste'){acceptQR(values.link);return;}
    if(form.dataset.form==='prepare'){
      const expense=makeExpense({...values,merchant:currentQR.merchant},crypto.randomUUID(),'UPI');
      const link=paymentLink(currentQR,expense.amount);
      readyPayment={...expense,upiId:currentQR.address};
      launchView(readyPayment,link);return;
    }
    const confirm=form.dataset.form==='confirm', old=confirm?draft:savedExpenses().find(e=>e.id===form.dataset.id);
    const expense=makeExpense({...old,...values},old?.id||crypto.randomUUID(),old?.method||'Manual');
    await save(rows=>upsert(rows,expense));
    if(confirm)setDraft(null);
    modal.close();month=expense.date.slice(0,7);render();tell('Expense saved');
  }catch(e){error(e.message);}
  finally{if(control)control.disabled=false;}
});
render();load();
