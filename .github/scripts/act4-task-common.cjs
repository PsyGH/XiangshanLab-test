const timing = require('./task-deadline.cjs');
const maintainersFile = require('../act4-maintainers.json');

const TITLE = /^\[ACT4 TASK\]\s+\S/;
const BOT = 'github-actions[bot]';
const REQUIRED_APPROVALS = 2;
const REMINDER_WINDOW = 2 * 60 * 60 * 1000;
const DELIVERY = {
  upstream: '上游 PR（关联 PR 全部合并后完成）',
  nonPr: '上游 Issue（提交 Issue，上游认可后完成）'
};
const POINTS = {
  stage1Ratio: 0.4,
  stage2Ratio: 0.6
};

const MARKER = {
  claim: 'act4-claim',
  complete: 'act4-complete',
  changes: 'act4-changes',
  ready: 'act4-ready',
  upstream: 'act4-upstream',
  status: 'act4-upstream-status',
  points: 'act4-points',
  abandoned: 'act4-abandoned',
  reminder: 'act4-ddl-reminder',
  template: 'act4-template-check'
};

const STATE_LABELS = {
  'pending-confirm': 'act4/in-progress',
  'in-progress': 'act4/in-progress',
  'in-review': 'act4/review',
  'ready-for-upstream': 'act4/ready-for-upstream',
  'awaiting-recognition': 'act4/awaiting-recognition',
  'upstream-pending': 'act4/upstream-pending',
  'upstream-merged': 'act4/upstream-merged',
  'upstream-closed': 'act4/upstream-closed',
  completed: 'act4/completed',
  abandoned: 'act4/abandoned'
};

function isAct4Issue(issue) {
  return Boolean(issue) && !issue.pull_request && TITLE.test(issue.title || '');
}

function isBot(comment) {
  return comment?.user?.login === BOT;
}

function sameUser(left, right) {
  return String(left || '').toLowerCase() === String(right || '').toLowerCase();
}

function loadMaintainers() {
  const list = maintainersFile.maintainers;
  if (!Array.isArray(list) || list.length === 0) {
    throw new Error('.github/act4-maintainers.json must contain a non-empty maintainers array');
  }
  return list;
}

function isMaintainer(login, maintainers = loadMaintainers()) {
  return maintainers.some(member => sameUser(member, login));
}

function section(body, label) {
  return timing.section(body, label);
}

// Upstream-issue tasks deliver an upstream issue and never register upstream PRs.
function deliveryMode(body) {
  return section(body || '', '交付形式') === DELIVERY.nonPr ? 'non-pr' : 'upstream-pr';
}

function requiredSection(body, label, errors) {
  const value = section(body, label);
  if (!value || value === '_No response_') {
    errors.push(`“${label}”不能为空。`);
  }
  return value;
}

// Escape "--" inside JSON strings so a marker can never terminate the HTML comment early.
function safeJson(value) {
  return JSON.stringify(value).replace(/--/g, '\\u002d\\u002d');
}

function marker(name, payload) {
  return `<!-- ${name}:${safeJson(payload)} -->`;
}

function markerPattern(name) {
  return new RegExp(`<!-- ${name}:(\\{[^\\r\\n]*\\}) -->`);
}

function readMarker(comment, name) {
  if (!isBot(comment)) return null;
  const match = (comment.body || '').match(markerPattern(name));
  if (!match) return null;
  try {
    return JSON.parse(match[1]);
  } catch {
    return null;
  }
}

function latestMarker(comments, name) {
  for (let index = comments.length - 1; index >= 0; index -= 1) {
    const value = readMarker(comments[index], name);
    if (value) return {value, comment: comments[index], index};
  }
  return null;
}

function findMarkerComment(comments, name) {
  for (let index = comments.length - 1; index >= 0; index -= 1) {
    if (isBot(comments[index]) && (comments[index].body || '').includes(`<!-- ${name}:`)) {
      return comments[index];
    }
  }
  return null;
}

function stakePoints(body) {
  const total = Number(section(body || '', '质押积分'));
  return Number.isFinite(total) && total > 0 ? total : null;
}

function pointShares(total) {
  const stage1 = Math.round(total * POINTS.stage1Ratio * 100) / 100;
  const stage2 = Math.round((total - stage1) * 100) / 100;
  return {stage1, stage2};
}

function pointsRecord({stage, total, executor, by, evidence, trigger}) {
  const shares = pointShares(total);
  return {
    version: 1,
    stage,
    total,
    points: stage === 1 ? shares.stage1 : shares.stage2,
    executor,
    by,
    evidence,
    trigger,
    at: new Date().toISOString()
  };
}

function pointsStage(comments, stage) {
  for (const comment of comments) {
    const value = readMarker(comment, MARKER.points);
    if (value?.stage === stage) return value;
  }
  return null;
}

async function awardPoints({github, context, comments, stage, total, executor, by, evidence, trigger, note}) {
  if (!total) return null;
  if (pointsStage(comments, stage)) return null;
  const record = pointsRecord({stage, total, executor, by, evidence, trigger});
  const ratio = stage === 1 ? '40%' : '60%';
  await reply(github, context, [
    marker(MARKER.points, record),
    note || `已发放第 ${stage} 阶段积分（${ratio}）：${record.points}/${record.total}。`
  ].join('\n'));
  return record;
}

