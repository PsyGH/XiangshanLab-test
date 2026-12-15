const common = require('./act4-task-common.cjs');
const timing = require('./task-deadline.cjs');
const upstreamApi = require('./act4-upstream-api.cjs');

const TASK_TYPES = ['非特权测试', '特权测试', '框架与工具', 'DUT 问题修复'];
const DELIVERY_MODES = Object.values(common.DELIVERY);
const READINESS = ['维护者已同意', '已标记 `status: ready-to-work`', '不适用（上游 Issue 任务）'];
const SUBMISSION_MODES = ['团队统一账号提交（贡献者署名）', '贡献者本人账号提交', '不适用（上游 Issue 任务）'];
const IDENTITY = /^[^<>\r\n]+ <[^<>\s]+@[^<>\s]+>$/;
const UPSTREAM_ISSUE = /^https:\/\/github\.com\/riscv\/riscv-arch-test\/issues\/(\d+)\/?$/i;
const TEMPLATE_MARKER = '<!-- act4-template-check -->';

function checkedBoxes(text) {
  return (text.match(/^\s*-\s*\[[xX]\]\s+\S/gm) || []).length;
}

function uncheckedBoxes(text) {
  return (text.match(/^\s*-\s*\[ \]\s+\S/gm) || []).length;
}

