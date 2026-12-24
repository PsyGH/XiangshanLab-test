# XiangShanLab · ACT4 Review 任务试点

[ACT4 Review 任务看板](https://psygh.github.io/XiangshanLab-test/) · [待认领 Review 任务](https://github.com/PsyGH/XiangshanLab-test/issues?q=is%3Aissue%20is%3Aopen%20label%3Aact4%2Freview-task%20label%3Aact4%2Favailable) · [我负责的任务](https://github.com/PsyGH/XiangshanLab-test/issues?q=is%3Aissue%20is%3Aopen%20label%3Aact4%2Freview-task%20assignee%3A%40me) · [三份交付物写作指南](./XiangShanLab-user-guide/ACT4-user-guide/templates/review/00-ACT4三份交付物写作指南.md) · [团队发布任务](https://github.com/PsyGH/XiangshanLab-test/issues/new?template=review.yml) · [演练说明](./TESTING.md)

团队从 ACT4 上游 PR 中选取评审范围，发布为本仓库的任务 Issue。**认领一张 Issue，只需完成这张单指定的范围。** 同一个上游 PR 可以拆成多张任务，分别认领、验收和计分。网页看板每 30 分钟同步正式上游和 XiangShanLab 数据；人工计划文件由 Git 管理。这里仅演练 Review 类任务，积分只在本仓库记录。

<!-- act4-demo-links -->
**[社区任务大厅](https://github.com/PsyGH/XiangshanLab-test/issues/3)** · [全部 Review 任务](https://github.com/PsyGH/XiangshanLab-test/issues?q=is%3Aissue%20label%3Aact4%2Freview-task) · **演练入口**：[FMUL.S · #1 · 子任务 0 · 16 小时](https://github.com/PsyGH/XiangshanLab-test/issues/1) · [FADD.S · #2 · 子任务 1 · 16 小时](https://github.com/PsyGH/XiangshanLab-test/issues/2)
<!-- act4-demo-links -->

## 同学如何参与

在首页的**社区任务大厅**查看各项任务，点击任务编号进入对应 Issue。`ACT4-1` 对应本仓库任务 `#1`，与上游 PR 编号无关。请在任务单内操作，机器人会自动更新大厅。

机器人为 Review 任务添加类别标签 `act4/review-task`，并随进度更新状态标签。退领后，任务恢复为待认领（`act4/available`）。其他标签保持不变。

1. **认领。** 阅读[待认领 Review 任务](https://github.com/PsyGH/XiangshanLab-test/issues?q=is%3Aissue%20is%3Aopen%20label%3Aact4%2Freview-task%20label%3Aact4%2Favailable)的范围和香山验证条件，在选中的 Issue 下单独评论 `/assign`。机器人会提醒发布人评论 `/confirm`，确认你已成为 Assignee 后才开始计时。截止时间和验收结果见任务单中的状态评论。
2. **提交。** 按任务指定的上游版本，针对同一批用例完成下表三份材料。由认领人向本仓库 `master` 分支发起一个非草稿 PR，按 [PR 模板](./.github/pull_request_template.md)填写任务引用和版本。
3. **申请验收。** 回到任务 Issue 评论 `/complete #318`，把 `318` 换成本仓库的交付 PR 号。需补充时在原 PR 修改，等待审核人复核最新提交。验收通过并合并后，本单一次计分。

| 三项并列交付（点击查看模板） | 需要回答的问题 |
| --- | --- |
| [01 香山 RTL 场景分析](./XiangShanLab-user-guide/ACT4-user-guide/templates/review/01-香山RTL场景分析报告模板.md) | 关键事件对应哪些源码、周期和信号？它们如何影响结果？ |
| [02 ACT4 测试形式化描述](./XiangShanLab-user-guide/ACT4-user-guide/templates/review/02-ACT4测试形式化描述模板.md) | 规范允许哪些结果？实际检查能否发现错误？ |
| [03 上游评审意见](./XiangShanLab-user-guide/ACT4-user-guide/templates/review/03-ACT4上游评审意见模板.md) | 七个方向分别检查了什么？有问题时给出英文意见；未发现问题时说明证据与局限。 |

Review 任务的三份材料通过一个 PR 提交到 XiangShanLab `master` 分支的 [ACT4-Contribution/Review/ 目录](./ACT4-Contribution/README.md)。**演练只向本测试仓库 `master` 提交。**

以演练任务 `#1` 为例：上游 PR 号是 `2618`，发布人分配的拆分序号是 `0`。交付 PR 正文独立一行写 `Refs #1`，另起一行粘贴任务单里的 **40 位上游评审 SHA**。本单只提交以下目录里的文件：

```text
ACT4-Contribution/Review/2618/0/
├── 01-rtl-analysis.md
├── 02-test-description.md
├── 03-review.md
└── assets/                  # 可选：截图等小型证据
```

## 团队如何发布和验收

[配置 Projects 看板（可选）](./TESTING.md#projects) · [待确认认领](https://github.com/PsyGH/XiangshanLab-test/issues?q=is%3Aissue%20is%3Aopen%20label%3Aact4%2Freview-task%20label%3Aact4%2Fpending) · [待验收](https://github.com/PsyGH/XiangshanLab-test/issues?q=is%3Aissue%20is%3Aopen%20label%3Aact4%2Freview-task%20label%3Aact4%2Freview) · [待合并](https://github.com/PsyGH/XiangshanLab-test/issues?q=is%3Aissue%20is%3Aopen%20label%3Aact4%2Freview-task%20label%3Aact4%2Fready)

[团队成员](./.github/act4-maintainers.json)通过[Review 任务表单](https://github.com/PsyGH/XiangshanLab-test/issues/new?template=review.yml)发布任务。所有 ACT4 任务的所属目录固定为 `ACT4-Contribution`，无需选择或填写。保留标题前缀 `[TASK] Review: `，在「任务背景与目标」中写清范围和评审重点，填入上游 PR、评审版本及香山验证条件。拆分任务时，从 `0` 起分配序号。交付清单已附三份模板，可按本单补充验收要求。只有发布人可以确认认领。预估工时按北京时间周一至周五 09:00–17:00 累计，等待确认期间不计时。

由认领人以外的两位维护者审核交付 PR 的最新提交，01、02 各至少一人通过，03 两人均通过。具体格式见[审核示例](./TESTING.md#审核示例)。

任务出现 `act4/ready` 标签后，维护者手动合并交付 PR。需要向上游反馈时，团队另行[记录上游跟进情况](./XiangShanLab-user-guide/ACT4-user-guide/upstream-followup.md)，保留个人署名和 BOSC 归属。同学无需在上游发表意见或等待回复。
