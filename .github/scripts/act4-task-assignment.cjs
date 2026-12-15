const common = require('./act4-task-common.cjs');
const deadline = require('./act4-task-deadline.cjs');
const timing = require('./task-deadline.cjs');

function isAssigneeFallback(error) {
  if (error.status === 422) return true;
  if (error.status !== 403) return false;
  const message = String(error.message || '').toLowerCase();
  const remaining = error.response?.headers?.['x-ratelimit-remaining'];
  if (remaining === '0' || message.includes('rate limit')) return false;
  if (message.includes('resource not accessible by integration')) return false;
  return true;
}

module.exports = async ({github, context, core, now}) => {
  const payloadIssue = context.payload.issue;
  const comment = context.payload.comment;
  if (!payloadIssue || !comment || payloadIssue.pull_request) return;
  if (!common.isAct4Issue(payloadIssue)) return;

  const raw = (comment.body || '').trim();
  const match = raw.match(/^\/(assign|confirm|unclaim|abandon)(?:\s+([\s\S]*))?$/i);
  if (!match) return;

  const command = match[1].toLowerCase();
  const argument = (match[2] || '').trim();
  const owner = context.repo.owner;
  const repo = context.repo.repo;
  const issueNumber = payloadIssue.number;
  const actor = comment.user.login;
  const author = payloadIssue.user.login;

  async function reply(body) {
    await github.rest.issues.createComment({owner, repo, issue_number: issueNumber, body});
  }

  const issue = (await github.rest.issues.get({owner, repo, issue_number: issueNumber})).data;
  if (issue.state !== 'open') {
    await reply('任务已关闭，不能认领、确认或放弃。');
    return;
  }

  const comments = await github.paginate(github.rest.issues.listComments, {
    owner, repo, issue_number: issueNumber, per_page: 100
  });
  const maintainers = common.loadMaintainers();
  const claim = deadline.readClaim(comments);
  const complete = common.latestMarker(comments, common.MARKER.complete);
  const upstream = common.latestMarker(comments, common.MARKER.upstream);
  const abandoned = common.latestMarker(comments, common.MARKER.abandoned);

  if (command === 'assign') {
    if (abandoned) {
      await reply('任务已放弃，不能认领。');
      return;
    }
    if (complete) {
      await reply('任务已提交完成，不能再次认领。');
      return;
    }
    if (upstream) {
      await reply('任务已登记上游 PR，不能再次认领。');
      return;
    }
    if (claim && claim.state !== 'cancelled') {
      const label = claim.state === 'confirmed' ? '正在执行' : '等待发布者 `/confirm` 确认';
      await reply(`该任务已由 @${claim.claimant} 认领（${label}）。`);
      return;
    }
    const assignees = (issue.assignees || []).map(item => item.login);
    if (assignees.length && (!claim || !assignees.every(login => common.sameUser(login, claim.claimant)))) {
      await reply(`该任务已分配给 ${assignees.map(login => `@${login}`).join('、')}。`);
      return;
    }

    const pending = deadline.makeClaim({
      claimant: actor,
      state: 'pending',
      requestedAt: comment.created_at
    });
    await reply(`${deadline.claimMarker(pending)}\n@${author}，@${actor} 请求认领该 ACT4 任务。请发布者回复 \`/confirm\` 确认并开始计时。`);
    return;
  }

  if (command === 'confirm') {
    if (!common.sameUser(actor, author) && !common.isMaintainer(actor, maintainers)) {
      await reply(`只有 Issue 发布者 @${author} 或 ACT4 维护者可以使用 \`/confirm\`。`);
      return;
    }
    if (claim?.state === 'confirmed') {
      await reply(`该任务已由 @${claim.claimant} 认领，无需重复确认。`);
      return;
    }
    if (!claim || claim.state === 'cancelled') {
      await reply('当前没有等待确认的认领请求，请先由执行人回复 `/assign`。');
      return;
    }

    let hours;
    try {
      hours = timing.estimatedHours(issue.body);
    } catch (error) {
      await reply(`认领未开始：${error.message} 请发布者修正后重新回复 \`/confirm\`。`);
      return;
    }

    const claimant = claim.claimant;
    const others = (issue.assignees || []).filter(item => !common.sameUser(item.login, claimant));
    if (others.length) {
      await reply(`认领未完成：该任务已分配给 ${others.map(item => `@${item.login}`).join('、')}，请先移除其他 Assignee。`);
      return;
    }

    let mode = (issue.assignees || []).some(item => common.sameUser(item.login, claimant))
      ? 'assignee'
      : 'comment';
    if (mode === 'comment') {
      try {
        await github.rest.issues.addAssignees({
          owner, repo, issue_number: issueNumber, assignees: [claimant]
        });
        const refreshed = await github.rest.issues.get({owner, repo, issue_number: issueNumber});
        if ((refreshed.data.assignees || []).some(item => common.sameUser(item.login, claimant))) {
          mode = 'assignee';
        } else {
          core?.warning?.(`GitHub did not assign ${claimant}; using comment-based claim`);
        }
      } catch (error) {
        if (!isAssigneeFallback(error)) {
          await reply(`认领未开始：无法设置 Assignee（${error.status || 'error'}）：${error.message}`);
          core?.setFailed?.(`addAssignees failed: ${error.message}`);
          return;
        }
        // Community accounts are not assignable without collaborator permission.
        core?.warning?.(`无法将 @${claimant} 设为 Assignee（${error.status || 'error'}）：${error.message}`);
      }
    }

    const confirmed = deadline.makeClaim({
      claimant,
      state: 'confirmed',
      mode,
      hours,
      start: comment.created_at,
      requestedAt: claim.requestedAt
    });
    const modeNote = mode === 'comment'
      ? 'GitHub 未允许把该账号设为 Assignee，本流程已用评论记录认领；DDL 与 `/complete` 均以该记录为准。'
      : '认领已同步为 GitHub Assignee。';
    await reply([
      deadline.claimMarker(confirmed),
      `认领已确认：@${claimant} 现为该任务的执行人。`,
      `成功认领时间：\`${timing.format(confirmed.claimedAt)}\`；预估工时：${hours} 小时（每天 8 小时）。`,
      `截止时间（DDL）：\`${timing.format(confirmed.deadline)}\`（北京时间 UTC+8）。`,
      '非工作时间和休息日不计时；认领后修改预估工时不会自动改变此 DDL。',
      modeNote
    ].join('\n'));
    await common.applyStateLabel({github, context, core}, 'in-progress');
    return;
  }

  if (command === 'unclaim') {
    if (!claim || claim.state === 'cancelled') {
      await reply('当前没有可取消的认领。');
      return;
    }
    if (!common.sameUser(actor, claim.claimant)) {
      await reply(`只有当前执行人 @${claim.claimant} 可以取消认领；发布者可使用 \`/abandon\`。`);
      return;
    }
    if (complete) {
      await reply('任务已提交完成，不能取消认领；如需返工请由维护者 `/request-changes`。');
      return;
    }

    const cancelled = deadline.makeClaim({
      claimant: claim.claimant,
      state: 'cancelled',
      start: comment.created_at,
      requestedAt: claim.requestedAt,
      reason: argument || undefined
    });
    await reply(`${deadline.claimMarker(cancelled)}\n@${claim.claimant} 已取消认领，任务重新开放。`);
    if (claim.mode === 'assignee') {
      try {
        await github.rest.issues.removeAssignees({
          owner, repo, issue_number: issueNumber, assignees: [claim.claimant]
        });
      } catch (error) {
        core?.warning?.(`无法移除 Assignee：${error.message}`);
      }
    }
    await common.applyStateLabel({github, context, core}, 'open');
    return;
  }

  if (command === 'abandon') {
    if (!common.sameUser(actor, author) && !common.isMaintainer(actor, maintainers)) {
      await reply(`只有 Issue 发布者 @${author} 或 ACT4 维护者可以使用 \`/abandon\`。`);
      return;
    }
    if (abandoned) {
      await reply('该任务已被放弃。');
      return;
    }
    if (!argument) {
      await reply('请说明放弃原因，例如 `/abandon 上游 Issue 已关闭`。');
      return;
    }

    const record = {
      version: 1,
      by: actor,
      at: new Date(comment.created_at).toISOString(),
      reason: argument
    };
    await reply(`${common.marker(common.MARKER.abandoned, record)}\n任务已放弃并关闭：${argument}`);
    await common.applyStateLabel({github, context, core}, 'abandoned');
    await github.rest.issues.update({
      owner, repo, issue_number: issueNumber, state: 'closed', state_reason: 'not_planned'
    });
  }
};
