import test from 'node:test';
import assert from 'node:assert/strict';
import {expenseHistory,filterHistory,spendingGroups,totalSpent} from '../src/analysis.mjs';
import {empty,validate} from '../src/ledger.mjs';

test('history combines legacy expenses with new records and filters by account, month and purpose',()=>{
  const data=empty();
  data.accounts.push({id:'sbi',name:'SBI',opening:0,minimum:0,date:'2026-10-01'});
  data.entries.push({id:'legacy',type:'expense',amount:175,account:'sbi',category:'Groceries',date:'2026-10-03'});
  data.expenses.push(
    {id:'new',amount:225,account:'sbi',purpose:'groceries',merchant:'Market',date:'2026-11-02',method:'Manual'},
    {id:'cash',amount:300,purpose:'Transport',merchant:'Bus',date:'2026-11-01',method:'Manual'},
  );
  const rows=expenseHistory(validate(data));
  assert.deepEqual(rows.map(r=>r.id),['new','cash','legacy']);
  assert.equal(totalSpent(filterHistory(rows,{account:'sbi'})),400);
  assert.equal(totalSpent(filterHistory(rows,{month:'2026-11',query:'market'})),225);
  assert.equal(totalSpent(filterHistory(rows,{account:'@unassigned'})),300);
  assert.deepEqual(spendingGroups(rows,'purpose',name=>name),[{name:'groceries',amount:400},{name:'Transport',amount:300}]);
  assert.deepEqual(spendingGroups(rows,'account',id=>id||'Unassigned'),[{name:'sbi',amount:400},{name:'Unassigned',amount:300}]);
  data.expenses[0].account='missing';
  assert.throws(()=>validate(data),/existing payment account/);
});
