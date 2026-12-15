const test = require('node:test');
const assert = require('node:assert/strict');
const review = require('./act4-task-review.cjs');
const sync = require('./act4-upstream-sync.cjs');
const deadline = require('./act4-task-deadline.cjs');
const common = require('./act4-task-common.cjs');
const {comment, botComment, makeHarness, fakeFetch} = require('./act4-test-helpers.cjs');

const CHECKED_BODY = [
  '### 交付清单',
  '',
  '- [x] 上游 PR 链接',
  '- [x] tests/ 与 coverpoints/',
  '',
  '### 质押积分',
  '',
  '10',
  ''
].join('\n');

const NON_PR_BODY = [
  '### 交付形式',
  '',
  '上游 Issue（提交 Issue，上游认可后完成）',
  '',
  CHECKED_BODY
].join('\n');

const CLAIM = botComment({
  id: 1,
  body: deadline.claimMarker(deadline.makeClaim({
    claimant: 'alice',
    state: 'confirmed',
    mode: 'comment',
    hours: 8,
    start: '2026-12-15T08:00:00.000Z',
    requestedAt: '2026-12-15T07:00:00.000Z'
  }))
});

const COMPLETE = botComment({
  id: 2,
  body: common.marker(common.MARKER.complete, {
    version: 1,
    executor: 'alice',
    at: '2026-12-15T10:00:00.000Z',
    late: false,
    delayHours: 0
  }),
  createdAt: '2026-12-15T10:00:00.000Z'
});

function approve(login, id, at) {
  return comment({id, body: '/approve', login, createdAt: at});
}

function registration(prs = [123]) {
  return botComment({
    id: 20,
    body: common.marker(common.MARKER.upstream, {
      version: 1,
      prs: prs.map(number => ({
        number,
        url: `https://github.com/riscv/riscv-arch-test/pull/${number}`
      })),
      registeredBy: 'xyz517',
      at: '2026-12-15T13:00:00.000Z'
    })
  });
}

function fetchPr(status, merged = false, title = 'ACT4 change') {
  return {
    status,
    json: {
      state: merged ? 'closed' : status === 'closed' ? 'closed' : 'open',
      merged_at: merged ? '2026-12-16T00:00:00.000Z' : null,
      title,
      user: {login: 'xyz517'}
    }
  };
}

function fetchClosedPr() {
  return {
    status: 200,
    json: {
      state: 'closed',
      merged_at: null,
      title: 'ACT4 change',
      user: {login: 'xyz517'}
    }
  };
}

test('/complete stops the clock and records lateness', async () => {
  const harness = makeHarness({
    body: CHECKED_BODY,
    comments: [CLAIM],
    comment: comment({id: 3, body: '/complete', login: 'alice', createdAt: '2026-12-15T10:00:00.000Z'})
  });
  await review(harness);
  assert.equal(harness.failures.length, 0);
  assert.match(harness.messages[0], /act4-complete:/);
  assert.match(harness.messages[0], /"late":false/);
  assert.ok(harness.addedLabels.includes('act4/review'));
});

test('/complete is rejected while deliverables are unchecked', async () => {
  const harness = makeHarness({
    body: '### 交付清单\n\n- [ ] 上游 PR 链接\n',
    comments: [CLAIM],
    comment: comment({id: 3, body: '/complete', login: 'alice', createdAt: '2026-12-15T10:00:00.000Z'})
  });
  await review(harness);
  assert.match(harness.messages[0], /1 项未勾选/);
  assert.ok(!harness.messages.some(message => message.includes('act4-complete:')));
});

test('executors and outsiders cannot approve', async () => {
  const executor = makeHarness({
    body: CHECKED_BODY,
    comments: [CLAIM, COMPLETE],
    comment: approve('alice', 4, '2026-12-15T11:00:00.000Z')
  });
  await review(executor);
  assert.match(executor.messages[0], /执行人不能/);

  const outsider = makeHarness({
    body: CHECKED_BODY,
    comments: [CLAIM, COMPLETE],
    comment: approve('bob', 5, '2026-12-15T11:00:00.000Z')
  });
  await review(outsider);
  assert.match(outsider.messages[0], /只有 `\.github\/act4-maintainers\.json`/);
});

test('duplicate approval does not count twice', async () => {
  const harness = makeHarness({
    body: CHECKED_BODY,
    comments: [CLAIM, COMPLETE, approve('yoga416', 6, '2026-12-15T11:00:00.000Z')],
    comment: approve('yoga416', 7, '2026-12-15T12:00:00.000Z')
  });
  await review(harness);
  assert.match(harness.messages[0], /已投过票/);
});

