const test = require('node:test');
const assert = require('node:assert/strict');
const assignment = require('./act4-task-assignment.cjs');
const oldAssignment = require('./task-assignment.cjs');
const deadline = require('./act4-task-deadline.cjs');
const common = require('./act4-task-common.cjs');
const {BOT, comment, botComment, makeHarness} = require('./act4-test-helpers.cjs');

function body(hours = '8') {
  return `### 预估工时\n\n${hours}\n`;
}

function pendingClaim(claimant = 'alice', at = '2026-12-15T07:00:00.000Z') {
  return botComment({
    id: 10,
    body: deadline.claimMarker(deadline.makeClaim({
      claimant,
      state: 'pending',
      requestedAt: at
    }))
  });
}

function confirmedClaim(claimant = 'alice', mode = 'assignee') {
  return botComment({
    id: 11,
    body: deadline.claimMarker(deadline.makeClaim({
      claimant,
      state: 'confirmed',
      mode,
      hours: 8,
      start: '2026-12-15T08:00:00.000Z',
      requestedAt: '2026-12-15T07:00:00.000Z'
    }))
  });
}

test('/assign records a pending community claim', async () => {
  const harness = makeHarness({
    body: body(),
    comment: comment({id: 1, body: '/assign', login: 'alice', createdAt: '2026-12-15T07:00:00.000Z'})
  });
  await assignment(harness);
  assert.equal(harness.failures.length, 0);
  assert.match(harness.messages[0], /act4-claim:/);
  assert.match(harness.messages[0], /"state":"pending"/);
  assert.match(harness.messages[0], /@alice/);
});

test('/confirm assigns the claimant and starts the DDL clock', async () => {
  const harness = makeHarness({
    body: body(),
    comments: [pendingClaim()],
    comment: comment({id: 2, body: '/confirm', login: 'xyz517', createdAt: '2026-12-15T08:00:00.000Z'})
  });
  await assignment(harness);
  assert.equal(harness.failures.length, 0);
  assert.match(harness.messages[0], /"state":"confirmed"/);
  assert.match(harness.messages[0], /"mode":"assignee"/);
  assert.match(harness.messages[0], /截止时间（DDL）/);
  assert.ok(harness.issue.assignees.some(item => item.login === 'alice'));
  assert.ok(harness.addedLabels.includes('act4/in-progress'));
});

test('addAssignees 422 falls back to a comment-based claim without failing', async () => {
  const error = new Error('Validation Failed');
  error.status = 422;
  const harness = makeHarness({
    body: body(),
    comments: [pendingClaim()],
    addAssigneesError: error,
    comment: comment({id: 2, body: '/confirm', login: 'xyz517', createdAt: '2026-12-15T08:00:00.000Z'})
  });
  await assignment(harness);
  assert.equal(harness.failures.length, 0);
  assert.match(harness.messages[0], /"mode":"comment"/);
  assert.match(harness.messages[0], /评论记录认领/);
  assert.equal(harness.issue.assignees.length, 0);
  assert.match(harness.warnings.join('\n'), /422/);
});

test('permission and rate-limit failures do not start a comment claim', async () => {
  const integration = new Error('Resource not accessible by integration');
  integration.status = 403;
  const harness = makeHarness({
    body: body(),
    comments: [pendingClaim()],
    addAssigneesError: integration,
    comment: comment({id: 2, body: '/confirm', login: 'xyz517', createdAt: '2026-12-15T08:00:00.000Z'})
  });
  await assignment(harness);
  assert.equal(harness.failures.length, 1);
  assert.match(harness.messages[0], /认领未开始/);
  assert.ok(!harness.messages.some(message => message.includes('"state":"confirmed"')));
});

test('only the publisher or an allowlisted maintainer can confirm', async () => {
  const harness = makeHarness({
    body: body(),
    comments: [pendingClaim()],
    comment: comment({id: 2, body: '/confirm', login: 'bob', createdAt: '2026-12-15T08:00:00.000Z'})
  });
  await assignment(harness);
  assert.equal(harness.messages.length, 1);
  assert.match(harness.messages[0], /只有 Issue 发布者/);
  assert.ok(!harness.messages[0].includes('act4-claim:'));
});

test('confirmation is rejected when another assignee exists', async () => {
  const harness = makeHarness({
    body: body(),
    assignees: ['bob'],
    comments: [pendingClaim()],
    comment: comment({id: 2, body: '/confirm', login: 'xyz517', createdAt: '2026-12-15T08:00:00.000Z'})
  });
  await assignment(harness);
  assert.match(harness.messages[0], /已分配给 @bob/);
  assert.ok(!harness.messages[0].includes('"state":"confirmed"'));
});

test('/unclaim cancels the claim and removes the assignee', async () => {
  const harness = makeHarness({
    body: body(),
    assignees: ['alice'],
    comments: [confirmedClaim('alice', 'assignee')],
    comment: comment({id: 3, body: '/unclaim', login: 'alice', createdAt: '2026-12-15T09:00:00.000Z'})
  });
  await assignment(harness);
  assert.match(harness.messages[0], /"state":"cancelled"/);
  assert.equal(harness.issue.assignees.length, 0);
});

test('/abandon closes the task with an auditable marker', async () => {
  const harness = makeHarness({
    body: body(),
    comment: comment({id: 4, body: '/abandon 上游 Issue 已关闭', login: 'xyz517', createdAt: '2026-12-15T09:00:00.000Z'})
  });
  await assignment(harness);
  assert.match(harness.messages[0], /act4-abandoned:/);
  assert.equal(harness.issue.state, 'closed');
  assert.equal(harness.issue.state_reason, 'not_planned');
  assert.ok(harness.addedLabels.includes('act4/abandoned'));
});

test('legacy [TASK] assignment stays silent on ACT4 issues', async () => {
  const harness = makeHarness({
    body: body(),
    comment: comment({id: 1, body: '/assign', login: 'alice', createdAt: '2026-12-15T07:00:00.000Z'})
  });
  await oldAssignment(harness);
  assert.equal(harness.messages.length, 0);
  assert.equal(harness.failures.length, 0);
});
