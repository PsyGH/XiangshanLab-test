const common = require('./act4-task-common.cjs');
const deadline = require('./act4-task-deadline.cjs');
const timing = require('./task-deadline.cjs');

const PR_URL = /^https:\/\/github\.com\/riscv\/riscv-arch-test\/pull\/(\d+)\/?$/i;
const ISSUE_URL = /https:\/\/github\.com\/riscv\/riscv-arch-test\/issues\/(\d+)\/?/i;

function uncheckedDeliverables(body) {
  const text = common.section(body, '交付清单');
  return (text.match(/^\s*-\s*\[ \]\s+\S/gm) || []).length;
}

// The delivery form captured at /complete is authoritative; fall back to the issue body.
function isNonPr(issue, completeRecord) {
  if (completeRecord && typeof completeRecord.nonPr === 'boolean') return completeRecord.nonPr;
  return common.deliveryMode(issue.body) === 'non-pr';
}

async function complete({github, context, core, comments, claim, comment, actor}) {
  if (!claim) {
    await common.reply(github, context, '任务尚未成功确认认领，请先由发布者 `/confirm`。');
    return;
  }
  if (!common.sameUser(actor, claim.claimant)) {
    await common.reply(github, context, `只有当前执行人 @${claim.claimant} 可以提交 \`/complete\`。`);
    return;
  }
  if (common.latestMarker(comments, common.MARKER.complete)) {
    await common.reply(github, context, '任务已提交完成，无需重复提交。');
    return;
  }

  const unchecked = uncheckedDeliverables(context.payload.issue.body || '');
  if (unchecked > 0) {
    await common.reply(github, context, `交付清单仍有 ${unchecked} 项未勾选。请完成并勾选后再回复 \`/complete\`。`);
    return;
  }

  const at = new Date(comment.created_at);
  const late = deadline.isLate(claim, at);
  const delay = deadline.delayHours(claim, at);
  const nonPr = common.deliveryMode(context.payload.issue.body) === 'non-pr';
  const record = {
    version: 1,
    executor: claim.claimant,
    at: at.toISOString(),
    late,
    delayHours: Math.round(delay * 100) / 100,
    nonPr
  };
  await common.reply(github, context, [
    common.marker(common.MARKER.complete, record),
    `@${claim.claimant} 已提交 ACT4 交付物，DDL 计时停止。`,
    late
      ? `本次提交已超过 DDL（${timing.format(claim.deadline)}）约 ${record.delayHours} 小时，已记录。`
      : `本次提交未超过 DDL（${timing.format(claim.deadline)}）。`,
    `内部审查需要 ${common.REQUIRED_APPROVALS} 名不同维护者回复 \`/approve\`；执行人自己的票不计。`,
    nonPr
      ? '本任务为上游 Issue 类：内部审核通过后发放第一阶段 40% 积分；提交上游 Issue 并经维护者确认认可后，发放第二阶段 60% 并关闭。'
      : '审查通过后发放第一阶段 40% 积分，并由发布者使用 `/upstream <PR URL...>` 登记上游 PR；全部合并后发放剩余 60%。'
  ].join('\n'));
  await common.applyStateLabel({github, context, core}, 'in-review');
}