test('two distinct maintainers approve and unlock /upstream', async () => {
  const second = makeHarness({
    body: CHECKED_BODY,
    comments: [CLAIM, COMPLETE, approve('xyz517', 8, '2026-12-15T11:00:00.000Z')],
    comment: approve('yoga416', 9, '2026-12-15T12:00:00.000Z')
  });
  await review(second);
  const output = second.messages.join('\n');
  assert.match(output, /内部审查已通过（2\/2）/);
  assert.match(output, /act4-ready:/);
  assert.ok(second.addedLabels.includes('act4/ready-for-upstream'));
  const stage1 = common.pointsStage(second.comments, 1);
  assert.equal(stage1.points, 4);
  assert.equal(stage1.total, 10);
});

test('/request-changes invalidates earlier approvals', async () => {
  const harness = makeHarness({
    body: CHECKED_BODY,
    comments: [
      CLAIM,
      COMPLETE,
      approve('xyz517', 10, '2026-12-15T11:00:00.000Z'),
      comment({id: 11, body: '/request-changes 缺少 Sv39 覆盖', login: 'yoga416', createdAt: '2026-12-15T12:00:00.000Z'})
    ],
    comment: approve('xyz517', 12, '2026-12-15T13:00:00.000Z')
  });
  await review(harness);
  assert.match(harness.messages[0], /（1\/2）/);
});

test('/upstream requires two approvals and registers multiple PRs', async () => {
  const blocked = makeHarness({
    body: CHECKED_BODY,
    comments: [CLAIM, COMPLETE, approve('xyz517', 13, '2026-12-15T11:00:00.000Z')],
    comment: comment({
      id: 14,
      body: '/upstream https://github.com/riscv/riscv-arch-test/pull/123',
      login: 'xyz517',
      createdAt: '2026-12-15T12:00:00.000Z'
    })
  });
  await review(blocked);
  assert.match(blocked.messages[0], /内部审查尚未通过（1\/2）/);

  const fetcher = fakeFetch({
    '/repos/riscv/riscv-arch-test/pulls/123': fetchPr(200),
    '/repos/riscv/riscv-arch-test/pulls/124': fetchPr(200)
  });
  const harness = makeHarness({
    body: CHECKED_BODY,
    comments: [
      CLAIM,
      COMPLETE,
      approve('xyz517', 15, '2026-12-15T11:00:00.000Z'),
      approve('yoga416', 16, '2026-12-15T12:00:00.000Z')
    ],
    comment: comment({
      id: 17,
      body: '/upstream https://github.com/riscv/riscv-arch-test/pull/123, https://github.com/riscv/riscv-arch-test/pull/124',
      login: 'xyz517',
      createdAt: '2026-12-15T13:00:00.000Z'
    })
  });
  await review({...harness, fetchImpl: fetcher});
  const registered = common.latestMarker(harness.comments, common.MARKER.upstream)?.value;
  assert.equal(registered.prs.length, 2);
  const status = common.latestMarker(harness.comments, common.MARKER.status)?.value;
  assert.equal(status.prs.every(pr => pr.state === 'open'), true);
  assert.ok(harness.addedLabels.includes('act4/upstream-pending'));
});

test('two approvals award 40% to an upstream-issue task and wait for recognition', async () => {
  const harness = makeHarness({
    body: NON_PR_BODY,
    comments: [CLAIM, COMPLETE, approve('xyz517', 21, '2026-12-15T11:00:00.000Z')],
    comment: approve('yoga416', 22, '2026-12-15T12:00:00.000Z')
  });
  await review(harness);
  assert.equal(harness.failures.length, 0);
  assert.equal(harness.issue.state, 'open');
  assert.ok(harness.addedLabels.includes('act4/awaiting-recognition'));
  assert.ok(harness.messages.some(message => message.includes('第一阶段 40%')));
  assert.match(harness.messages.join('\n'), /\/recognize/);
  const stage1 = common.pointsStage(harness.comments, 1);
  assert.equal(stage1.points, 4);
  assert.equal(stage1.total, 10);
});

