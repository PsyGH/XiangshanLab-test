'use strict';
const {makeApi, LABELS, isReview, isInvestigation, isTeam, hasManagedLabel, FOLLOWUP} = require('./task.cjs');
const {ensureDemo, isDemo} = require('./demo.cjs');
const {syncBoard} = require('./board.cjs');
const {reviewDir} = require('./delivery.cjs');

async function setupLabels(github, repo) {
  const api = github.rest.issues;
  const labels = await github.paginate(api.listLabelsForRepo, {...repo, per_page:100});
  for (const [key,[description,color]] of Object.entries(LABELS)) {
    const name = `act4/${key}`;
    if (!labels.some(l => l.name === name)) await api.createLabel({...repo,name,description,color});
  }
}

async function updateReadme(github, repo, payload, demos, board) {
  const links = demos.map((d,i) => {
    const label = i === 0 ? 'FMUL.S' : 'FADD.S';
    const hours = d.body.match(/^### 预估工时\s+([0-9.]+)/m)?.[1];
    const subtask = d.body.match(/^### 子任务编号\s+(\d+)/m)?.[1];
    const length = (subtask === undefined ? '' : ` · 子任务 ${subtask}`) + (hours ? ` · ${hours} 小时` : '');
    return `[${label} · #${d.number}${length}](https://github.com/${repo.owner}/${repo.repo}/issues/${d.number})`;
  });
  const marker = '<!-- act4-demo-links -->';
  const allReviews = `https://github.com/${repo.owner}/${repo.repo}/issues?q=is%3Aissue%20label%3Aact4%2Freview-task`;
  const block = `${marker}\n**[社区任务大厅](${board.html_url})** · [全部 Review 任务](${allReviews}) · **演练入口**：${links.join(' · ')}\n${marker}`;
  const {data:file} = await github.rest.repos.getContent({...repo,path:'README.md',ref:payload.repository.default_branch});
  const text = Buffer.from(file.content,'base64').toString('utf8');
  const parts = text.split(marker);
  const patched = parts.length===3 ? parts[0]+block+parts[2] : text;
  if (text !== patched) {
    await github.rest.repos.createOrUpdateFileContents({...repo,path:'README.md',sha:file.sha,
      message:'docs: link the live ACT4 task board and rehearsal issues',branch:payload.repository.default_branch,
      content:Buffer.from(patched).toString('base64')});
  }
}

function boardItem(issue, state) {
  const {number, node_id:nodeId} = issue;
  const title = issue.title.replace(/^\[TASK\] (?:Review|Issue): |^\[ACT4 TASK\] \[Review\] /, '');
  if (isInvestigation(issue) && isTeam(issue.user.login)) {
    return {number,nodeId,title,type:'Issue',status:issue.state === 'closed' ? 'closed' : 'unconfigured'};
  }
  if (!isReview(issue) || (!isTeam(issue.user.login) && !isDemo(issue))) return;
  if (!state && issue.state !== 'closed') return;
  return {number,nodeId,title,type:'Review',status:state?.status || 'closed',claimant:state?.claimant,
    due:state?.due,pr:state?.pr,hours:state?.spec?.hours,dir:state?.spec ? reviewDir(state.spec) : undefined};
}

async function run({github, context, core}) {
  const {repo, payload, eventName} = context;
  const api = makeApi(github,context,core);
  const init = eventName === 'push' || (eventName === 'workflow_dispatch' && payload.inputs?.action === 'demo');
  await setupLabels(github,repo);
  const demos = init ? await ensureDemo({github,context}) : [];
  // Use one consistent snapshot for the hall and Projects, including completed tasks.
  const all = await github.paginate(github.rest.issues.listForRepo,{...repo,state:'all',per_page:100});
  const tasks = new Map(all.filter(i=>!i.pull_request && (isReview(i) || isInvestigation(i) ||
    i.title.startsWith(FOLLOWUP) || hasManagedLabel(i))).map(i=>[i.number,i]));
  for (const demo of demos) tasks.set(demo.number,demo);
  const failures = [], items = [];
  for (const [id, issue] of tasks) {
    try {
      const state = await api.process(id);
      const item = boardItem(issue,state);
      if (item) items.push(item);
    } catch (err) { failures.push(id); core.error(`任务 #${id} 同步失败：${err.message}`); }
  }
  if (failures.length) return core.setFailed(`请重试任务：${failures.join(', ')}`);
  const board = await syncBoard({github, repo, items, all});
  if (board && demos.length === 2) await updateReadme(github,repo,payload,demos,board);
  if (board) core.info?.(`社区任务大厅：${board.html_url}（${items.length} 项任务）`);
  return items;
}
module.exports = {run,setupLabels};
