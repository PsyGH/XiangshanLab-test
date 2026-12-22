'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {syncProject} = require('./project.cjs');

const repo = {owner:'PsyGH',repo:'XiangshanLab-test'};
const task = {nodeId:'I_1',number:1,type:'Review',status:'active',due:Date.parse('2026-12-31T16:30:00Z')};
const page = (nodes,cursor)=>({nodes,pageInfo:{hasNextPage:!!cursor,endCursor:cursor}});
function fixture() {
  const repository = {id:'R',nameWithOwner:'PsyGH/XiangshanLab-test',visibility:'PRIVATE'};
  const viewer = {id:'U',login:'PsyGH'};
  const projects=[], cards=[], views=[], writes=[];
  const fields={};
  const github = {
    async graphql(query,{input,ids,after}) {
      const op=query.split('(')[0].split(' ')[1];
      if(query.startsWith('mutation')) writes.push(op);
      switch(op) {
      case 'FindProject': return {repository,viewer:{...viewer,projectsV2:after ? page(projects) : page([], 'projects')}};
      case 'CreateProject': {
        assert.equal(input.repositoryId,'R');assert.equal(input.ownerId,'U');
        const projectV2={title:input.title,id:'P',number:8,url:'https://github.com/users/PsyGH/projects/8',
          owner:{id:'U'},public:false,closed:false,repositories:{totalCount:1,nodes:[repository]}};
        projects.push(projectV2);return {createProjectV2:{projectV2}};
      }
      case 'ProjectFields': {
        if (/\bfield\s*\(/.test(query) && (!fields.progress || !fields.due)) throw new Error('NOT_FOUND: ProjectV2Field');
        const list = after ? page(Object.values(fields)) : page([{name:'Status',id:'builtin'}],'custom');
        return {node:{fields:list,views:{nodes:views},readme:projects[0].readme}};
      }
      case 'PublishGuide': {
        assert.deepEqual(Object.keys(input).sort(), ['projectId','readme']);
        assert.equal(input.projectId,projects[0].id);
        projects[0].readme=input.readme;
        return {updateProjectV2:{projectV2:{id:input.projectId}}};
      }
      case 'CreateField': {
        const key=input.dataType==='DATE'?'due':'progress';
        fields[key]={name:input.name,id:key,dataType:input.dataType,databaseId:77,options:input.singleSelectOptions?.map(o=>({...o,id:`option-${o.name}`}))};
        return {createProjectV2Field:{projectV2Field:fields[key]}};
      }
      case 'ProjectCards': return {node:{items:after ? page(cards) : page([], 'items')}};
      case 'CheckIssues': return {nodes:ids.map(id=>({id,number:Number(id.slice(2)),repository}))};
      case 'AddIssue': {
        const item={id:`card-${input.contentId}`,content:{id:input.contentId}};
        cards.push(item);return {addProjectV2ItemById:{item}};
      }
      case 'SetField':case 'ClearDate': {
        const card=cards.find(c=>c.id===input.itemId);
        card[input.fieldId]=input.fieldId==='progress'?{optionId:input.value.singleSelectOptionId}:input.value;
        return {};
      }
      default:assert.fail(`unexpected operation: ${op}`);
      }
    },
    async request(route,params){
      writes.push('CreateView');
      assert.match(route,/^POST .*projectsV2.*views$/);
      assert.equal(params.user_id,viewer.login);assert.equal(params.project_number,8);assert.equal(params.layout,'board');
      assert.deepEqual(params.vertical_group_by,[77]);
      views.push({name:params.name,number:2,layout:'BOARD_LAYOUT',verticalGroupByFields:{nodes:[{id:'progress'}]}});
      return {data:{number:2}};
    },
  };
  const sync=(items=[task])=>syncProject({github,repo,items});
  return {sync,github,viewer,repository,projects,cards,writes,views,fields};
}

test('同仓两项任务入板；北京时间跨年，分页重跑无写入，退领清除截止日', async ()=>{
  const f=fixture();
  const other={nodeId:'I_2',number:2,type:'Issue',status:'available'};
  const result=await f.sync([task,other]);
  assert.deepEqual(result,{url:`${f.projects[0].url}/views/2`,number:8});
  assert.equal(f.views.length,1);
  assert.equal(f.cards[0].due.date,'2027-01-01');
  assert.equal(f.cards[0].progress.optionId,'option-进行中');
  assert.equal(f.cards[1].progress.optionId,'option-待认领');
  f.writes.length=0;
  assert.deepEqual(await f.sync([task,other]),result);
  assert.deepEqual(f.writes,[]);
  await f.sync([{...task,status:'available',due:undefined}]);
  assert.deepEqual(f.writes,['SetField','ClearDate']);
  assert.equal(f.cards[0].due,undefined);
  assert.equal(f.cards.length,2);
});

test('首次初始化中断后复用已建项目，仅补齐缺失字段，遇到同名错误类型时停止',async ()=>{
  const f=fixture();
  await f.sync([]);
  delete f.fields.due;
  f.writes.length=0;
  await f.sync([]);
  assert.deepEqual(f.writes,['CreateField']);
  assert.equal(f.fields.due.dataType,'DATE');
  f.fields.due.dataType='TEXT';
  f.writes.length=0;
  await assert.rejects(f.sync(),/不兼容/);
  assert.deepEqual(f.writes,[]);
});

test('保留项目原说明，发布入口只添加一次，误拖卡片不能改变任务状态或截止日',async ()=>{
  const f=fixture();await f.sync();
  const project=f.projects[0],card=f.cards[0];
  project.readme='已有的项目说明';
  card.progress.optionId='option-已完成';card.due.date='2026-12-01';
  f.writes.length=0;
  await f.sync();await f.sync();
  assert.match(project.readme,/^已有的项目说明\n\n.*\/issues\/new\?template=review\.yml/);
  assert.deepEqual(f.writes,['SetField','SetField','PublishGuide']);
  assert.equal(card.progress.optionId,'option-进行中');
  assert.equal(card.due.date,'2027-01-01');
});

test('只在仓库也公开时同步公开看板，不改变可见性',async ()=>{
  const f=fixture();await f.sync();
  f.projects[0].public=true;
  f.writes.length=0;
  for(const visibility of ['PRIVATE','INTERNAL',undefined]) {
    f.repository.visibility=visibility;
    await assert.rejects(f.sync([{...task,status:'review'}]),/公开看板/);
  }
  assert.deepEqual(f.writes,[]);
  f.repository.visibility='PUBLIC';
  await f.sync([{...task,status:'review'}]);
  assert.deepEqual(f.writes,['SetField']);
  assert.equal(f.cards[0].progress.optionId,'option-待验收');
  assert.equal(f.projects[0].public,true);
});

test('禁止对其他仓库、非 owner 令牌、可见性不匹配或未独占关联的同名项目执行写入', async ()=>{
  const f=fixture();
  await assert.rejects(syncProject({github:f.github,repo:{...repo,repo:'other'},items:[]}),/仅允许/);
  f.viewer.login='other';await assert.rejects(f.sync(),/所有者/);assert.deepEqual(f.writes,[]);
  f.viewer.login=repo.owner;await f.sync();f.writes.length=0;
  const project=f.projects[0];
  for(const patch of [{public:true},{closed:true},{owner:{id:'other'}},{repositories:{totalCount:0,nodes:[]}},
    {repositories:{totalCount:2,nodes:[{id:'R'},{id:'other'}]}}]) {
    f.projects[0]={...project,...patch};await assert.rejects(f.sync(),/同名项目/);
  }
  f.projects[0]=project;f.projects.push(project);await assert.rejects(f.sync(),/多个同名/);
  assert.deepEqual(f.writes,[]);
});

test('错误的 Issue 引用不能入板，人工修改选项后不覆盖字段',async ()=>{
  const f=fixture();await f.sync();f.writes.length=0;
  await assert.rejects(f.sync([{...task,nodeId:'I_17'}]),/来源不匹配/);
  f.fields.progress.options.pop();await assert.rejects(f.sync(),/不兼容/);
  assert.deepEqual(f.writes,[]);
});

test('没有创建分栏视图的权限时仍完成卡片同步', async t=>{
  const f=fixture();const warning=t.mock.method(console,'warn',()=>{});
  f.github.request=async()=>{throw Object.assign(new Error('not allowed'),{status:403});};
  assert.equal((await f.sync()).number,8);assert.equal(f.cards.length,1);
  assert.match(warning.mock.calls[0].arguments[0],/403/);
});
