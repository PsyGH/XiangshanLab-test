'use strict';
const {makeApi, LABELS, isReview, isInvestigation, hasManagedLabel, FOLLOWUP} = require('./task.cjs');
const {ensureDemo} = require('./demo.cjs');

async function setupLabels(github, repo) {
  const api = github.rest.issues;
  const labels = await github.paginate(api.listLabelsForRepo, {...repo, per_page:100});
  for (const [key,[description,color]] of Object.entries(LABELS)) {
    const name = `act4/${key}`;
    if (!labels.some(l => l.name === name)) await api.createLabel({...repo,name,description,color});
  }
}

async function run({github, context, core}) {
  const {repo, payload, eventName} = context;
  const api = makeApi(github,context,core);
  const init = eventName === 'push' || (eventName === 'workflow_dispatch' && payload.inputs?.action === 'demo');
  await setupLabels(github,repo);
  if (init) {
    const demos = await ensureDemo({github,context});
    for (const item of demos) {
      if (item.state !== 'closed') await api.process(item.number);
    }
    if (demos.length === 2) {
      const links = demos.map((d,i) => {
        const label = i === 0 ? 'FMUL.S' : 'FADD.S';
        const hours = d.body.match(/^### 预估工时\s+([0-9.]+)/m)?.[1];
        const subtask = d.body.match(/^### 子任务编号\s+(\d+)/m)?.[1];
        const length = (subtask === undefined ? '' : ` · 子任务 ${subtask}`) + (hours ? ` · ${hours} 小时` : '');
        return `[${label} · #${d.number}${length}](https://github.com/${repo.owner}/${repo.repo}/issues/${d.number})`;
      });
      const marker = '<!-- act4-demo-links -->';
      const allReviews = `https://github.com/${repo.owner}/${repo.repo}/issues?q=is%3Aissue%20label%3Aact4%2Freview-task`;
      const block = `${marker}\n[全部 Review 任务](${allReviews}) · **演练入口**：${links.join(' · ')}\n${marker}`;
      const {data:file} = await github.rest.repos.getContent({...repo,path:'README.md',ref:payload.repository.default_branch});
      const text = Buffer.from(file.content,'base64').toString('utf8');
      const parts = text.split(marker);
      const patched = parts.length===3 ? parts[0]+block+parts[2] : text;
      if (text !== patched) {
        await github.rest.repos.createOrUpdateFileContents({...repo,path:'README.md',sha:file.sha,
          message:'docs: link the Review task list and rehearsal issues',branch:payload.repository.default_branch,
          content:Buffer.from(patched).toString('base64')});
      }
    }
  }
  // A single worker reconciles all open tasks in this pilot, so rapid comments
  // across different tasks cannot be lost if Actions replaces a pending run.
  const state = init || ['schedule','workflow_dispatch','label'].includes(eventName) ? 'all' : 'open';
  const items = await github.paginate(github.rest.issues.listForRepo,{...repo,state,per_page:100});
  const ids = new Set(items.filter(i=>!i.pull_request && (isReview(i) || isInvestigation(i) ||
    i.title.startsWith(FOLLOWUP) || hasManagedLabel(i))).map(i=>i.number));
  if (payload.issue && !payload.issue.pull_request) ids.add(payload.issue.number);
  const failures = [];
  for (const id of ids) {
    try { await api.process(id); }
    catch (err) { failures.push(id); core.error(`任务 #${id} 同步失败：${err.message}`); }
  }
  if (failures.length) core.setFailed(`请重试任务：${failures.join(', ')}`);
}
module.exports = {run,setupLabels};
