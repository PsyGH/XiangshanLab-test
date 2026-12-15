const test = require('node:test');
const assert = require('node:assert/strict');
const deadline = require('./act4-task-deadline.cjs');
const common = require('./act4-task-common.cjs');
const {botComment, comment} = require('./act4-test-helpers.cjs');

test('confirmed ACT4 claim uses working-hour DDL', () => {
  const claim = deadline.makeClaim({
    claimant: 'alice',
    state: 'confirmed',
    mode: 'comment',
    hours: 8,
    start: '2026-12-18T08:00:00.000Z',
    requestedAt: '2026-12-18T07:00:00.000Z'
  });
  assert.equal(claim.deadline, '2026-12-21T08:00:00.000Z');
  assert.equal(claim.estimatedHours, 8);
  assert.equal(claim.hoursPerDay, 8);
});

test('claim marker round-trips and escapes comment terminators', () => {
  const claim = deadline.makeClaim({
    claimant: 'alice',
    state: 'cancelled',
    reason: 'upstream --> closed',
    start: '2026-12-15T08:00:00.000Z',
    requestedAt: '2026-12-15T07:00:00.000Z'
  });
  const body = deadline.claimMarker(claim);
  assert.ok(!body.includes('--> closed'));
  const parsed = deadline.readClaim([botComment({id: 1, body})]);
  assert.equal(parsed.state, 'cancelled');
  assert.equal(parsed.reason, 'upstream --> closed');
});

test('latest claim marker wins and cancelled claims do not stay confirmed', () => {
  const pending = deadline.makeClaim({
    claimant: 'alice', state: 'pending', requestedAt: '2026-12-15T07:00:00.000Z'
  });
  const confirmed = deadline.makeClaim({
    claimant: 'alice', state: 'confirmed', mode: 'assignee', hours: 4,
    start: '2026-12-15T08:00:00.000Z', requestedAt: pending.requestedAt
  });
  const cancelled = deadline.makeClaim({
    claimant: 'alice', state: 'cancelled', start: '2026-12-15T09:00:00.000Z',
    requestedAt: pending.requestedAt
  });
  const comments = [
    botComment({id: 1, body: deadline.claimMarker(pending)}),
    botComment({id: 2, body: deadline.claimMarker(confirmed)}),
    botComment({id: 3, body: deadline.claimMarker(cancelled)})
  ];
  assert.equal(deadline.readClaim(comments).state, 'cancelled');
  assert.equal(deadline.confirmedClaim(comments), null);
});

test('only the last reminder is deduplicated by claimant and deadline', () => {
  const claim = deadline.makeClaim({
    claimant: 'alice', state: 'confirmed', mode: 'comment', hours: 1,
    start: '2026-12-21T07:00:00.000Z', requestedAt: '2026-12-21T06:00:00.000Z'
  });
  const before = new Date('2026-12-21T07:30:00.000Z');
  assert.equal(deadline.needsReminder(claim, [], before), true);
  const reminder = botComment({id: 1, body: deadline.reminderMarker(claim)});
  assert.equal(deadline.needsReminder(claim, [reminder], before), false);
  const complete = botComment({id: 2, body: common.marker(common.MARKER.complete, {version: 1, executor: 'alice'})});
  assert.equal(deadline.needsReminder(claim, [complete], before), false);
  assert.equal(deadline.needsReminder(claim, [], new Date('2026-12-21T09:00:00.000Z')), false);
});

test('late completion is measured against the confirmed deadline', () => {
  const claim = deadline.makeClaim({
    claimant: 'alice', state: 'confirmed', mode: 'comment', hours: 1,
    start: '2026-12-21T07:00:00.000Z', requestedAt: '2026-12-21T06:00:00.000Z'
  });
  assert.equal(deadline.isLate(claim, '2026-12-21T07:30:00.000Z'), false);
  assert.equal(deadline.isLate(claim, '2026-12-21T09:00:00.000Z'), true);
  assert.equal(deadline.delayHours(claim, '2026-12-21T09:00:00.000Z'), 1);
});

test('invalid claim markers are ignored instead of resurrecting state', () => {
  const claim = deadline.makeClaim({
    claimant: 'alice', state: 'confirmed', mode: 'comment', hours: 1,
    start: '2026-12-21T07:00:00.000Z', requestedAt: '2026-12-21T06:00:00.000Z'
  });
  const broken = common.marker(common.MARKER.claim, {...claim, deadline: claim.claimedAt});
  assert.equal(deadline.readClaim([botComment({id: 1, body: broken})]), null);
});

test('stake points split into 40% and 60% without losing cents', () => {
  assert.deepEqual(common.pointShares(10), {stage1: 4, stage2: 6});
  assert.deepEqual(common.pointShares(7), {stage1: 2.8, stage2: 4.2});
  assert.deepEqual(common.pointShares(3), {stage1: 1.2, stage2: 1.8});
  assert.equal(common.stakePoints('### 质押积分\n\n16\n'), 16);
  assert.equal(common.stakePoints('### 质押积分\n\n0\n'), null);
});

test('derived state advances from claim to upstream merge', () => {
  const issue = {title: '[ACT4 TASK] demo', state: 'open'};
  const claim = deadline.makeClaim({
    claimant: 'alice', state: 'confirmed', mode: 'comment', hours: 8,
    start: '2026-12-15T08:00:00.000Z', requestedAt: '2026-12-15T07:00:00.000Z'
  });
  const complete = common.marker(common.MARKER.complete, {
    version: 1, executor: 'alice', at: '2026-12-15T10:00:00.000Z'
  });
  const base = [
    botComment({id: 1, body: deadline.claimMarker(claim)}),
    botComment({id: 2, body: complete})
  ];
  const approve = (login, id, at) => comment({id, body: '/approve', login, createdAt: at});
  const withApprovals = [
    ...base,
    approve('xyz517', 3, '2026-12-15T11:00:00.000Z'),
    approve('yoga416', 4, '2026-12-15T12:00:00.000Z')
  ];
  const registered = [
    ...withApprovals,
    botComment({id: 5, body: common.marker(common.MARKER.upstream, {
      version: 1,
      prs: [{number: 123, url: 'https://github.com/riscv/riscv-arch-test/pull/123'}]
    })})
  ];
  const merged = [
    ...registered,
    botComment({id: 6, body: common.marker(common.MARKER.status, {
      version: 1,
      allMerged: true,
      anyClosed: false,
      prs: [{number: 123, state: 'merged'}]
    })})
  ];

  assert.equal(common.deriveState(issue, []), 'open');
  assert.equal(common.deriveState(issue, [botComment({id: 1, body: deadline.claimMarker(claim)})]), 'in-progress');
  assert.equal(common.deriveState(issue, base), 'in-review');
  assert.equal(common.deriveState(issue, withApprovals), 'ready-for-upstream');
  const nonPr = {...issue, body: '### 交付形式\n\n上游 Issue（提交 Issue，上游认可后完成）'};
  assert.equal(common.deriveState(nonPr, withApprovals), 'awaiting-recognition');
  const recognized = [
    ...withApprovals,
    botComment({id: 7, body: common.marker(common.MARKER.points, {version: 1, stage: 2, total: 10, points: 6})})
  ];
  assert.equal(common.deriveState(nonPr, recognized), 'completed');
  assert.equal(common.deriveState(issue, registered), 'upstream-pending');
  assert.equal(common.deriveState(issue, merged), 'upstream-merged');
});