async function reply(github, context, body) {
  await github.rest.issues.createComment({
    owner: context.repo.owner,
    repo: context.repo.repo,
    issue_number: context.payload.issue.number,
    body
  });
}

async function postOrUpdate({github, context, comments, name, body}) {
  const existing = findMarkerComment(comments, name);
  if (existing) {
    await github.rest.issues.updateComment({
      owner: context.repo.owner,
      repo: context.repo.repo,
      comment_id: existing.id,
      body
    });
    return;
  }
  await github.rest.issues.createComment({
    owner: context.repo.owner,
    repo: context.repo.repo,
    issue_number: context.payload.issue.number,
    body
  });
}

async function applyStateLabel({github, context, core}, state) {
  const wanted = STATE_LABELS[state];
  const all = [...new Set(Object.values(STATE_LABELS))];
  try {
    if (wanted) {
      await github.rest.issues.addLabels({
        owner: context.repo.owner,
        repo: context.repo.repo,
        issue_number: context.payload.issue.number,
        labels: [wanted]
      });
    }
    const stale = all.filter(label => label !== wanted);
    for (const label of stale) {
      try {
        await github.rest.issues.removeLabel({
          owner: context.repo.owner,
          repo: context.repo.repo,
          issue_number: context.payload.issue.number,
          name: label
        });
      } catch {
        // Labels that are not on the issue are not an error for this workflow.
      }
    }
  } catch (error) {
    core?.warning?.(`无法更新 ACT4 状态标签：${error.message}`);
  }
}

function isCommand(comment, name) {
  return new RegExp(`^/${name}(?:\\s|$)`, 'i').test((comment.body || '').trim());
}

function lastRequestChangesAt(comments, {maintainers = loadMaintainers(), executor} = {}) {
  let latest = 0;
  for (const comment of comments) {
    if (isBot(comment) || !comment.user?.login) continue;
    if (!isCommand(comment, 'request-changes')) continue;
    if (!isMaintainer(comment.user.login, maintainers)) continue;
    if (executor && sameUser(comment.user.login, executor)) continue;
    const created = Date.parse(comment.created_at);
    if (Number.isFinite(created) && created > latest) latest = created;
  }
  return latest;
}

function approvalState(comments, {executor, maintainers = loadMaintainers(), since = 0}) {
  const approvers = [];
  const seen = new Set();
  for (const comment of comments) {
    if (isBot(comment) || !comment.user?.login) continue;
    const created = Date.parse(comment.created_at);
    if (!Number.isFinite(created) || created < since) continue;
    if (!isCommand(comment, 'approve')) continue;
    const login = comment.user.login;
    if (!isMaintainer(login, maintainers) || sameUser(login, executor)) continue;
    const key = login.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    approvers.push(login);
  }
  return {approvers, count: approvers.length};
}

function deriveState(issue, comments, options = {}) {
  const maintainers = options.maintainers || loadMaintainers();
  if (latestMarker(comments, MARKER.abandoned)) return 'abandoned';
  const status = latestMarker(comments, MARKER.status)?.value;
  if (status?.prs?.length) {
    if (status.prs.every(pr => pr.state === 'merged')) return 'upstream-merged';
    if (status.prs.some(pr => pr.state === 'closed')) return 'upstream-closed';
    return 'upstream-pending';
  }
  if (latestMarker(comments, MARKER.upstream)) return 'upstream-pending';
  const complete = latestMarker(comments, MARKER.complete)?.value;
  if (complete) {
    const since = Math.max(
      Date.parse(complete.at) || 0,
      lastRequestChangesAt(comments, {maintainers, executor: complete.executor})
    );
    const approvals = approvalState(comments, {executor: complete.executor, maintainers, since});
    if (approvals.count < REQUIRED_APPROVALS) return 'in-review';
    if (deliveryMode(issue.body) === 'non-pr') {
      return pointsStage(comments, 2) ? 'completed' : 'awaiting-recognition';
    }
    return 'ready-for-upstream';
  }
  const claim = latestMarker(comments, MARKER.claim)?.value;
  if (claim?.state === 'confirmed') return 'in-progress';
  if (claim?.state === 'pending') return 'pending-confirm';
  return 'open';
}

module.exports = {
  TITLE,
  BOT,
  REQUIRED_APPROVALS,
  REMINDER_WINDOW,
  DELIVERY,
  POINTS,
  MARKER,
  STATE_LABELS,
  isAct4Issue,
  isBot,
  sameUser,
  loadMaintainers,
  isMaintainer,
  section,
  deliveryMode,
  requiredSection,
  safeJson,
  marker,
  markerPattern,
  readMarker,
  latestMarker,
  findMarkerComment,
  stakePoints,
  pointShares,
  pointsRecord,
  pointsStage,
  awardPoints,
  reply,
  postOrUpdate,
  applyStateLabel,
  isCommand,
  lastRequestChangesAt,
  approvalState,
  deriveState
};