async function approve({github, context, core, comments, claim, completeRecord, actor, maintainers}) {
  if (!completeRecord) {
    await common.reply(github, context, '任务尚未 `/complete`，不能开始审查。');
    return;
  }
  if (common.sameUser(actor, completeRecord.executor)) {
    await common.reply(github, context, '执行人不能为自己的交付物投票。');
    return;
  }
  if (!common.isMaintainer(actor, maintainers)) {
    await common.reply(github, context, '只有 `.github/act4-maintainers.json` 中的维护者可以 `/approve`。');
    return;
  }
  if (common.latestMarker(comments, common.MARKER.upstream)) {
    await common.reply(github, context, '上游 PR 已登记，内部审查阶段结束；后续问题请在上游 Issue/PR 跟进。');
    return;
  }

  const since = Math.max(
    Date.parse(completeRecord.at) || 0,
    common.lastRequestChangesAt(comments, {maintainers, executor: completeRecord.executor})
  );
  const actorVotes = comments.filter(item =>
    !common.isBot(item) &&
    common.sameUser(item.user?.login, actor) &&
    common.isCommand(item, 'approve') &&
    Date.parse(item.created_at) >= since
  );
  if (actorVotes.length > 1) {
    await common.reply(github, context, `@${actor} 已投过票，本轮审查每人只计一票。`);
    return;
  }

  const approvals = common.approvalState(comments, {
    executor: completeRecord.executor,
    maintainers,
    since
  });
  const ready = approvals.count >= common.REQUIRED_APPROVALS;
  if (ready) {
    const nonPr = isNonPr(context.payload.issue, completeRecord);
    const record = {
      version: 1,
      approvals: approvals.approvers,
      at: new Date().toISOString(),
      nonPr
    };
    const total = common.stakePoints(context.payload.issue.body);
    await common.awardPoints({
      github,
      context,
      comments,
      stage: 1,
      total,
      executor: completeRecord.executor,
      trigger: 'review',
      note: total
        ? `内部审查通过，第一阶段 40% 积分已发放：${common.pointShares(total).stage1}/${total}。`
        : '内部审查通过；未能在 Issue 中解析“质押积分”，第一阶段积分未记录。'
    });
    await common.reply(github, context, [
      common.marker(common.MARKER.ready, record),
      `内部审查已通过（${approvals.count}/${common.REQUIRED_APPROVALS}）：${approvals.approvers.map(login => `@${login}`).join('、')}。`,
      nonPr
        ? '第二阶段：提交上游 Issue 后，由维护者回复 `/recognize <上游 Issue 链接>` 确认上游认可，机器人发放剩余 60% 并关闭。'
        : '发布者可以使用 `/upstream <PR URL...>` 登记上游 PR；全部合并后发放剩余 60%。'
    ].join('\n'));
    if (nonPr) {
      await common.applyStateLabel({github, context, core}, 'awaiting-recognition');
      return;
    }
    await common.applyStateLabel({github, context, core}, 'ready-for-upstream');
    return;
  }

  await common.reply(github, context,
    `@${actor} 的 \`/approve\` 已记录（${approvals.count}/${common.REQUIRED_APPROVALS}）。还需要 ${common.REQUIRED_APPROVALS - approvals.count} 名其他维护者批准。`);
}

async function requestChanges({github, context, core, comments, claim, completeRecord, actor, maintainers, reason}) {
  if (!completeRecord) {
    await common.reply(github, context, '任务尚未 `/complete`，不能要求修改。');
    return;
  }
  if (common.sameUser(actor, completeRecord.executor)) {
    await common.reply(github, context, '执行人不能对自己的交付物要求修改。');
    return;
  }
  if (!common.isMaintainer(actor, maintainers)) {
    await common.reply(github, context, '只有 `.github/act4-maintainers.json` 中的维护者可以 `/request-changes`。');
    return;
  }
  if (common.latestMarker(comments, common.MARKER.upstream)) {
    await common.reply(github, context, '上游 PR 已登记，请直接在上游 Issue/PR 记录修改要求。');
    return;
  }
  if (!reason) {
    await common.reply(github, context, '请说明修改原因，例如 `/request-changes 缺少 Sv39 覆盖`。');
    return;
  }

  const record = {
    version: 1,
    reviewer: actor,
    at: new Date().toISOString(),
    reason
  };
  await common.reply(github, context, [
    common.marker(common.MARKER.changes, record),
    `@${actor} 要求修改：${reason}`,
    '此前所有 `/approve` 票已作废；执行人修改后无需重新 `/complete`，维护者重新批准即可。'
  ].join('\n'));
  await common.applyStateLabel({github, context, core}, 'in-review');
}

