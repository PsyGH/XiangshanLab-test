'use strict';

const TEST_REPO = 'PsyGH/XiangshanLab-test';
const UPSTREAM = 'https://github.com/riscv/riscv-arch-test';
const REVIEW_GUIDE = 'Review 材料通过一个 PR 提交到 [XiangShanLab 的 ACT4-Contribution](https://github.com/OpenXiangShan/XiangShanLab/tree/master/ACT4-Contribution)。Review 任务以**上游 PR 编号**为二级目录。';
const SHA = '5e3c745b8fb490babcc964a83e594a90d0d41e29';
const BASE = '8a5fb0f3cdacde19c4d0f3ece6205d999719fe50';
const DEMOS = [
  {op: 'fmul', subtask: 0, fd: 'f23', fs2: 'f20', other: 'FADD.S'},
  {op: 'fadd', subtask: 1, fd: 'f19', fs2: 'f17', other: 'FMUL.S'},
];
const marker = op => `<!-- act4-review-demo:2618:${op}.s -->`;

function isDemo(issue) {
  return !issue?.pull_request && issue?.user?.login === 'github-actions[bot]' &&
    DEMOS.some(({op}) => (issue.body || '').includes(marker(op)));
}

function taskBody({op, fd, fs2, other, subtask}) {
  const path = `tests/rv64i/D/D-${op}.s-00.S`;
  const instruction = `${op.toUpperCase()}.S`;
  return `> **所属目录：\`ACT4-Contribution\`**
>
> **演练任务** · 仅在本测试仓库提交材料、模拟验收和计分。上游 PR 已合并，请勿向上游发评论或提交 Review。
>
> 在本单下评论 \`/assign\` 申请认领。由仓库所有者 PsyGH 评论 \`/confirm\` 确认。成为 Assignee 后，提交一个包含三份材料的 PR，再回到这里评论 \`/complete #交付PR号\`。

### 任务背景与目标

上游 PR riscv/riscv-arch-test#2618 调整了 NaN-boxing 测试。请判断这两条 ${instruction} 用例在处理器行为出错时，能否通过现有检查发现问题。

仅评审 [\`${path}\` 第 33–57 行](${UPSTREAM}/blob/${SHA}/${path}#L33-L57) 的两条 ${instruction} 用例。${other} 另有任务，其他用例不在本单范围内。

- \`cp_NaNBox_D_S\`：对照基线，说明为什么在运算前预写目的寄存器 \`${fd}\`，并检查结果如何被验证。
- \`cp_fs1_badNB_D_S\`：只看第一条用例（\`fs1 = 0xffffefff00000000\`）。比较第二源寄存器 \`${fs2}\` 修改前后的取值，分析它是否影响测试发现问题的能力。

围绕同一组用例交付 **01 香山 RTL 场景分析、02 ACT4 测试形式化描述、03 上游评审意见**。说明输入、预期结果、实际检查及其局限；未发现问题也可提交。03 只写评审草稿。

### 上游 PR

${UPSTREAM}/pull/2618

### 评审版本

${SHA}

### 范围类型

指定部分

### 子任务编号

${subtask}

### 香山验证条件

参考香山昆明湖 V2（\`xiangshan-kmhv2\`）。若能实测，记录 RTL 版本、配置和用例定位方法，提供从操作数读入到结果写回及 \`fflags\` 检查的波形片段或逐周期记录。

本次演练允许没有 DUT 环境的同学提交静态分析：在 01 中列出计划观察的事件、信号和判据，在 03 中将 DUT 结果标为“未实测”并说明原因。不得把预期或推导写成实测结论。

### 交付清单

**本单提交目录：\`ACT4-Contribution/Review/2618/${subtask}/\`**。请将以下三份材料放在这里，向本测试仓库的 \`master\` 提交一个 PR。

${REVIEW_GUIDE}

- [ ] [01 香山 RTL 场景分析报告](https://github.com/PsyGH/XiangshanLab-test/blob/master/XiangShanLab-user-guide/ACT4-user-guide/templates/review/01-香山RTL场景分析报告模板.md)
- [ ] [02 ACT4 测试形式化描述](https://github.com/PsyGH/XiangshanLab-test/blob/master/XiangShanLab-user-guide/ACT4-user-guide/templates/review/02-ACT4测试形式化描述模板.md)
- [ ] [03 上游评审意见](https://github.com/PsyGH/XiangshanLab-test/blob/master/XiangShanLab-user-guide/ACT4-user-guide/templates/review/03-ACT4上游评审意见模板.md)

### 任务难度

中

### 预估工时

16

### 质押积分

1

### 补充信息

- [基线文件](${UPSTREAM}/blob/${BASE}/${path})：\`${BASE}\`。以上评审版本为历史合并快照。
- [香山运行说明](${UPSTREAM}/blob/019bdb6c0f78f13fd4908090f79bf35cfc90dd5a/config/cores/xiangshan/README.md)（较新版本，仅作环境参考）。
- [三份材料的写作指南和模板](https://github.com/${TEST_REPO}/tree/HEAD/XiangShanLab-user-guide/ACT4-user-guide/templates/review)。本单 1 分仅为演练积分。

${marker(op)}`;
}

async function ensureDemo({github, context}) {
  const {owner, repo} = context.repo;
  if (`${owner}/${repo}`.toLowerCase() !== TEST_REPO.toLowerCase()) return [];
  const existing = await github.paginate(github.rest.issues.listForRepo, {owner, repo, state: 'all', per_page: 100});
  const result = [];
  for (const demo of DEMOS) {
    const found = existing.find(issue => isDemo(issue) && issue.body.includes(marker(demo.op)));
    const title = `[TASK] Review: 演练 · ${demo.op.toUpperCase()}.S 的两条 NaN-boxing 用例`;
    if (found) {
      // Upgrade only unclaimed demos with just the initial bot comment. Never rewrite an active task.
      if (found.state === 'open' && (found.title.startsWith('[ACT4 TASK] [Review] 演练') || found.title === title) &&
          found.assignees?.length === 0 &&
          found.labels?.some(l=>l.name==='act4/available') && found.comments === 1) {
        const body = found.body.includes('### 子任务编号')
          ? found.body.replace(/^正式贡献均以 PR 提交到 .*$/m, REVIEW_GUIDE)
              .replace(/^### 所属目录\r?\n\s*[^\r\n]+/m, '**所属目录：`ACT4-Contribution`**')
          : taskBody(demo);
        if (body === found.body && title === found.title) { result.push(found); continue; }
        const {data} = await github.rest.issues.update({owner,repo,issue_number:found.number,title,body});
        result.push(data);
      } else result.push(found);
      continue;
    }
    const {data} = await github.rest.issues.create({
      owner, repo,
      title,
      body: taskBody(demo),
    });
    result.push(data);
  }
  return result;
}

module.exports = {ensureDemo, isDemo};