module.exports = async ({github, context, core, fetchImpl}) => {
  const issue = context.payload.issue;
  const body = issue.body || '';
  const errors = [];
  const warnings = [];

  if (!common.isAct4Issue(issue)) {
    errors.push('标题必须以 `[ACT4 TASK] ` 开头，并在其后填写任务名称。');
  }

  let maintainers = [];
  try {
    maintainers = common.loadMaintainers();
  } catch (error) {
    errors.push(error.message);
  }
  if (maintainers.length && !common.isMaintainer(issue.user.login, maintainers)) {
    errors.push(`发布者 @${issue.user.login} 不在 \`.github/act4-maintainers.json\` 的维护者列表中，不能发布 ACT4 任务。`);
  }

  function required(label) {
    return common.requiredSection(body, label, errors);
  }

  const taskType = required('任务类型');
  if (taskType && !TASK_TYPES.includes(taskType)) {
    errors.push(`“任务类型”只能是：${TASK_TYPES.join('、')}。`);
  }

  const delivery = required('交付形式');
  if (delivery && !DELIVERY_MODES.includes(delivery)) {
    errors.push(`“交付形式”只能是：${DELIVERY_MODES.join('、')}。`);
  }
  const nonPr = delivery === common.DELIVERY.nonPr;

  required('ACT4 范围');

  const upstreamIssue = common.section(body, '上游 Issue 链接');
  if (!nonPr && (!upstreamIssue || upstreamIssue === '_No response_')) {
    errors.push('“上游 Issue 链接”不能为空。');
  }
  let upstreamNumber = null;
  if (upstreamIssue && upstreamIssue !== '_No response_') {
    const match = upstreamIssue.match(UPSTREAM_ISSUE);
    if (!match) {
      errors.push('“上游 Issue 链接”必须是 `https://github.com/riscv/riscv-arch-test/issues/<n>`。');
    } else {
      upstreamNumber = Number(match[1]);
    }
  }

  const readiness = required('上游准入状态');
  if (readiness && !READINESS.includes(readiness)) {
    errors.push('“上游准入状态”必须确认上游维护者已同意，或上游 Issue 已标记 `status: ready-to-work`；未确认时不要开工。');
  }
  if (nonPr && readiness && readiness !== '不适用（上游 Issue 任务）') {
    errors.push('上游 Issue 任务的“上游准入状态”应选择 `不适用（上游 Issue 任务）`。');
  }
  if (!nonPr && readiness === '不适用（上游 Issue 任务）') {
    errors.push('上游 PR 类任务必须确认上游维护者已同意或已标记 `status: ready-to-work`。');
  }

  required('规范依据');
  required('问题描述与缺口');
  required('任务背景与目标');

  const deliverables = required('交付清单');
  if (deliverables && !/^\s*-\s*\[[ xX]\]\s+\S/m.test(deliverables)) {
    errors.push('“交付清单”至少需要一个 Markdown 子项，例如 `- [ ] 交付物`。');
  }

  required('验证要求');

  const difficulty = required('任务难度');
  if (difficulty && !['低', '中', '高'].includes(difficulty)) {
    errors.push('“任务难度”只能是低、中或高。');
  }

  const hours = required('预估工时');
  if (hours) {
    try {
      timing.estimatedHours(body);
    } catch (error) {
      errors.push(error.message);
    }
  }

  const stake = required('质押积分');
  if (stake && (!/^\d+$/.test(stake) || Number(stake) <= 0)) {
    errors.push('“质押积分”必须是大于 0 的整数。');
  }

  const submission = required('上游提交方式');
  if (submission && !SUBMISSION_MODES.includes(submission)) {
    errors.push(`“上游提交方式”只能是：${SUBMISSION_MODES.join('、')}。`);
  }
  if (nonPr && submission && submission !== '不适用（上游 Issue 任务）') {
    errors.push('上游 Issue 任务的“上游提交方式”应选择 `不适用（上游 Issue 任务）`。');
  }
  if (!nonPr && submission === '不适用（上游 Issue 任务）') {
    errors.push('上游 PR 类任务必须选择团队统一账号提交或贡献者本人账号提交。');
  }

  const identity = common.section(body, '贡献者 Git 身份');
  const identityValue = identity === '_No response_' ? '' : identity;
  if (submission?.startsWith('团队统一账号') && !identityValue) {
    errors.push('选择团队统一账号提交时，“贡献者 Git 身份”必须填写为 `姓名 <邮箱>`。');
  }
  if (identityValue && !IDENTITY.test(identityValue)) {
    errors.push('“贡献者 Git 身份”必须写成 `姓名 <邮箱>`。');
  }

  const coauthors = common.section(body, '协作者 Co-authored-by');
  if (coauthors && coauthors !== '_No response_') {
    const entries = coauthors.split(/[,，;；\n]+/).map(item => item.trim()).filter(Boolean);
    for (const entry of entries) {
      if (!IDENTITY.test(entry)) {
        errors.push(`“协作者 Co-authored-by”中的 “${entry}” 必须写成 \`姓名 <邮箱>\`。`);
      }
    }
  }

  required('AI 使用声明');

  const confirmations = common.section(body, '发布者确认');
  if (!confirmations) {
    errors.push('“发布者确认”不能为空。');
  } else {
    const unchecked = uncheckedBoxes(confirmations);
    const checked = checkedBoxes(confirmations);
    if (unchecked > 0) {
      errors.push(`“发布者确认”还有 ${unchecked} 项未勾选。`);
    }
    if (checked < 6) {
      errors.push('“发布者确认”需要勾选全部 6 项。');
    }
  }

  if (upstreamNumber) {
    try {
      const upstream = await upstreamApi.getUpstreamIssue(upstreamNumber, {fetchImpl});
      if (upstream?.state === 'closed') {
        warnings.push(`上游 Issue #${upstreamNumber} 已关闭，请确认它确实同意该改动。`);
      }
    } catch (error) {
      if (error.code === 'NOT_FOUND') {
        errors.push(`上游 Issue #${upstreamNumber} 不存在或不是公开 Issue。`);
      } else {
        warnings.push(`暂时无法核验上游 Issue #${upstreamNumber}（${error.message}），请在发布时人工确认。`);
      }
    }
  }

  for (const warning of warnings) core?.warning?.(warning);

  const result = errors.length
    ? [
        `${TEMPLATE_MARKER}`,
        '## ACT4 任务模板检测未通过',
        '',
        ...errors.map(error => `- ${error}`),
        ...(warnings.length ? ['', '提示：', ...warnings.map(warning => `- ${warning}`)] : []),
        '',
        '请编辑 Issue 修正以上内容，CI 会自动重新检测。'
      ].join('\n')
    : [
        `${TEMPLATE_MARKER}`,
        '## ACT4 任务模板检测通过',
        '',
        '标题、必填字段、上游准入状态和发布者身份均符合规范。',
        ...(warnings.length ? ['', '提示：', ...warnings.map(warning => `- ${warning}`)] : [])
      ].join('\n');

  const comments = await github.paginate(github.rest.issues.listComments, {
    owner: context.repo.owner,
    repo: context.repo.repo,
    issue_number: issue.number,
    per_page: 100
  });
  const previous = comments.find(comment =>
    comment.user?.type === 'Bot' && (comment.body || '').includes(TEMPLATE_MARKER)
  );
  if (previous) {
    await github.rest.issues.updateComment({
      owner: context.repo.owner,
      repo: context.repo.repo,
      comment_id: previous.id,
      body: result
    });
  } else {
    await github.rest.issues.createComment({
      owner: context.repo.owner,
      repo: context.repo.repo,
      issue_number: issue.number,
      body: result
    });
  }

  if (errors.length) core.setFailed(errors.join('\n'));
};
