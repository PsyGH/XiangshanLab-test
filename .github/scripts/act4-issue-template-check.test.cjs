const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const check = require('./act4-issue-template-check.cjs');
const {BOT, botComment, makeHarness, fakeFetch} = require('./act4-test-helpers.cjs');

const DEFAULTS = {
  任务类型: '非特权测试',
  交付形式: '上游 PR（关联 PR 全部合并后完成）',
  'ACT4 范围': 'Zicfiss',
  '上游 Issue 链接': 'https://github.com/riscv/riscv-arch-test/issues/1234',
  上游准入状态: '维护者已同意',
  规范依据: 'RISC-V Privileged Spec v1.13 §3.1.6.4',
  问题描述与缺口: '缺少 sscsrctl 相关 bin',
  任务背景与目标: '补齐 Zicfiss 覆盖',
  交付清单: '- [ ] 上游 PR 链接',
  验证要求: '- EXTENSIONS=Zicfiss make sail spike',
  任务难度: '中',
  预估工时: '16',
  质押积分: '10',
  上游提交方式: '团队统一账号提交（贡献者署名）',
  '贡献者 Git 身份': 'Jane Developer <jane@example.com>',
  '协作者 Co-authored-by': '_No response_',
  'AI 使用声明': '使用 Claude Code 辅助生成，贡献者逐行复核',
  发布者确认: [
    '- [X] 上游 Issue 已获维护者同意，且本任务只对应一个上游 Issue',
    '- [X] 已阅读 CONTRIBUTING.md 与 AGENTS.md',
    '- [X] 知悉完成标准为关联的上游 PR 全部合并',
    '- [X] 知悉 DDL 只覆盖交付物完成',
    '- [X] 已确认贡献者具备 DCO 与提交签名条件',
    '- [X] 知悉积分按 40% / 60% 两阶段发放，第二阶段完成前不会发放剩余积分'
  ].join('\n')
};

function makeBody(overrides = {}) {
  const fields = {...DEFAULTS, ...overrides};
  return Object.entries(fields)
    .filter(([, value]) => value !== undefined)
    .map(([label, value]) => `### ${label}\n${value}`)
    .join('\n\n');
}

function fetcher(state = 'open', status = 200, headers = {}) {
  return fakeFetch({
    '/repos/riscv/riscv-arch-test/issues/1234': {
      status,
      headers,
      json: {state}
    }
  });
}

test('a valid ACT4 task passes template validation', async () => {
  const harness = makeHarness({body: makeBody(), author: 'xyz517'});
  await check({...harness, fetchImpl: fetcher()});
  assert.equal(harness.failures.length, 0);
  assert.match(harness.messages[0], /模板检测通过/);
});

test('non-allowlisted publishers are rejected', async () => {
  const harness = makeHarness({body: makeBody(), author: 'random-user'});
  await check({...harness, fetchImpl: fetcher()});
  assert.match(harness.failures.join('\n'), /不在.*维护者列表/);
  assert.match(harness.messages[0], /模板检测未通过/);
});

test('a valid upstream-issue task passes without an upstream issue or Git identity', async () => {
  const harness = makeHarness({
    body: makeBody({
      交付形式: '上游 Issue（提交 Issue，上游认可后完成）',
      '上游 Issue 链接': '_No response_',
      上游准入状态: '不适用（上游 Issue 任务）',
      '上游提交方式': '不适用（上游 Issue 任务）',
      '贡献者 Git 身份': '_No response_'
    }),
    author: 'xyz517'
  });
  let fetched = false;
  await check({
    ...harness,
    fetchImpl: async () => {
      fetched = true;
      throw new Error('should not fetch upstream');
    }
  });
  assert.equal(harness.failures.length, 0);
  assert.equal(fetched, false);
  assert.match(harness.messages[0], /模板检测通过/);
});

