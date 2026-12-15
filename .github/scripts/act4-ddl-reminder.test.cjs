const test = require('node:test');
const assert = require('node:assert/strict');
const reminder = require('./act4-ddl-reminder.cjs');
const deadline = require('./act4-task-deadline.cjs');
const common = require('./act4-task-common.cjs');
const {botComment, makeHarness} = require('./act4-test-helpers.cjs');

function confirmed(hours = 1, start = '2026-12-21T07:00:00.000Z') {
  return botComment({
    id: 1,
    body: deadline.claimMarker(deadline.makeClaim({
      claimant: 'alice',
      state: 'confirmed',
      mode: 'comment',
      hours,
      start,
      requestedAt: '2026-12-21T06:00:00.000Z'
    }))
  });
}

test('comment-mode claimants are reminded without an assignee', async () => {
  const harness = makeHarness({
    comments: [confirmed()],
    assignees: []
  });
  const now = new Date('2026-12-21T07:30:00.000Z');
  await reminder({...harness, now});
  assert.equal(harness.messages.length, 1);
  assert.match(harness.messages[0], /act4-ddl-reminder:/);
  assert.match(harness.messages[0], /@alice/);

  await reminder({...harness, now});
  assert.equal(harness.messages.length, 1);
});

test('completion stops reminders and unrelated titles are ignored', async () => {
  const complete = botComment({
    id: 2,
    body: common.marker(common.MARKER.complete, {version: 1, executor: 'alice', at: '2026-12-21T07:00:00.000Z'})
  });
  const harness = makeHarness({
    comments: [confirmed(), complete],
    assignees: []
  });
  await reminder({...harness, now: new Date('2026-12-21T07:30:00.000Z')});
  assert.equal(harness.messages.length, 0);

  const legacy = makeHarness({
    title: '[TASK] legacy task',
    comments: [confirmed()]
  });
  await reminder({...legacy, now: new Date('2026-12-21T07:30:00.000Z')});
  assert.equal(legacy.messages.length, 0);
});
