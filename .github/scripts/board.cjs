'use strict';

const REPO = 'PsyGH/XiangshanLab-test';
const TITLE = '[ACT4] 社区任务大厅';
const MARKER = '<!-- act4-community-board:v1 -->';
const HOME = `https://github.com/${REPO}`;
const CREATE_REVIEW = `${HOME}/issues/new?template=review.yml`;
// The redirect domain avoids a new cross-reference on each individual task.
const LINK = `https://redirect.github.com/${REPO}`;
const STATES = {
  available: '待认领', pending: '待确认', active: '进行中', review: '待验收',
  ready: '待合并', changes: '待补充', completed: '已完成', closed: '已关闭',
  invalid: '待修正', unconfigured: '待配置',
};
const search = query => `${HOME}/issues?q=${encodeURIComponent(`is:issue ${query}`)}`;
const allTasks = 'label:act4/review-task,act4/issue';

function text(value, limit = 40) {
  const chars = Array.from(String(value || '').replace(/\s+/g, ' ').trim());
  const short = chars.length > limit ? chars.slice(0, limit - 1).join('') + '…' : chars.join('');
  // Render titles as plain table text, even if they contain Markdown, HTML,
  // mentions, URLs or GitHub issue shorthand.
  return short.replace(/@/g, '＠').replace(/#/g, '＃').replace(/\bGH-(?=\d)/gi, 'GH‑')
    .replace(/[&<>|`*~_[\]\\:]/g, ch => `&#${ch.charCodeAt(0)};`);
}

function deadline(ms) {
  if (!Number.isFinite(ms)) return '—';
  const local = new Date(ms + 8 * 3600000).toISOString();
  return `${local.slice(0, 10)}<br>${local.slice(11, 16)}`;
}

function row(item, available) {
  const {number, type, title, hours, dir, claimant, status, due, pr} = item;
  const id = `[ACT4-${number}](${LINK}/issues/${number})`;
  const task = `${id} · ${type}<br>${text(title) || '查看任务范围'}`;
  if (available) {
    const path = dir ? `<code>${text(dir.replace(/^ACT4-Contribution\//, ''), 90)}</code>` : '见任务单';
    return `| ${task} | ${hours ? `${hours} 小时` : '—'} | ${path} |`;
  }
  const delivery = pr ? `[PR ${pr}](${LINK}/pull/${pr})` : '—';
  return `| ${task} | ${STATES[status]} | ${text(claimant) || '—'} | ${deadline(due)} | ${delivery} |`;
}

function render(items) {
  const pick = (...statuses) => items.filter(i => statuses.includes(i.status)).sort((a, b) => b.number - a.number);
  const available = pick('available');
  const active = pick('pending', 'active');
  const review = pick('changes', 'review', 'ready');
  const waiting = pick('invalid', 'unconfigured');
  const archived = pick('completed', 'closed');
  const lines = [MARKER,
    `**[待认领](${search('is:open label:act4/available')})**　·　[我的任务](${search(`is:open ${allTasks} assignee:@me`)})　·　[全部任务](${search(allTasks)})　·　[创建 Review 任务（仅限授权成员）](${CREATE_REVIEW})`,
    '## 任务概览',
    '| 🟢 待认领 | 🔵 认领与执行 | 🟣 验收中 | ✅ 已完成 |\n| :---: | :---: | :---: | :---: |\n' +
      `| **${available.length}** | **${active.length}** | **${review.length}** | **${pick('completed').length}** |`,
    '> 点击任务编号查看范围和要求，在对应任务单评论 `/assign`。发布人 `/confirm` 后开始计时。\n' +
    '> 任务进度由机器人根据 Issue 和交付 PR 自动更新。所有截止时间均为北京时间。',
  ];
  // Keep the newest tasks visible and leave room for headings and overflow links
  // below GitHub's issue-body limit. Counts always describe the complete list.
  let remaining = 58000;
  function section(title, list, open = false, fold = false) {
    if (!list.length && !open) return;
    const heading = `${title} · ${list.length}`;
    lines.push(fold ? `<details>\n<summary>${heading}</summary>` : `## ${heading}`);
    if (!list.length) { lines.push('暂时没有可认领的任务。'); return; }
    if (open) lines.push('交付目录相对于 `ACT4-Contribution/`，同一上游 PR 下的子任务可分别认领。');
    const rows = [];
    for (const item of list) {
      const line = row(item, open);
      if (line.length + 1 > remaining) break;
      remaining -= line.length + 1;
      rows.push(line);
    }
    if (rows.length) {
      const header = open ? '| 任务与类别 | 预估工时 | 交付目录 |\n| --- | --- | --- |' :
        '| 任务与类别 | 状态 | 负责人 | 截止时间 | 交付 PR |\n| --- | --- | --- | --- | --- |';
      lines.push([header, ...rows].join('\n'));
    }
    if (rows.length < list.length) lines.push(`另有 ${list.length - rows.length} 项，见[全部任务](${search(allTasks)})。`);
    if (fold) lines.push('</details>');
  }
  section('待认领', available, true);
  section('认领与执行', active);
  section('验收与补充', review);
  section('待发布人处理', waiting);
  section('已完成与已关闭', archived, false, true);
  return lines.join('\n\n');
}

async function syncBoard({github, repo, items, all}) {
  if (`${repo.owner}/${repo.repo}`.toLowerCase() !== REPO.toLowerCase()) return null;
  const issues = github.rest.issues;
  all ??= await github.paginate(issues.listForRepo, {...repo, state:'all', per_page:100});
  let board = all.find(i => !i.pull_request && i.user?.login === 'github-actions[bot]' &&
    i.body?.split(/\r?\n/, 1)[0] === MARKER);
  const body = render(items.filter(i => i.number !== board?.number && ['Issue', 'Review'].includes(i.type)));
  if (!board) {
    ({data:board} = await issues.create({...repo, title:TITLE, body}));
  } else if (board.state === 'closed' || board.title !== TITLE || board.body !== body) {
    await issues.update({...repo, issue_number:board.number, title:TITLE, body, state:'open'});
  }
  return {number:board.number, html_url:board.html_url};
}

module.exports = {syncBoard, CREATE_REVIEW};
