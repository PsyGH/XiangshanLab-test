'use strict';
const {createHash} = require('node:crypto');
const {maintainers} = require('../act4-maintainers.json');
const {validateDelivery, reviewSummary} = require('./delivery.cjs');
const {isDemo} = require('./demo.cjs');
const BOT = 'github-actions[bot]';
const timing = require('./task-deadline.cjs');
const PREFIX = '[TASK] Review: ';
const LEGACY = '[ACT4 TASK] [Review] ';
const isReview = issue => issue.title.startsWith(PREFIX) || issue.title.startsWith(LEGACY);
const FOLLOWUP = '[ACT4 上游 Review] ';
const STATUSES = {
  available: ['待认领', '238636'], pending: ['待确认', 'f9d0c4'], active: ['进行中', '0969da'],
  review: ['待验收', '8250df'], changes: ['待补充', 'cc5511'], ready: ['待合并', '1a7f37'],
  completed: ['已完成', '006b75'], invalid: ['待修正', 'b60205'], followup: ['上游跟进', '5319e7'],
};
const same = (a,b) => Boolean(a && b) && a.toLowerCase() === b.toLowerCase();
const isTeam = login => maintainers.some(name => same(name,login));
const chinaTime = ms => new Date(ms + 8 * 3600000).toISOString().slice(0,16).replace('T',' ') + '（北京时间）';
const names = ['01 香山 RTL 场景分析','02 ACT4 测试形式化描述','03 上游评审意见'];
const DAY = 86400000;

