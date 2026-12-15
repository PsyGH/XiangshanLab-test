const common = require('./act4-task-common.cjs');
const deadline = require('./act4-task-deadline.cjs');
const timing = require('./task-deadline.cjs');

module.exports = async ({github, context, core, now}) => {
  const owner = context.repo.owner;
  const repo = context.repo.repo;
  const current = now ? new Date(now) : new Date();
  const issues = await github.paginate(github.rest.issues.listForRepo, {
    owner,
    repo,
    state: 'open',
    per_page: 100
  });

  for (const issue of issues) {
    if (!common.isAct4Issue(issue)) continue;

    const comments = await github.paginate(github.rest.issues.listComments, {
      owner,
      repo,
      issue_number: issue.number,
      per_page: 100
    });
    const claim = deadline.confirmedClaim(comments);
    if (!claim || !deadline.needsReminder(claim, comments, current)) continue;

    const marker = deadline.reminderMarker(claim);
    await github.rest.issues.createComment({
      owner,
      repo,
      issue_number: issue.number,
      body: `${marker}\n@${claim.claimant}，距离 ACT4 任务 DDL 已不足 2 小时。\n截止时间：\`${timing.format(claim.deadline)}\`（北京时间 UTC+8），请及时回复 \`/complete\` 提交交付物。\n上游审查等待时间不计入本 DDL。`
    });
  }
};
