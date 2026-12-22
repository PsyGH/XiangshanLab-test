'use strict';

const {test} = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const path = require('node:path');
const {ensureDemo, isDemo} = require('./demo.cjs');

const repo = {owner: 'PsyGH', repo: 'XiangshanLab-test'};
function sandbox(records = []) {
  const issues = {
    listForRepo() { assert.fail('请通过 paginate 读取全部任务'); },
    async create({owner, repo: name, title, body, labels}) {
      assert.deepEqual({owner, repo: name}, repo);
      assert.equal(labels, undefined);
      const data = {number: records.length + 1, state: 'open', title, body, user: {login: 'github-actions[bot]'}};
      records.push(data);
      return {data};
    },
  };
  const github = {
    rest: {issues},
    async paginate(endpoint, params) {
      assert.equal(endpoint, issues.listForRepo);
      assert.equal(params.state, 'all');
      assert.equal(params.owner, repo.owner);
      assert.equal(params.repo, repo.repo);
      return records.slice();
    },
  };
  return {github, context: {repo}};
}

test('只在指定测试仓库发布，不读取或修改其他仓库', async () => {
  for (const other of [{...repo, owner: 'fork'}, {...repo, repo: 'XiangShanLab'}]) {
    assert.deepEqual(await ensureDemo({github: {}, context: {repo: other}}), []);
  }
});

test('两张演练单符合任务表单，引用相同合并快照的不同测试范围', async () => {
  const tasks = await ensureDemo(sandbox());
  const form = readFileSync(path.join(__dirname, '../ISSUE_TEMPLATE/review.yml'), 'utf8');
  const headings = [...form.matchAll(/^\s+label: (.+)$/gm)].map(match => match[1]);
  assert.equal(tasks.length, 2);
  for (const [i, op] of ['fmul', 'fadd'].entries()) {
    const issue = tasks[i];
    assert.equal(isDemo(issue), true);
    assert.match(issue.title, /^\[TASK\] Review: 演练/);
    assert.deepEqual([...issue.body.matchAll(/^### (.+)$/gm)].map(match => match[1]), headings);
    assert.match(issue.body, /https:\/\/github.com\/riscv\/riscv-arch-test\/pull\/2618\n/);
    assert.ok(issue.body.includes(`5e3c745b8fb490babcc964a83e594a90d0d41e29/tests/rv64i/D/D-${op}.s-00.S#L33-L57`));
    assert.ok(issue.body.includes('8a5fb0f3cdacde19c4d0f3ece6205d999719fe50'));
    assert.match(issue.body, /未实测/);
    assert.doesNotMatch(issue.body, /@/);
  }
});

test('重复启动不重开已关闭演练单，部分成功后只补缺失项', async () => {
  const records = [];
  const client = sandbox(records);
  const [first, second] = await ensureDemo(client);
  first.state = 'closed';
  first.title = '已验收';
  assert.deepEqual(await ensureDemo(client), [first, second]);
  assert.equal(records.length, 2);
  assert.equal(first.state, 'closed');
  records.pop();
  const next = await ensureDemo(client);
  assert.equal(next[0], first);
  assert.equal(next[1].body, second.body);
  assert.equal(records.length, 2);
});

test('复制演练标记的个人 Issue、PR 和普通机器人 Issue 均不冒充演练单', async () => {
  const [sample] = await ensureDemo(sandbox());
  const records = [
    {...sample, user: {login: 'student'}}, {...sample, pull_request: {url: 'example'}},
    {...sample, body: '仅标题相同'},
  ];
  for (const issue of records) assert.equal(isDemo(issue), false);
  const result = await ensureDemo(sandbox(records));
  assert.deepEqual(result.map(issue => issue.number), [4, 5]);
});

test('旧版演练单原位更新，已有认领申请的单据保持原样', async ()=>{
  const records=[];
  const client=sandbox(records);
  await ensureDemo(client);
  for(const issue of records) {
    issue.title='[ACT4 TASK] [Review] 演练';issue.assignees=[];issue.labels=[{name:'act4/available'}];
    issue.comments=issue.number;issue.body=issue.body.replace(/### 子任务编号\n\n\d+\n\n/,'').replace('### 预估工时','### 期限（天）');
  }
  client.github.rest.issues.update=({issue_number,body,title})=>{
    assert.equal(issue_number,1);
    return {data:Object.assign(records[0],{title,body})};
  };
  const [one,two]=await ensureDemo(client);
  assert.match(one.body,/### 预估工时/);assert.match(two.body,/### 期限（天）/);
  assert.equal(records.length,2);
});