function parseForm(body, legacy = false) {
  const sections = new Map();
  const errors = [];
  for (const block of (body || '').replace(/\r/g,'').split(/^### /m).slice(1)) {
    const [title,...lines] = block.split('\n');
    const key = title.trim();
    if (sections.has(key)) errors.push('表单标题重复，请保留每个字段一次。');
    sections.set(key,lines.join('\n').trim());
  }
  const section = key => sections.get(key) || '';
  const upstream = section('上游 PR').match(/^https:\/\/github\.com\/riscv\/riscv-arch-test\/pull\/([1-9]\d{0,8})\/?$/i)?.[1];
  if (!upstream) errors.push('请填写完整的 riscv/riscv-arch-test 上游 PR 链接。');
  const sha = section('评审版本').toLowerCase();
  if (!/^[a-f0-9]{40}$/.test(sha)) errors.push('评审版本应为 40 位提交 SHA。');
  if (!['指定部分','整个 PR'].includes(section('范围类型'))) errors.push('请选择范围类型。');
  for (const key of ['任务范围','香山验证条件']) {
    if (!section(key) || section(key) === '_No response_') errors.push(`请填写「${key}」。`);
  }
  function integer(key,max) {
    const raw = section(key);
    if (!/^[1-9]\d*$/.test(raw) || Number(raw) > max) errors.push(`「${key}」应为 1 至 ${max} 的整数。`);
    return Number(raw);
  }
  if (legacy && section('期限（天）')) {
    const days = integer('期限（天）',180);
    const points = integer('任务积分',10000);
    const fingerprint = createHash('sha256').update(JSON.stringify([upstream,sha,days,points,
      section('范围类型'),section('任务范围'),section('香山验证条件'),section('对比基线与参考资料')])).digest('hex');
    return {errors, spec:{upstream:Number(upstream),sha,days,hours:days*8,points,fingerprint}};
  }
  const points = integer('质押积分',Number.MAX_SAFE_INTEGER);
  const level = section('任务难度');
  if (!['低','中','高'].includes(level)) errors.push('请选择任务难度。');
  let hours;
  try { hours = timing.estimatedHours(body); } catch (err) { errors.push(err.message); }
  const checklist = section('交付清单').replace(/\[[xX]\]/g,'[ ]');
  if ((checklist.match(/^\s*[-*] \[ \] \S/gm) || []).length < 3) errors.push('请在交付清单列出三份 Review 材料。');
  const fingerprint = createHash('sha256').update(JSON.stringify([upstream,sha,hours,points,level,checklist,
    section('范围类型'),section('任务范围'),section('香山验证条件'),section('对比基线与参考资料')])).digest('hex');
  return {errors, spec:{upstream:Number(upstream),sha,hours,points,fingerprint}};
}

// Only a comment written by our Actions bot may hold the task record.
function record(comments, number) {
  for (const c of comments) {
    if (c.user.login !== BOT) continue;
    const m = c.body?.match(/^<!-- act4-review-v1:([A-Za-z0-9+/=]+) -->/);
    if (!m) continue;
    const state = JSON.parse(Buffer.from(m[1],'base64').toString('utf8'));
    if (state.number === number) return {comment:c, state};
  }
  return {state:{number, cursor:0}};
}

function statusBody(s) {
  const encoded = Buffer.from(JSON.stringify(s)).toString('base64');
  const text = [`<!-- act4-review-v1:${encoded} -->`, `### ACT4 Review · ${STATUSES[s.status][0]}`];
  if (s.spec) text.push(`上游 PR：riscv/riscv-arch-test#${s.spec.upstream} · 本单 ${s.spec.points} 分 · 预估工时 ${s.spec.hours ?? s.spec.days*8} 小时`);
  if (s.claimant) text.push(`认领人：@${s.claimant}` + (s.due ? ` · 截止：${chinaTime(s.due)}` : ''));
  if (s.status === 'available') text.push('任务模板检测通过。评论 `/assign` 申请认领，发布人确认并设置 Assignee 后开始计时。');
  if (s.status === 'pending') text.push('等待发布人评论 `/confirm`。如需取消，请评论 `/unclaim`。');
  if (s.due && !s.award) {
    text.push(`交付目录：\`external-contribution-project/ACT4/review/PR-${s.spec.upstream}/task-${s.number}/\``);
    if (!s.pr) text.push(`提交三份文档后，在交付 PR 正文独立写一行 \`Refs #${s.number}\`，附上游完整 SHA。回到这里评论 \`/complete #交付PR号\`。`);
  }
  if (s.pr && s.summary) {
    text.push(`交付 PR：#${s.pr} · 版本 \`${s.head.slice(0,10)}\` · 当前批准：${s.summary.approved.length} / 2`);
    text.push(['| 交付项 | 核对结果 |','| --- | --- |',...names.map((n,i)=>`| ${n} | ${s.summary.items[i]} |`)].join('\n'));
    if (s.status === 'ready') text.push('三项通过，已获两人批准。请维护者合并上述版本。');
    else if (!s.award) text.push(`修改意见见交付 PR。新提交需重新审核。可评论 \`/sync\` 刷新状态。`);
  }
  if (s.notice && !s.award) text.push(s.notice);
  if (s.award) text.push(`已合并 #${s.pr}。@${s.claimant} 获得 **${s.award.points} 演练积分**（记录号：task-${s.number}）。无需等待上游回复。`);
  return text.join('\n\n');
}

function makeApi(github, context) {
  const repo = context.repo;
  const {issues,pulls} = github.rest;
  const list = (fn,params) => github.paginate(fn, {...repo, per_page:100, ...params});
  return {
    async inspect(s, n) {
      const args = {...repo, pull_number:n};
      const {data:pr} = await pulls.get(args);
      const files = await list(pulls.listFiles,args);
      const errors = validateDelivery({pr, files, task:{...s.spec, number:s.number, claimant:s.claimant},
        repo:`${repo.owner}/${repo.repo}`, defaultBranch:context.payload.repository.default_branch});
      if (errors.length) return {errors,pr};
      const reviews = await list(pulls.listReviews,args);
      // Reviews made after the merge are not retroactive approval for this task.
      const eligible = pr.merged_at ? reviews.filter(r=>r.submitted_at && Date.parse(r.submitted_at)<=Date.parse(pr.merged_at)) : reviews;
      const summary = reviewSummary({reviews:eligible,head:pr.head.sha,claimant:s.claimant,maintainers});
      return {errors, pr, summary};
    },
    async label(issue, status) {
      const current = issue.labels.map(l=>l.name);
      const desired = `act4/${status}`;
      if (!current.includes(desired)) await issues.addLabels({...repo,issue_number:issue.number,labels:[desired]});
      for (const key of Object.keys(STATUSES)) {
        if (key !== status && current.includes(`act4/${key}`)) {
          await issues.removeLabel({...repo, issue_number:issue.number, name:`act4/${key}`});
        }
      }
    },
    async process(number, now = Date.now()) {
      const params = {...repo, issue_number:number};
      const {data:issue} = await issues.get(params);
      if (issue.pull_request) return;
      if (issue.title.startsWith(FOLLOWUP)) {
        if (isTeam(issue.user.login)) await this.label(issue,'followup');
        return;
      }
      if (!isReview(issue)) return;
      const comments = await list(issues.listComments,params);
      const {comment,state:s} = record(comments,number);
      const post = body => issues.createComment({...params,body});
      if (!isTeam(issue.user.login) && !isDemo(issue)) {
        if (issue.state === 'open') {
          await post('Review 任务由团队统一发布。请从仓库首页的待认领任务中选择，在对应任务下评论 `/assign`。');
          await issues.update({...params,state:'closed',state_reason:'not_planned'});
        }
        return;
      }
      if (!s.award) {
        const publisher = isDemo(issue) ? repo.owner : issue.user.login;
        const {errors,spec} = parseForm(issue.body,issue.title.startsWith(LEGACY));
        if (issue.title.trim() === PREFIX.trim()) errors.push('请在标题中写明本次评审的范围。');
        if (s.claimant && s.spec.fingerprint !== spec.fingerprint) {
          errors.push('认领后任务内容发生变化，验收已暂停。请维护者恢复原表单；如需改范围，请退领后再修改。');
        }
        if (issue.state === 'closed' && !s.claimant) return;
        if (s.claimant && s.spec.days && !s.spec.hours) s.spec.hours = s.spec.days * 8;
        if (!s.claimant && !errors.length) s.spec = spec;
        // Commands are consumed in order, even when a burst of events is coalesced.
        for (const c of comments) {
          if (c.id <= s.cursor || c.user.type === 'Bot' || c.user.login === BOT) continue;
          const command = (c.body || '').trim().match(/^\/(assign|confirm|unclaim|sync|complete)(?:[ \t]+#([1-9]\d{0,8}))?$/i);
          if (!command || (command[2] && command[1].toLowerCase() !== 'complete')) continue;
          s.cursor = c.id;
          const op = command[1].toLowerCase();
          const actor = c.user.login;
          const mine = same(actor,s.claimant);
          const team = isTeam(actor);
          const reply = msg => post(`@${actor} ${msg}`);
          if (op === 'sync') continue;
          if (op === 'unclaim') {
            if (!s.claimant || (!mine && !team) || s.pr) await reply('仅认领人或维护者可在交付前退领。');
            else {
              delete s.claimant; delete s.due; delete s.reminder; delete s.claimedAt;
              if (issue.assignees?.some(a=>same(a.login, s.assigned))) {
                await issues.removeAssignees({...params,assignees:[s.assigned]});
                issue.assignees = issue.assignees.filter(a=>!same(a.login,s.assigned));
              }
              delete s.assigned;
            }
            continue;
          }
          if (errors.length) { await reply('请先由团队修正任务表单。'); continue; }
          if (op === 'assign') {
            if (issue.assignees?.length || s.due) { await reply('该任务已经分配，请选择其他待认领任务。'); continue; }
            if (s.claimant) { await reply(`@${s.claimant} 的认领申请正在等待发布人确认。`); continue; }
            s.claimant = actor;
            await post(`<!-- task-assignment:pending claimant=${actor} -->\n@${publisher}，@${actor} 请求认领该任务。请回复 \`/confirm\` 确认。`);
          } else if (op === 'confirm') {
            if (!same(actor,publisher)) { await reply(`只有本单发布人 @${publisher} 可以确认认领。`); continue; }
            if (!s.claimant || s.due) { await reply('当前没有等待确认的认领申请。'); continue; }
            const candidate = s.claimant;
            const conflict = issue.assignees?.some(a=>!same(a.login,candidate));
            let assigned = false;
            if (!conflict) {
              try {
                if (!issue.assignees?.some(a=>same(a.login,candidate))) {
                  await issues.addAssignees({...params,assignees:[candidate]});
                }
                const {data:fresh} = await issues.get(params);
                issue.assignees = fresh.assignees;
                assigned = fresh.assignees.length === 1 && same(fresh.assignees[0].login,candidate);
              } catch (err) {
                if (![403,422].includes(err.status)) throw err;
              }
            }
            if (!assigned) {
              delete s.claimant;
              const reason = conflict ? '任务已有其他执行人，请发布人核对。' : '请确认该同学具有仓库协作权限后重新评论 `/assign`。';
              await post(`<!-- task-assignment:failed claimant=${candidate} -->\n未能将 @${candidate} 设为 Assignee，尚未开始计时。${reason}`);
              continue;
            }
            const confirmed = timing.makeRecord(candidate,s.spec.hours,new Date(now));
            s.assigned = candidate;
            s.claimedAt = confirmed.claimedAt;
            s.due = Date.parse(confirmed.deadline);
            await post(`<!-- task-assignment:resolved claimant=${candidate} -->\n${timing.recordMarker(confirmed)}\n认领已确认：@${candidate} 现为该任务的执行人。\n\n认领时间：${timing.format(confirmed.claimedAt)} · 预估工时：${confirmed.estimatedHours} 小时。\n\n截止时间：**${chinaTime(s.due)}**。仅计算工作日 09:00–17:00。`);
          } else if (op === 'complete') {
            if (!mine || !s.due) { await reply('只有已确认的认领人可以申请验收。'); continue; }
            if (s.pr) { await reply(`本单已关联 #${s.pr}，请在原 PR 补充或使用 \`/sync\`。`); continue; }
            if (!command[2]) { await reply('请注明交付 PR 号，例如 `/complete #318`。'); continue; }
            try {
              const n = Number(command[2]);
              const info = await this.inspect(s,n);
              if (info.pr.merged) { await reply('交付 PR 已合并，请在合并前申请验收。'); continue; }
              if (info.errors.length) { await reply(info.errors.join('\n\n')); continue; }
              s.pr = n;
            } catch (err) {
              if (err.status !== 404) throw err;
              await reply('找不到该交付 PR，请填写本仓库的 PR 号。');
            }
          }
        }
        s.notice = errors.join('\n\n');
        if (!s.claimant && issue.assignees?.length) s.notice = '已有手动设置的 Assignee。请发布人核对并清除后再开放认领。';
        if (s.notice) s.status = 'invalid';
        else if (s.pr) {
          const {pr,errors:problems,summary} = await this.inspect(s,s.pr);
          if (pr.state === 'closed' && !pr.merged) {
            s.notice = `#${s.pr} 已关闭且未合并。请重新打开或另提交一个 PR，再申请验收。`;
            delete s.pr; delete s.head; delete s.summary;
            s.status = 'active';
          } else if (problems.length) {
            s.status = 'changes'; s.notice = problems.join('\n\n');
            s.head = pr.head.sha;
            s.summary = {items:names.map(()=> '待复核'),approved:[],ready:false};
          } else {
            const approvedBeforeMerge = s.status === 'ready' && s.head === pr.head.sha;
            s.head = pr.head.sha; s.summary = summary;
            s.status = summary.ready ? 'ready' : summary.items.includes('待补充') ? 'changes' : 'review';
            if (pr.merged) {
              if (approvedBeforeMerge && summary.ready) {
                s.status = 'completed';
                s.award = {points:s.spec.points, mergedAt:pr.merged_at, commit:pr.merge_commit_sha};
              } else {
                s.status = 'invalid';
                s.notice = '该版本未在合并前完成验收，未计分。请维护者核对记录。';
              }
            }
          }
        } else {
          s.status = s.due ? 'active' : s.claimant ? 'pending' : 'available';
          if (s.due && !s.reminder && s.due - now <= DAY) {
            await post(`@${s.claimant} 本单${s.due > now ? '将在 24 小时内到期' : '已到期'}，请提交交付 PR 或联系维护者。截止：${chinaTime(s.due)}。`);
            s.reminder = true;
          }
        }
      }
      // Persist the receipt before closing. Retries repair labels / closure, never award twice.
      const body = statusBody(s);
      if (!comment) await post(body);
      else if (comment.body !== body) await issues.updateComment({...repo,comment_id:comment.id,body});
      await this.label(issue,s.status);
      if (s.award && issue.state !== 'closed') await issues.update({...params,state:'closed',state_reason:'completed'});
      if (!s.award && s.claimant && issue.state === 'closed') await issues.update({...params,state:'open'});
      return s;
    },
  };
}

module.exports = {makeApi,STATUSES,parseForm,isReview,FOLLOWUP,record};