test('/recognize lets a maintainer award the remaining 60% and close', async () => {
  const harness = makeHarness({
    body: NON_PR_BODY,
    comments: [
      CLAIM,
      COMPLETE,
      approve('xyz517', 23, '2026-12-15T11:00:00.000Z'),
      approve('yoga416', 24, '2026-12-15T12:00:00.000Z'),
      botComment({id: 25, body: common.marker(common.MARKER.points, {
        version: 1, stage: 1, total: 10, points: 4, executor: 'alice'
      })})
    ],
    comment: comment({
      id: 26,
      body: '/recognize https://github.com/riscv/riscv-arch-test/issues/123#issuecomment-1 上游已采纳报告',
      login: 'yoga416',
      createdAt: '2026-12-16T12:00:00.000Z'
    })
  });
  await review(harness);
  assert.equal(harness.failures.length, 0);
  assert.equal(harness.issue.state, 'closed');
  assert.equal(harness.issue.state_reason, 'completed');
  assert.ok(harness.addedLabels.includes('act4/completed'));
  const stage2 = common.pointsStage(harness.comments, 2);
  assert.equal(stage2.points, 6);
  assert.equal(stage2.by, 'yoga416');
  assert.match(stage2.evidence, /上游已采纳报告/);
  assert.ok(harness.messages.some(message => message.includes('第二阶段 60%')));
});

test('/recognize requires a submitted upstream issue link', async () => {
  const harness = makeHarness({
    body: NON_PR_BODY,
    comments: [
      CLAIM,
      COMPLETE,
      approve('xyz517', 33, '2026-12-15T11:00:00.000Z'),
      approve('yoga416', 34, '2026-12-15T12:00:00.000Z')
    ],
    comment: comment({
      id: 35,
      body: '/recognize 上游已接受',
      login: 'yoga416',
      createdAt: '2026-12-16T12:00:00.000Z'
    })
  });
  await review(harness);
  assert.equal(harness.issue.state, 'open');
  assert.equal(common.pointsStage(harness.comments, 2), null);
  assert.match(harness.messages[0], /riscv\/riscv-arch-test Issue 链接/);
});

test('/recognize is limited to upstream-issue tasks and non-executor maintainers', async () => {
  const pr = makeHarness({
    body: CHECKED_BODY,
    comments: [CLAIM, COMPLETE],
    comment: comment({id: 27, body: '/recognize', login: 'xyz517', createdAt: '2026-12-15T11:00:00.000Z'})
  });
  await review(pr);
  assert.match(pr.messages[0], /PR 类任务/);

  const executor = makeHarness({
    body: NON_PR_BODY,
    comments: [CLAIM, COMPLETE],
    comment: comment({id: 28, body: '/recognize', login: 'alice', createdAt: '2026-12-15T11:00:00.000Z'})
  });
  await review(executor);
  assert.match(executor.messages[0], /执行人不能确认/);

  const early = makeHarness({
    body: NON_PR_BODY,
    comments: [CLAIM, COMPLETE, approve('xyz517', 29, '2026-12-15T11:00:00.000Z')],
    comment: comment({id: 30, body: '/recognize', login: 'xyz517', createdAt: '2026-12-15T12:00:00.000Z'})
  });
  await review(early);
  assert.match(early.messages[0], /尚未通过（1\/2）/);
  assert.equal(early.issue.state, 'open');
});

test('guard-close allows a closed upstream-issue task only after stage 2', async () => {
  const accepted = makeHarness({
    body: NON_PR_BODY,
    state: 'closed',
    eventName: 'issues',
    comments: [botComment({
      id: 31,
      body: common.marker(common.MARKER.points, {
        version: 1, stage: 2, total: 10, points: 6, trigger: 'recognition'
      })
    })]
  });
  await review.guardClose(accepted);
  assert.equal(accepted.issue.state, 'closed');
  assert.equal(accepted.messages.length, 0);

  const stage1Only = makeHarness({
    body: NON_PR_BODY,
    state: 'closed',
    eventName: 'issues',
    comments: [botComment({
      id: 32,
      body: common.marker(common.MARKER.points, {version: 1, stage: 1, total: 10, points: 4})
    })]
  });
  await review.guardClose(stage1Only);
  assert.equal(stage1Only.issue.state, 'open');
  assert.match(stage1Only.messages[0], /关闭已撤销/);
});

test('/upstream is rejected for upstream-issue tasks', async () => {
  const harness = makeHarness({
    body: NON_PR_BODY,
    comments: [
      CLAIM,
      COMPLETE,
      approve('xyz517', 23, '2026-12-15T11:00:00.000Z'),
      approve('yoga416', 24, '2026-12-15T12:00:00.000Z')
    ],
    comment: comment({
      id: 25,
      body: '/upstream https://github.com/riscv/riscv-arch-test/pull/123',
      login: 'xyz517',
      createdAt: '2026-12-15T13:00:00.000Z'
    })
  });
  await review(harness);
  assert.match(harness.messages[0], /上游 Issue 类/);
  assert.equal(harness.issue.state, 'open');
});