async function recognize({github, context, core, comments, completeRecord, actor, maintainers, argument}) {
  const issue = context.payload.issue;
  if (!completeRecord) {
    await common.reply(github, context, '任务尚未 `/complete`，不能确认第二阶段完成。');
    return;
  }
  if (!isNonPr(issue, completeRecord)) {
    await common.reply(github, context, 'PR 类任务的第二阶段以上游 PR 全部合并为准，不能手动确认；请使用 `/upstream` 登记 PR。');
    return;
  }
  if (common.sameUser(actor, completeRecord.executor)) {
    await common.reply(github, context, '执行人不能确认自己的第二阶段完成。');
    return;
  }
  if (!common.isMaintainer(actor, maintainers)) {
    await common.reply(github, context, '只有 `.github/act4-maintainers.json` 中的维护者可以确认第二阶段完成。');
    return;
  }

  const since = Math.max(
    Date.parse(completeRecord.at) || 0,
    common.lastRequestChangesAt(comments, {maintainers, executor: completeRecord.executor})
  );
  const approvals = common.approvalState(comments, {
    executor: completeRecord.executor,
    maintainers,
    since
  });
  if (approvals.count < common.REQUIRED_APPROVALS) {
    await common.reply(github, context,
      `内部审查尚未通过（${approvals.count}/${common.REQUIRED_APPROVALS}），不能确认第二阶段完成。`);
    return;
  }
  if (!ISSUE_URL.test(argument || '')) {
    await common.reply(github, context,
      '请提供已提交的 riscv/riscv-arch-test Issue 链接，例如 `/recognize https://github.com/riscv/riscv-arch-test/issues/1234 上游已接受`。');
    return;
  }

  if (common.pointsStage(comments, 2)) {
    await common.reply(github, context, '第二阶段积分已发放，无需重复确认。');
    return;
  }

  const total = common.pointsStage(comments, 1)?.total || common.stakePoints(issue.body);
  if (!total) {
    await common.reply(github, context, '未能从 Issue 解析“质押积分”，无法发放第二阶段积分；请先修正模板字段。');
    return;
  }
  await common.awardPoints({
    github,
    context,
    comments,
    stage: 1,
    total,
    executor: completeRecord.executor,
    trigger: 'review',
    note: `内部审查通过，第一阶段 40% 积分已发放：${common.pointShares(total).stage1}/${total}。`
  });
  const evidence = argument || '';
  const stage2 = common.pointShares(total).stage2;
  await common.awardPoints({
    github,
    context,
    comments,
    stage: 2,
    total,
    executor: completeRecord.executor,
    by: actor,
    evidence,
    trigger: 'recognition',
    note: [
      `@${actor} 已确认上游 Issue 获得认可${evidence ? `：${evidence}` : '。'}`,
      `第二阶段 60% 积分已发放：${stage2}/${total}。任务完成并关闭。`
    ].join('\n')
  });
  await common.applyStateLabel({github, context, core}, 'completed');
  await github.rest.issues.update({
    owner: context.repo.owner,
    repo: context.repo.repo,
    issue_number: context.payload.issue.number,
    state: 'closed',
    state_reason: 'completed'
  });
}

async function upstream({github, context, core, comments, claim, completeRecord, actor, maintainers, argument, fetchImpl}) {
  const author = context.payload.issue.user.login;
  if (isNonPr(context.payload.issue, completeRecord)) {
    await common.reply(github, context, '本任务是上游 Issue 类，不能登记上游 PR；请先提交上游 Issue，再由维护者使用 `/recognize <Issue 链接>` 确认上游认可。');
    return;
  }
  if (!common.sameUser(actor, author) && !common.isMaintainer(actor, maintainers)) {
    await common.reply(github, context, `只有 Issue 发布者 @${author} 或 ACT4 维护者可以登记上游 PR。`);
    return;
  }
  if (!completeRecord) {
    await common.reply(github, context, '任务尚未 `/complete`，不能登记上游 PR。');
    return;
  }

  const since = Math.max(
    Date.parse(completeRecord.at) || 0,
    common.lastRequestChangesAt(comments, {maintainers, executor: completeRecord.executor})
  );
  const approvals = common.approvalState(comments, {
    executor: completeRecord.executor,
    maintainers,
    since
  });
  if (approvals.count < common.REQUIRED_APPROVALS) {
    await common.reply(github, context,
      `内部审查尚未通过（${approvals.count}/${common.REQUIRED_APPROVALS}），不能登记上游 PR。`);
    return;
  }

  const total = common.stakePoints(context.payload.issue.body);
  await common.awardPoints({
    github,
    context,
    comments,
    stage: 1,
    total,
    executor: completeRecord.executor,
    trigger: 'review',
    note: total
      ? `内部审查通过，第一阶段 40% 积分已发放：${common.pointShares(total).stage1}/${total}。`
      : '内部审查通过；未能在 Issue 中解析“质押积分”，第一阶段积分未记录。'
  });

  const urls = argument.split(/[\s,，]+/).filter(Boolean);
  if (urls.length === 0) {
    await common.reply(github, context, '请提供一个或多个上游 PR 链接，例如 `/upstream https://github.com/riscv/riscv-arch-test/pull/123`。');
    return;
  }

  const prs = [];
  const seen = new Set();
  const previousStatus = common.latestMarker(comments, common.MARKER.status)?.value;
  for (const merged of previousStatus?.prs || []) {
    if (merged.state !== 'merged' || !Number.isInteger(merged.number) || seen.has(merged.number)) continue;
    seen.add(merged.number);
    prs.push({
      number: merged.number,
      url: merged.url || `https://github.com/riscv/riscv-arch-test/pull/${merged.number}`
    });
  }
  for (const url of urls) {
    const match = url.match(PR_URL);
    if (!match) {
      await common.reply(github, context, `无法识别的上游 PR 链接：${url}\n只接受 \`https://github.com/riscv/riscv-arch-test/pull/<n>\`。`);
      return;
    }
    const number = Number(match[1]);
    if (seen.has(number)) continue;
    seen.add(number);
    prs.push({
      number,
      url: `https://github.com/riscv/riscv-arch-test/pull/${number}`
    });
  }

  const record = {
    version: 1,
    prs,
    registeredBy: actor,
    at: new Date(context.payload.comment.created_at).toISOString()
  };
  await common.reply(github, context, [
    common.marker(common.MARKER.upstream, record),
    `已登记 ${prs.length} 个上游 PR：${prs.map(pr => pr.url).join('、')}。`,
    '机器人将定期检查合并状态；全部合并后自动关闭本任务。任一 PR 关闭未合并时会提示发布者重新登记。'
  ].join('\n'));
  await common.applyStateLabel({github, context, core}, 'upstream-pending');

  try {
    const sync = require('./act4-upstream-sync.cjs');
    await sync({
      github,
      context,
      core,
      issueNumber: context.payload.issue.number,
      fetchImpl
    });
  } catch (error) {
    core?.warning?.(`上游状态首次同步失败：${error.message}`);
  }
}