test('upstream-issue and PR tasks reject inconsistent readiness and submission modes', async () => {
  const nonPr = makeHarness({
    body: makeBody({
      交付形式: '上游 Issue（提交 Issue，上游认可后完成）',
      '上游准入状态': '维护者已同意'
    }),
    author: 'xyz517'
  });
  await check({...nonPr, fetchImpl: fetcher()});
  assert.match(nonPr.failures.join('\n'), /上游 Issue 任务的“上游准入状态”/);

  const pr = makeHarness({
    body: makeBody({'上游准入状态': '不适用（上游 Issue 任务）'}),
    author: 'xyz517'
  });
  await check({...pr, fetchImpl: fetcher()});
  assert.match(pr.failures.join('\n'), /上游 PR 类任务必须确认/);
});

test('unconfirmed upstream readiness is rejected', async () => {
  const harness = makeHarness({
    body: makeBody({上游准入状态: '尚未确认（不要开工）'}),
    author: 'xyz517'
  });
  await check({...harness, fetchImpl: fetcher()});
  assert.match(harness.failures.join('\n'), /上游准入状态/);
});

test('team submission requires a contributor identity', async () => {
  const harness = makeHarness({
    body: makeBody({'贡献者 Git 身份': ''}),
    author: 'xyz517'
  });
  await check({...harness, fetchImpl: fetcher()});
  assert.match(harness.failures.join('\n'), /贡献者 Git 身份/);
});

test('publisher confirmations must all be checked', async () => {
  const harness = makeHarness({
    body: makeBody({
      发布者确认: DEFAULTS.发布者确认.replace('- [X] 知悉 DDL 只覆盖交付物完成', '- [ ] 知悉 DDL 只覆盖交付物完成')
    }),
    author: 'xyz517'
  });
  await check({...harness, fetchImpl: fetcher()});
  assert.match(harness.failures.join('\n'), /还有 1 项未勾选/);
});

test('a missing upstream issue fails, while rate limits only warn', async () => {
  const missing = makeHarness({body: makeBody(), author: 'xyz517'});
  await check({...missing, fetchImpl: fetcher('open', 404)});
  assert.match(missing.failures.join('\n'), /不存在/);

  const limited = makeHarness({body: makeBody(), author: 'xyz517'});
  await check({
    ...limited,
    fetchImpl: fetcher('open', 403, {'x-ratelimit-remaining': '0'})
  });
  assert.equal(limited.failures.length, 0);
  assert.ok(limited.warnings.some(message => message.includes('无法核验')));
  assert.match(limited.messages[0], /模板检测通过/);
});

test('the form labels stay in sync with the validator', () => {
  const yaml = fs.readFileSync(
    path.join(__dirname, '..', 'ISSUE_TEMPLATE', 'act4_task.yml'),
    'utf8'
  );
  for (const label of Object.keys(DEFAULTS)) {
    assert.ok(yaml.includes(`label: ${label}`), `missing form label: ${label}`);
  }
  for (const option of [
    '非特权测试', '特权测试', '框架与工具', 'DUT 问题修复',
    '上游 PR（关联 PR 全部合并后完成）', '上游 Issue（提交 Issue，上游认可后完成）',
    '维护者已同意', '已标记 `status: ready-to-work`', '尚未确认（不要开工）',
    '不适用（上游 Issue 任务）',
    '团队统一账号提交（贡献者署名）', '贡献者本人账号提交'
  ]) {
    assert.ok(yaml.includes(`- ${option}`), `missing form option: ${option}`);
  }
  assert.ok(yaml.includes('title: "[ACT4 TASK] "'));
});

test('the template check comment is updated in place', async () => {
  const previous = botComment({id: 77, body: '<!-- act4-template-check -->\nold'});
  const harness = makeHarness({body: makeBody(), author: 'xyz517', comments: [previous]});
  await check({...harness, fetchImpl: fetcher()});
  assert.equal(harness.updates.length, 1);
  assert.equal(harness.messages.length, 0);
  assert.match(previous.body, /模板检测通过/);
});
