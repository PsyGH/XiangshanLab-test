'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {run} = require('./run.cjs');
const {makeApi,record,parseForm} = require('./task.cjs');
const bot = {login:'github-actions[bot]',type:'Bot'};
const actor = login => ({login,type:'User'});
const now = Date.parse('2026-12-22T08:00:00Z');
const sha = '5e3c745b8fb490babcc964a83e594a90d0d41e29';
const head = 'a'.repeat(40);
const review = (login,body,state='APPROVED',commit_id=head) => ({user:actor(login),body,state,commit_id,submitted_at:'2026-12-22T09:00:00Z'});
const votes = [review('PsyGH','01: 通过\n03: 通过'), review('yoga416','02: 通过\n03: 通过')];

function checkReviewLabels(issue, status, ...extra) {
  assert.deepEqual(issue.labels.map(l=>l.name).sort(), ['act4/review-task', `act4/${status}`, ...extra].sort(),
    `任务 #${issue.number} 应仅保留 Review 类别、${status} 状态及无关标签`);
}

// In-memory GitHub REST double: the only persistent task data are issue comments.
async function pilot() {
  const store = new Map();
  const notes = new Map();
  const labels = [];
  let seq = 100, readme = '<!-- act4-demo-links -->\n---\n<!-- act4-demo-links -->';
  const context = {eventName:'push', repo:{owner:'PsyGH',repo:'XiangshanLab-test'},payload:{repository:{default_branch:'master'}}};
  const pr = {number:318,user:actor('student'),base:{ref:'master',repo:{full_name:'PsyGH/XiangshanLab-test'}},
    head:{sha:head},changed_files:3,state:'open',draft:false,body:`Refs #1\n${sha}`,merged:false};
  const files = ['01-rtl-analysis.md','02-test-description.md','03-review.md'].map(f=>({filename:`ACT4-Contribution/Review/2618/0/${f}`,additions:2,status:'added'}));
  const reviews = [];
  const wrap = data=>({data:structuredClone(data)});
  const get = a=>store.get(a.issue_number);
  function add(number,user,body) {
    const c = {id:seq++,user,body};
    notes.get(number).push(c);
    return c;
  }
  const github = {paginate:async (fn,args)=>structuredClone(await fn(args)),rest:{
    repos:{getContent:()=>wrap({sha:'README',content:Buffer.from(readme).toString('base64')}),
      createOrUpdateFileContents:({content})=>{readme=Buffer.from(content,'base64').toString();}},
    issues:{
      get:a=>wrap(get(a)), listForRepo:a=>[...store.values()].filter(i=>a.state==='all'||a.state===i.state),
      create:({title,body})=>{const number=store.size+1;const i={number,node_id:`I_${number}`,html_url:`https://github.com/PsyGH/XiangshanLab-test/issues/${number}`,user:bot,title,body,state:'open',labels:[],assignees:[]};store.set(number,i);notes.set(number,[]);return wrap(i);},
      update:a=>{for (const key of ['state','title','body']) if (a[key] !== undefined) get(a)[key]=a[key];return wrap(get(a));},
      listComments:a=>notes.get(a.issue_number),createComment:a=>wrap(add(a.issue_number,bot,a.body)),
      updateComment:a=>{const c=[...notes.values()].flat().find(c=>c.id===a.comment_id);c.body=a.body;return wrap(c);},
      listLabelsForRepo:()=>labels,createLabel:({name})=>labels.push({name}),
      addLabels:a=>{for(const name of a.labels){assert.ok(labels.some(l=>l.name===name));get(a).labels.push({name});}},
      removeLabel:a=>{get(a).labels=get(a).labels.filter(l=>l.name!==a.name);},
      addAssignees:a=>{get(a).assignees=a.assignees.map(actor);return wrap(get(a));},removeAssignees:a=>{get(a).assignees=[];},
    },
    pulls:{get:()=>wrap(pr),listFiles:()=>files,listReviews:()=>reviews},
  }};
  const dispatch = eventName=>run({github,context:{...context,eventName},core:{error:assert.fail,setFailed:assert.fail}});
  const deploy = ()=>dispatch('push');
  const sync = ()=>dispatch('schedule');
  await deploy();
  const process = (n=1,t=now)=>makeApi(github,context).process(n,t);
  const comment = (login,body,n=1)=>add(n,actor(login),body);
  const submit = async ()=>{comment('student','/assign');comment('PsyGH','/confirm');comment('student','/complete #318');return process();};
  const merge = ()=>Object.assign(pr,{state:'closed',merged:true,merged_at:'2026-12-22T10:00:00Z',merge_commit_sha:'b'.repeat(40)});
  return {process,deploy,sync,store,notes,comment,submit,pr,files,reviews,merge,issues:github.rest.issues,readme:()=>readme};
}