module.exports = async (options) => {
  const {github, context, core} = options;
  const payloadIssue = context.payload.issue;
  const comment = context.payload.comment;
  if (!payloadIssue || !comment || payloadIssue.pull_request) return;
  if (!common.isAct4Issue(payloadIssue)) return;

  const raw = (comment.body || '').trim();
  const match = raw.match(/^\/(complete|approve|request-changes|upstream|recognize)(?:\s+([\s\S]*))?$/i);
  if (!match) return;

  const command = match[1].toLowerCase();
  const argument = (match[2] || '').trim();
  const owner = context.repo.owner;
  const repo = context.repo.repo;
  const issueNumber = payloadIssue.number;
  const actor = comment.user.login;

  const issue = (await github.rest.issues.get({owner, repo, issue_number: issueNumber})).data;
  if (issue.state !== 'open') {
    await common.reply(github, context, '任务已关闭，不能执行审查命令。');
    return;
  }

  const comments = await github.paginate(github.rest.issues.listComments, {
    owner, repo, issue_number: issueNumber, per_page: 100
  });
  const maintainers = common.loadMaintainers();
  const claim = deadline.confirmedClaim(comments);
  const completeRecord = common.latestMarker(comments, common.MARKER.complete)?.value || null;
  const commandOptions = {github, context, core, comments, claim, completeRecord, actor, maintainers};

  if (command === 'complete') {
    await complete({...commandOptions, comment});
    return;
  }
  if (command === 'approve') {
    await approve(commandOptions);
    return;
  }
  if (command === 'request-changes') {
    await requestChanges({...commandOptions, reason: argument});
    return;
  }
  if (command === 'upstream') {
    await upstream({...commandOptions, argument, fetchImpl: options.fetchImpl});
    return;
  }
  if (command === 'recognize') {
    await recognize({...commandOptions, argument});
  }
};

module.exports.guardClose = async ({github, context, core}) => {
  const issue = context.payload.issue;
  if (!common.isAct4Issue(issue)) return;

  const comments = await github.paginate(github.rest.issues.listComments, {
    owner: context.repo.owner,
    repo: context.repo.repo,
    issue_number: issue.number,
    per_page: 100
  });
  if (common.latestMarker(comments, common.MARKER.abandoned)) return;
  if (common.pointsStage(comments, 2)) return;
  const status = common.latestMarker(comments, common.MARKER.status)?.value;
  if (status?.prs?.length && status.prs.every(pr => pr.state === 'merged')) return;

  await github.rest.issues.update({
    owner: context.repo.owner,
    repo: context.repo.repo,
    issue_number: issue.number,
    state: 'open'
  });
  await github.rest.issues.createComment({
    owner: context.repo.owner,
    repo: context.repo.repo,
    issue_number: issue.number,
    body: '关闭已撤销：ACT4 任务必须在上游 PR 全部合并后自动关闭；如需放弃，请发布者使用 `/abandon <原因>`。'
  });
  core?.warning?.(`重新打开提前关闭的 ACT4 任务 #${issue.number}`);
};