test('sync closes the task only when every upstream PR is merged', async () => {
  const harness = makeHarness({
    body: CHECKED_BODY,
    comments: [CLAIM, COMPLETE, registration([123, 124])]
  });
  const fetcher = fakeFetch({
    '/repos/riscv/riscv-arch-test/pulls/123': fetchPr(200, true),
    '/repos/riscv/riscv-arch-test/pulls/124': fetchPr(200, true)
  });
  await sync({...harness, fetchImpl: fetcher});
  assert.equal(harness.issue.state, 'closed');
  assert.ok(harness.addedLabels.includes('act4/upstream-merged'));
  assert.ok(harness.messages.some(message => message.includes('均已合并')));
  const stage1 = common.pointsStage(harness.comments, 1);
  const stage2 = common.pointsStage(harness.comments, 2);
  assert.equal(stage1.points, 4);
  assert.equal(stage2.points, 6);
  assert.equal(stage2.trigger, 'upstream-merge');
});

test('sync keeps the task open when an upstream PR closes unmerged', async () => {
  const harness = makeHarness({
    body: CHECKED_BODY,
    comments: [CLAIM, COMPLETE, registration([123, 124])]
  });
  const fetcher = fakeFetch({
    '/repos/riscv/riscv-arch-test/pulls/123': fetchPr(200, true),
    '/repos/riscv/riscv-arch-test/pulls/124': fetchPr(200)
  });
  await sync({...harness, fetchImpl: fetcher});
  assert.equal(harness.issue.state, 'open');
  assert.ok(harness.addedLabels.includes('act4/upstream-pending'));

  const closed = makeHarness({
    body: CHECKED_BODY,
    comments: [CLAIM, COMPLETE, registration([123, 124])]
  });
  const closedFetcher = fakeFetch({
    '/repos/riscv/riscv-arch-test/pulls/123': fetchPr(200, true),
    '/repos/riscv/riscv-arch-test/pulls/124': fetchClosedPr()
  });
  await sync({...closed, fetchImpl: closedFetcher});
  assert.equal(closed.issue.state, 'open');
  assert.ok(closed.addedLabels.includes('act4/upstream-closed'));
  assert.ok(closed.messages.some(message => message.includes('关闭但未合并')));
});

test('rate limits skip the run without marking PRs closed', async () => {
  const harness = makeHarness({
    body: CHECKED_BODY,
    comments: [CLAIM, COMPLETE, registration([123])]
  });
  const fetcher = async () => ({
    ok: false,
    status: 403,
    headers: {get: () => '0'},
    json: async () => ({})
  });
  await sync({...harness, fetchImpl: fetcher});
  assert.equal(harness.issue.state, 'open');
  assert.ok(harness.warnings.some(message => message.includes('限流')));
  assert.equal(common.latestMarker(harness.comments, common.MARKER.status), null);
});

test('deleted upstream PRs are reported as missing and keep the task open', async () => {
  const harness = makeHarness({
    body: CHECKED_BODY,
    comments: [CLAIM, COMPLETE, registration([123])]
  });
  const fetcher = fakeFetch({
    '/repos/riscv/riscv-arch-test/pulls/123': {status: 404, json: {}}
  });
  await sync({...harness, fetchImpl: fetcher});
  assert.equal(harness.issue.state, 'open');
  const status = common.latestMarker(harness.comments, common.MARKER.status)?.value;
  assert.equal(status.prs[0].state, 'missing');
  assert.equal(status.allMerged, false);
});

test('guard-close reopens premature closures and allows approved ones', async () => {
  const premature = makeHarness({body: CHECKED_BODY, state: 'closed', eventName: 'issues'});
  await review.guardClose(premature);
  assert.equal(premature.issue.state, 'open');
  assert.match(premature.messages[0], /关闭已撤销/);

  const abandoned = makeHarness({
    body: CHECKED_BODY,
    state: 'closed',
    eventName: 'issues',
    comments: [botComment({id: 30, body: common.marker(common.MARKER.abandoned, {version: 1, by: 'xyz517', reason: 'closed'})})]
  });
  await review.guardClose(abandoned);
  assert.equal(abandoned.issue.state, 'closed');
  assert.equal(abandoned.messages.length, 0);

  const merged = makeHarness({
    body: CHECKED_BODY,
    state: 'closed',
    eventName: 'issues',
    comments: [botComment({
      id: 31,
      body: common.marker(common.MARKER.status, {
        version: 1,
        checkedAt: '2026-12-16T00:00:00.000Z',
        allMerged: true,
        anyClosed: false,
        prs: [{number: 123, state: 'merged'}]
      })
    })]
  });
  await review.guardClose(merged);
  assert.equal(merged.issue.state, 'closed');
  assert.equal(merged.messages.length, 0);
});