test('重复部署：两个范围，同一上游，任务号与 README 链接独立', async ()=>{
  const p = await pilot();await p.deploy();
  assert.equal(p.store.size,3);
  assert.match(p.readme(),/社区任务大厅.*issues\/3/);
  assert.match(p.store.get(3).body,/ACT4-1.*Review\/2618\/0\//);
  assert.match(p.readme(),/FMUL.S · #1.*issues\/1.*FADD.S · #2.*issues\/2/);
  for (const i of [p.store.get(1),p.store.get(2)]) {
    checkReviewLabels(i,'available');
    assert.equal(p.notes.get(i.number).length,1);
    assert.deepEqual(parseForm(i.body).errors,[]);
  }
});

test('定时同步修复误删的类别和冲突状态，保留普通标签及自定义 act4 标签', async ()=>{
  const p=await pilot();
  const extra=['documentation','act4/floating-point'];
  for (const name of extra) p.issues.createLabel({name});
  p.issues.removeLabel({issue_number:1,name:'act4/review-task'});
  p.issues.addLabels({issue_number:1,labels:['act4/active','act4/completed',...extra]});
  await p.sync();
  checkReviewLabels(p.store.get(1),'available',...extra);
  p.comment('student','/assign');
  await p.sync();
  checkReviewLabels(p.store.get(1),'pending',...extra);
  checkReviewLabels(p.store.get(2),'available');
});

test('删除仓库级类别和状态标签后，定时同步重建并恢复两张任务单', async ()=>{
  const p=await pilot();
  const names=['act4/review-task','act4/available'];
  const labels=p.issues.listLabelsForRepo();
  for (const name of names) {
    const index=labels.findIndex(l=>l.name===name);
    assert.notEqual(index,-1);
    labels.splice(index,1);
    for (const issue of p.store.values()) p.issues.removeLabel({issue_number:issue.number,name});
  }
  await p.sync();
  await p.sync();
  for (const name of names) assert.equal(labels.filter(l=>l.name===name).length,1);
  for (const issue of [p.store.get(1),p.store.get(2)]) checkReviewLabels(issue,'available');
  assert.deepEqual(p.store.get(3).labels,[]);
});

test('竞争认领、身份检查、退领与一次性到期提醒', async ()=>{
  const p=await pilot();
  p.comment('student','/assign');p.comment('other','/assign');p.comment('other','/confirm');
  const pending=await p.process();assert.equal(pending.claimant,'student');assert.equal(pending.status,'pending');
  checkReviewLabels(p.store.get(1),'pending');
  p.comment('PsyGH','/confirm');p.comment('other','/complete #318');
  const active=await p.process();assert.equal(active.status,'active');
  checkReviewLabels(p.store.get(1),'active');
  assert.equal(active.due,now+2*86400000);
  assert.equal((await p.process(1,now+86400000)).reminder,true);
  await p.process(1,now+7*86400000);
  assert.equal(p.notes.get(1).filter(c=>c.body.includes('24 小时内')).length,1);
  p.comment('student','/unclaim');assert.equal((await p.process()).status,'available');
  assert.deepEqual(p.store.get(1).assignees,[]);
  checkReviewLabels(p.store.get(1),'available');
});

test('交付、补充、复核、合并计分，重放不重复结算，不影响第二单', async ()=>{
  const p=await pilot();
  assert.equal((await p.submit()).status,'review');
  checkReviewLabels(p.store.get(1),'review');
  p.reviews.push(review('PsyGH','01: 补充 请附波形\n03: 通过','CHANGES_REQUESTED'),votes[1]);
  const change = await p.process();assert.equal(change.status,'changes');
  checkReviewLabels(p.store.get(1),'changes');
  assert.deepEqual(change.summary.items,['待补充','通过','通过']);
  p.reviews.push(votes[0]);assert.equal((await p.process()).status,'ready');
  p.pr.head.sha = 'd'.repeat(40);assert.equal((await p.process()).status,'review');
  p.reviews.push(...votes.map(v=>({...v,commit_id:p.pr.head.sha})));
  assert.equal((await p.process()).status,'ready');
  checkReviewLabels(p.store.get(1),'ready');
  p.merge();
  assert.equal((await p.process()).award.points,1);await p.process();
  checkReviewLabels(p.store.get(1),'completed');
  checkReviewLabels(p.store.get(2),'available');
  assert.equal(p.store.get(1).state,'closed');assert.equal(p.store.get(2).state,'open');
  assert.equal(p.notes.get(1).filter(c=>c.body.includes('记录号：task-1')).length,1);
  assert.equal(record(p.notes.get(2),2).state.status,'available');
});

test('未通过三项审核就合并，事后补票也不发分',async ()=>{
  const p=await pilot();await p.submit();p.merge();p.reviews.push(...votes);
  for(let i=0;i<2;i++) {const s=await p.process();assert.equal(s.award,undefined);assert.equal(s.status,'invalid');}
});

test('拒绝错误范围和缺失材料；关闭但未合并的 PR 可以重新交付',async ()=>{
  const p=await pilot();const missing=p.files.pop();assert.equal((await p.submit()).status,'active');
  p.files.push(missing);p.comment('student','/complete #318');assert.equal((await p.process()).status,'review');
  p.pr.state='closed';const state=await p.process();assert.equal(state.status,'active');assert.equal(state.pr,undefined);
  p.pr.state='open';p.comment('student','/complete #318');assert.equal((await p.process()).status,'review');
});

test('只受理团队发布的 Review 单，独立跟进单不走学生流程；伪造记录无效',async ()=>{
  const p=await pilot();const i=p.store.get(1);i.user=actor('other');
  await p.process();assert.equal(i.state,'closed');
  i.title='[ACT4 上游 Review] 跟进';i.user=actor('PsyGH');i.state='open';
  await p.sync();
  assert.deepEqual(i.labels,[{name:'act4/followup'}]);
  checkReviewLabels(p.store.get(2),'available');
  assert.equal(record([{user:actor('student'),body:p.notes.get(2)[0].body}],2).state.status,undefined);
  i.title='[ACT4 TASK] [PR] 编写测试';assert.equal(await p.process(),undefined);
});

test('非授权作者复制完整表单及演练标记也不能发布到大厅或 Project，授权作者可以发布',async ()=>{
  const p=await pilot(), original=p.store.get(1);
  const create=login=>{
    const {data:{number}}=p.issues.create({title:'[TASK] Review: 授权检查',body:original.body});
    const issue=p.store.get(number);
    issue.user=actor(login);
    return issue;
  };
  const denied=create('student'),allowed=create('xyz517');
  p.issues.addLabels({issue_number:denied.number,labels:['act4/review-task','act4/available']});
  p.comment('student','/assign',denied.number);
  const items=await p.sync();
  assert.equal(denied.state,'closed');assert.deepEqual(denied.labels,[]);
  assert.deepEqual(denied.assignees,[]);
  assert.ok(!items.some(i=>i.number===denied.number));
  assert.ok(!p.store.get(3).body.includes(`ACT4-${denied.number}]`));
  assert.equal(items.find(i=>i.number===allowed.number).status,'available');
  assert.ok(p.store.get(3).body.includes(`ACT4-${allowed.number}]`));
});

test('已认领的范围和分值不能被静默替换，表单还原后可继续',async ()=>{
  const p=await pilot();const i=p.store.get(1);i.user=actor('PsyGH');
  const body=i.body;p.comment('student','/assign');await p.process();
  i.body=body.replace('### 质押积分\n\n1','### 质押积分\n\n500');assert.equal((await p.process()).status,'invalid');
  i.body=body;p.comment('PsyGH','/confirm');assert.equal((await p.process()).status,'active');
  assert.ok(parseForm(body.replace(`### 评审版本\n\n${sha}`,'### 评审版本\n\nabc')).errors.length);
});


test('正式单只有作者能确认，机器人点名通知；周五下午的任务跨周末计时',async ()=>{
  const p=await pilot();const issue=p.store.get(1);issue.user=actor('yoga416');
  issue.body=issue.body.replace('### 预估工时\n\n16','### 预估工时\n\n3');
  p.comment('student','/assign');p.comment('PsyGH','/confirm');
  const pending=await p.process();assert.equal(pending.status,'pending');assert.equal(pending.due,undefined);
  assert.ok(p.notes.get(1).some(c=>c.body.includes('@yoga416，@student 请求认领')));
  p.comment('yoga416','/confirm');const s=await p.process(1,Date.parse('2026-12-25T16:00:00+08:00'));
  assert.equal(s.status,'active');assert.equal(s.due,Date.parse('2026-12-28T11:00:00+08:00'));
  assert.equal(issue.assignees[0].login,'student');
  assert.ok(p.notes.get(1).some(c=>c.body.includes('认领已确认')&&c.body.includes('2026-12-28 11:00')));
});

test('GitHub 拒绝指派或静默忽略申请，都不能启动计时',async ()=>{
  for(const code of [0,422]) {
    const p=await pilot();p.issues.addAssignees=()=>{if(code)throw Object.assign(new Error('unavailable'),{status:code});return {data:{assignees:[]}};};
    p.comment('student','/assign');p.comment('PsyGH','/confirm');
    const s=await p.process();assert.equal(s.status,'available');assert.equal(s.claimant,undefined);assert.equal(s.due,undefined);
    assert.ok(p.notes.get(1).some(c=>c.body.includes('尚未开始计时')));
  }
});

test('已有人负责的任务不会被覆盖；PR 类任务不进入 Review 流程',async ()=>{
  const p=await pilot();const i=p.store.get(1);i.assignees=[actor('other')];p.comment('student','/assign');
  assert.equal((await p.process()).claimant,undefined);assert.equal(i.assignees[0].login,'other');
  i.title='[TASK] PR: 增补测试';assert.equal(await p.process(),undefined);
});

test('发布时显示具体目录，0 号和 1 号独立，未拆分的任务不增加层级',async ()=>{
  const p=await pilot();
  assert.ok(p.notes.get(1)[0].body.includes('`ACT4-Contribution/Review/2618/0/`'));
  assert.ok(p.notes.get(2)[0].body.includes('`ACT4-Contribution/Review/2618/1/`'));
  const i=p.store.get(1);
  const change = n=>i.body.replace('### 子任务编号\n\n0',`### 子任务编号\n\n${n}`);
  for(const value of ['01','-1','../0','1.5','task-0']) assert.ok(parseForm(change(value)).errors.length);
  assert.ok(parseForm(i.body.replace('指定部分','整个 PR')).errors.length);
  i.body=change('_No response_').replace('指定部分','整个 PR');
  assert.equal((await p.process()).status,'available');
  assert.ok(p.notes.get(1)[0].body.includes('`ACT4-Contribution/Review/2618/`'));
  assert.equal((await p.submit()).status,'active');
  p.files.forEach(file=>file.filename=file.filename.replace('/2618/0/','/2618/'));
  p.comment('student','/complete #318');assert.equal((await p.process()).status,'review');
});


test('无上游链接的调研单只标类别，不会进入待认领 Review 清单', async ()=>{
  const p = await pilot();
  const task = p.store.get(1);
  Object.assign(task,{user:actor('PsyGH'),title:'[TASK] Issue: 调研一个处理器异常',body:'整理复现依据'});
  await p.sync();
  assert.deepEqual(task.labels,[{name:'act4/issue'}]);
  task.title='普通讨论';
  await p.sync();
  assert.deepEqual(task.labels,[]);
  checkReviewLabels(p.store.get(2),'available');
});


test('任务大厅随认领、退领及合并同步，重复同步不新建大厅，不丢失已完成项', async ()=>{
  const p=await pilot();
  const hall = p.store.get(3);
  p.comment('student','/assign');
  const items = await p.sync();
  assert.equal(items.length,2);
  assert.match(hall.body,/ACT4-1.*待确认.*student/);
  assert.match(hall.body,/ACT4-2.*Review\/2618\/1/);
  p.comment('PsyGH','/confirm');
  await p.sync();
  assert.match(hall.body,/ACT4-1.*进行中.*student/);
  p.comment('student','/unclaim');
  await p.sync();
  assert.doesNotMatch(hall.body,/student/);
  await p.submit(); p.reviews.push(...votes); await p.sync();
  assert.match(hall.body,/ACT4-1.*待合并.*PR 318/);
  p.merge(); await p.sync(); await p.sync();
  assert.match(hall.body,/ACT4-1.*已完成.*PR 318/);
  assert.equal(p.store.size,3);
});
