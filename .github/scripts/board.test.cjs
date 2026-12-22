'use strict';

const {test} = require('node:test');
const assert = require('node:assert/strict');
const {syncBoard} = require('./board.cjs');

const repo = {owner:'PsyGH', repo:'XiangshanLab-test'};
const first = {number:1, type:'Review', title:'FMUL.S 两条用例', status:'available', hours:16,
  dir:'ACT4-Contribution/Review/2618/0/'};
const second = {number:12, type:'Issue', title:'反例分析', status:'changes', claimant:'Student',
  due:Date.parse('2026-12-22T17:20:00Z'), pr:18};
function fixture() {
  const all = [], writes = [];
  const issues = {
    listForRepo() { assert.fail('expected pagination'); },
    async create({owner, repo:name, title, body}) {
      assert.deepEqual({owner, repo:name}, repo);
      const number = 100 + all.length;
      const data = {number, title, body, user:{login:'github-actions[bot]'}, state:'open',
        html_url:`https://github.com/${owner}/${name}/issues/${number}`};
      all.push(data);
      writes.push(['create',number]);
      return {data};
    },
    async update({issue_number, title, body, state}) {
      const data = all.find(i => i.number === issue_number);
      writes.push(['update', issue_number]);
      return {data:Object.assign(data, {title, body, state})};
    },
  };
  const github = {rest:{issues}, async paginate(endpoint, params) {
    assert.equal(endpoint, issues.listForRepo);
    assert.deepEqual(params, {...repo, state:'all', per_page:100});
    return structuredClone(all);
  }};
  return {all, writes, sync:items => syncBoard({github,repo,items})};
}

test('只在试点仓库创建大厅；同一批任务变换顺序不会导致重复更新', async () => {
  assert.equal(await syncBoard({github:{}, repo:{...repo,owner:'other'}, items:[]}), null);
  const {all, writes, sync} = fixture();
  const board = await sync([first, second]);
  assert.deepEqual(board, {number:100,html_url:all[0].html_url});
  assert.equal(all[0].title, '[ACT4] 社区任务大厅');
  assert.deepEqual(await sync([second, first]), board);
  assert.deepEqual(writes, [['create',100]]);
  const {body} = all[0];
  assert.match(body, /ACT4-1\].+Review<br>FMUL.S 两条用例.+16 小时.+Review\/2618\/0\//);
  assert.match(body, /ACT4-12\].+Issue<br>反例分析.+待补充.+Student.+2026-12-23<br>01:20.+PR 18/);
  assert.match(body, /assignee%3A%40me/);
  assert.doesNotMatch(body, /@|https:\/\/github\.com\/PsyGH\/XiangshanLab-test\/(?:issues|pull)\/\d/);
});

test('复用关闭的机器人大厅并排除大厅自身；不能接管同名普通 Issue、PR 或转贴的标记', async () => {
  const {all, writes, sync} = fixture();
  await sync([]);
  const genuine = all[0];
  all.unshift({...genuine,number:11,user:{login:'human'}}, {...genuine,number:12,pull_request:{}},
    {...genuine,number:13,body:'转贴\n' + genuine.body});
  genuine.state = 'closed';
  const result = await sync([first, {...second,number:100}]);
  assert.equal(result.number, 100);
  assert.equal(genuine.state, 'open');
  assert.doesNotMatch(genuine.body, /ACT4-100/);
  assert.deepEqual(writes, [['create',100],['update',100]]);
  await sync([{...first,status:'completed'}]);
  assert.match(genuine.body, /暂时没有可认领的任务/);
  assert.match(genuine.body, /<details>[^]*ACT4-1[^]*已完成[^]*<\/details>/);
});

test('标题不能注入表格行、用户提及、外链或 HTML，合法任务编号仍可点击', async () => {
  const {all, sync} = fixture();
  await sync([{...first,title:'@team | #8 \n GH-9 <b>[点](https://spam)'}]);
  const row = all[0].body.split('\n').find(line => line.includes('[ACT4-1]'));
  assert.equal(row.split('|').length, 5);
  assert.match(row, /redirect\.github\.com\/PsyGH\/XiangshanLab-test\/issues\/1/);
  assert.doesNotMatch(row, /@team|#8 |GH-9|<b>|\[点\]|https:\/\/spam/);
});

test('大量归档任务不会挤掉新任务或超过 Issue 正文上限', async () => {
  const {all, sync} = fixture();
  await sync([first, ...Array.from({length:1000}, (_,i) => ({...second,number:i+201,status:'completed'}))]);
  assert.ok(all[0].body.length < 65536);
  assert.match(all[0].body, /\*\*1000\*\*/);
  assert.match(all[0].body, /\[ACT4-1\]/);
  assert.match(all[0].body, /另有 \d+ 项/);
});
