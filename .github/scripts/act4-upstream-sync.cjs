const common = require('./act4-task-common.cjs');
const timing = require('./task-deadline.cjs');
const api = require('./act4-upstream-api.cjs');

const STATE_TEXT = {
  open: '审查中',
  merged: '已合并',
  closed: '已关闭（未合并）',
  missing: '无法访问',
  unknown: '状态未知'
};

function statusBody(status) {
  const rows = status.prs.map(pr => {
    const title = (pr.title || '').replace(/\|/g, '\\|');
    return `| [#${pr.number}](${pr.url}) | ${STATE_TEXT[pr.state] || pr.state} | ${title} |`;
  });
  return [
    common.marker(common.MARKER.status, status),
    '## 上游 PR 状态',
    '',
    '| PR | 状态 | 标题 |',
    '| --- | --- | --- |',
    ...rows,
    '',
    `最后检查：\`${timing.format(status.checkedAt)}\`（北京时间 UTC+8）。全部合并后本任务自动关闭。`
  ].join('\n');
}

async function loadIssues({github, context, issueNumber}) {
  if (issueNumber) {
    const issue = (await github.rest.issues.get({
      owner: context.repo.owner,
      repo: context.repo.repo,
      issue_number: issueNumber
    })).data;
    return [issue];
  }
  return github.paginate(github.rest.issues.listForRepo, {
    owner: context.repo.owner,
    repo: context.repo.repo,
    state: 'open',
    per_page: 100
  });
}

module.exports = async ({github, context, core, issueNumber, fetchImpl}) => {
  const owner = context.repo.owner;
  const repo = context.repo.repo;
  const issues = await loadIssues({github, context, issueNumber});

  for (const issue of issues) {
    if (!common.isAct4Issue(issue)) continue;

    const comments = await github.paginate(github.rest.issues.listComments, {
      owner,
      repo,
      issue_number: issue.number,
      per_page: 100
    });
    const registration = common.latestMarker(comments, common.MARKER.upstream)?.value;
    if (!registration?.prs?.length) continue;

    const previous = common.latestMarker(comments, common.MARKER.status)?.value || null;
    const prs = [];
    let rateLimited = false;
    for (const entry of registration.prs) {
      try {
        const pull = await api.getUpstreamPull(entry.number, {fetchImpl});
        prs.push({
          number: entry.number,
          url: entry.url,
          state: pull.merged_at ? 'merged' : pull.state,
          title: pull.title || '',
          author: pull.user?.login || '',
          mergedAt: pull.merged_at || null
        });
      } catch (error) {
        if (error.code === 'RATE_LIMIT') {
          rateLimited = true;
          core?.warning?.(`GitHub API 限流，跳过本轮 ACT4 上游同步：${error.message}`);
          break;
        }
        if (error.code === 'NOT_FOUND') {
          prs.push({number: entry.number, url: entry.url, state: 'missing', title: '', author: '', mergedAt: null});
          continue;
        }
        core?.warning?.(`无法查询上游 PR #${entry.number}：${error.message}`);
        prs.push({number: entry.number, url: entry.url, state: 'unknown', title: '', author: '', mergedAt: null});
      }
    }
    if (rateLimited) break;

    const allMerged = prs.length > 0 && prs.every(pr => pr.state === 'merged');
    const anyClosed = prs.some(pr => pr.state === 'closed');
    const status = {
      version: 1,
      checkedAt: new Date().toISOString(),
      allMerged,
      anyClosed,
      prs
    };

    await common.postOrUpdate({
      github,
      context: {...context, payload: {...context.payload, issue}},
      comments,
      name: common.MARKER.status,
      body: statusBody(status)
    });

    if (allMerged) {
      const syncContext = {...context, payload: {...context.payload, issue}};
      const executor = common.latestMarker(comments, common.MARKER.complete)?.value?.executor;
      const total = common.pointsStage(comments, 1)?.total || common.stakePoints(issue.body);
      await common.awardPoints({
        github,
        context: syncContext,
        comments,
        stage: 1,
        total,
        executor,
        trigger: 'review',
        note: total
          ? `内部审查通过，第一阶段 40% 积分已发放：${common.pointShares(total).stage1}/${total}。`
          : '内部审查通过；未能在 Issue 中解析“质押积分”，第一阶段积分未记录。'
      });
      await common.awardPoints({
        github,
        context: syncContext,
        comments,
        stage: 2,
        total,
        executor,
        trigger: 'upstream-merge',
        note: total
          ? `上游 PR 已全部合并，第二阶段 60% 积分已发放：${common.pointShares(total).stage2}/${total}。`
          : '上游 PR 已全部合并；未能在 Issue 中解析“质押积分”，第二阶段积分未记录。'
      });
      await common.applyStateLabel({github, context: syncContext, core}, 'upstream-merged');
      if (issue.state === 'open') {
        await github.rest.issues.createComment({
          owner,
          repo,
          issue_number: issue.number,
          body: `所有已登记的上游 PR 均已合并，ACT4 任务完成，自动关闭。\n${prs.map(pr => `- ${pr.url}`).join('\n')}`
        });
        await github.rest.issues.update({
          owner,
          repo,
          issue_number: issue.number,
          state: 'closed',
          state_reason: 'completed'
        });
      }
      continue;
    }

    if (anyClosed) {
      await common.applyStateLabel({github, context: {...context, payload: {...context.payload, issue}}, core}, 'upstream-closed');
      if (!previous?.anyClosed) {
        await github.rest.issues.createComment({
          owner,
          repo,
          issue_number: issue.number,
          body: '有上游 PR 关闭但未合并。请发布者处理上游反馈后，使用 `/upstream <PR URL...>` 重新登记新的 PR 集合；本任务保持打开。'
        });
      }
      continue;
    }

    await common.applyStateLabel({github, context: {...context, payload: {...context.payload, issue}}, core}, 'upstream-pending');
    if (previous?.anyClosed) {
      await github.rest.issues.createComment({
        owner,
        repo,
        issue_number: issue.number,
        body: '已登记新的上游 PR 集合，任务恢复上游审查跟踪。'
      });
    }
  }
};
