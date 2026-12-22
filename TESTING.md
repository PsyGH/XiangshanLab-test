# ACT4 Review 演练说明

[待认领 Review 任务](https://github.com/PsyGH/XiangshanLab-test/issues?q=is%3Aissue%20is%3Aopen%20label%3Aact4%2Freview-task%20label%3Aact4%2Favailable) · [交付指南](./README.md) · [GitHub Actions](https://github.com/PsyGH/XiangshanLab-test/actions) · [维护者名单](./.github/act4-maintainers.json)

首次部署时，`ACT4 Review` 工作流会从已合并的 [riscv/riscv-arch-test#2618](https://github.com/riscv/riscv-arch-test/pull/2618) 固定快照创建 `D-fmul.s` 和 `D-fadd.s` 两张演练单。若初始化中断，在 **Actions → ACT4 Review → Run workflow** 选择 `master`、`action = demo` 重试。重复执行不会再建相同的演练单。

演练只向 `PsyGH/XiangshanLab-test` 的 `master` 分支提交。两张任务单各交一个 PR，按发布人分配的[拆分序号](./ACT4-Contribution/README.md)选择目录：

| 演练任务 | 交付目录 | PR 正文引用 |
| --- | --- | --- |
| #1 · FMUL.S | `ACT4-Contribution/Review/2618/0/` | `Refs #1` |
| #2 · FADD.S | `ACT4-Contribution/Review/2618/1/` | `Refs #2` |

## 走一遍认领与交付

1. 任选一张演练单，评论 `/assign`。机器人会提醒发布人，只有发布人可评论 `/confirm` 确认认领。机器人创建的两张演练单由仓库所有者 `PsyGH` 代为确认。
2. 核对 Assignee 和截止时间。指派成功后按北京时间周一至周五 09:00–17:00 累计工时。例如周五 16:00 开始，预估 3 小时，截止时间为下周一 11:00。演练时发布人可以认领自己的任务，但不能审核自己的交付 PR。
3. 按[目录与文件名示例](./README.md#同学如何参与)提交三份文档，认领人在任务 Issue 评论 `/complete #交付PR号`（如 `/complete #318`）。演练材料须标明实际验证范围，未运行的场景写明「未验证」。
4. 查看任务 Issue 中的同一条状态评论，核对交付 PR 和三项结果。要测试退领，可在待确认或进行中由认领人或维护者评论 `/unclaim`，任务应重新开放认领。

## 审核示例

两位名单内维护者分别进入交付 PR 的 **Files changed → Review changes**，在评审正文填写分项结论并选择 **Approve**。例如：

审核人 A：

```text
01: 通过
03: 通过
```

审核人 B：

```text
02: 通过
03: 通过
```

需要修改时选择 **Request changes**，例如 `01: 补充 请标出目标用例写回时的周期和信号名。` 认领人在原 PR 推送修改后，两位审核人需重新审核最新提交。普通评论不算批准。如任务状态尚未刷新，可在任务 Issue 下评论 `/sync`。

等两位审核人都批准、三项均通过且没有尚未处理的修改请求后，确认任务已出现 `act4/ready`，再由维护者手动合并。此试点未设置分支保护，提前合并不会自动计分。

## 预期结果

- 交付 PR 合并后，对应任务关闭，状态评论记录一次模拟积分；另一张任务的状态与积分不受影响。
- 团队可参考[上游跟进记录](./XiangShanLab-user-guide/ACT4-user-guide/upstream-followup.md)汇总意见。演练无需在真实上游 PR 留言。

## Projects

### 发布权限和看板权限

在任务大厅或 Project 的说明中点击「创建 Review 任务」，填写 Issue 表单。机器人按 [授权名单](./.github/act4-maintainers.json) 核对 Issue 作者。表单链接对能查看页面的人可见，未授权账号提交的 Review 任务单会被自动关闭，不会进入大厅或同步到 Project。

[公开看板](https://github.com/users/PsyGH/projects/1/views/2) 对普通访客只读，分享链接即可查看，无需逐个邀请。发布人通过 Issue 表单发布任务，也不需要看板写权限。可在 Project 右上角 **… → Settings → Manage access** 核对单独授权的协作者角色。项目角色和仓库权限分开管理，详见 [GitHub 项目权限说明](https://docs.github.com/en/issues/planning-and-tracking-with-projects/managing-your-project/managing-access-to-your-projects)。

所有者和具有 Write / Admin 权限的账号仍可拖动卡片。拖动不会触发认领、验收或计分。若误拖，在对应任务 Issue 评论 `/sync`，机器人会按任务记录恢复进度和截止日期。日常可使用没有拖动操作的[社区任务大厅](https://github.com/PsyGH/XiangshanLab-test/issues/3)。

### 启用同步

仓库首页的「社区任务大厅」由机器人维护，使用者只需能访问本仓库。每张任务以本仓库 Issue 号标识。认领、退领和验收请在对应任务单操作，工作流完成后刷新大厅。用两张演练单测试时，认领第一张后应只剩第二张待认领，退领后第一张应重新出现。

团队还可以启用独立的 GitHub Project。这个步骤仅需仓库所有者操作一次：

1. 使用 `PsyGH` 在 [GitHub 个人令牌设置](https://github.com/settings/tokens) 创建短期 classic token，勾选 `project` 和 `repo`。[GitHub 授权说明](https://docs.github.com/en/issues/planning-and-tracking-with-projects/automating-your-project/automating-projects-using-actions)。`repo` 的权限不限于这个仓库；仅使用任务大厅时无需创建令牌。
2. 在[测试仓库的 Actions Secrets](https://github.com/PsyGH/XiangshanLab-test/settings/secrets/actions) 选择 **New repository secret**，名称为 `ACT4_PROJECT_TOKEN`，值为上一步的令牌。不要将令牌写入代码、Issue 或聊天。
3. 打开 [Actions → ACT4 Review](https://github.com/PsyGH/XiangshanLab-test/actions/workflows/review.yml)，点击 **Run workflow**，选择 `master` 和 `sync`。在运行摘要中打开「ACT4 任务看板」。未配置 Secret 时该同步步骤会跳过。

首次同步会创建或复用仅关联本测试仓库的项目 `ACT4 任务看板 · XiangshanLab-test`。默认新建私有项目；若所有者将看板改为公开，只有仓库也公开时才继续同步。机器人不会修改可见性。

按「任务进度」查看卡片；若自动创建视图失败，可新建 Board 并选该字段作为列。截止日期按北京时间计算，具体时刻以任务单为准。删除 Secret 即可停止后续 Projects 同步，任务大厅仍可使用。
