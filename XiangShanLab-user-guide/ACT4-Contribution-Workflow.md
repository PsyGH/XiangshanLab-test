# ACT4 社区贡献工作流

本文说明如何通过 XiangShanLab 的 **ACT4 TASK** 流程，组织社区向 [`riscv/riscv-arch-test`](https://github.com/riscv/riscv-arch-test)（简称 ACT4，目标分支 `act4`）提交贡献，以及如何完成不产生上游 PR 的配套工作。

ACT4 任务使用独立的标题前缀 `[ACT4 TASK]`、独立模板和独立评论命令，与仓库中已有的 `[TASK]` 课程/工程任务流程互不影响。已有任务（如 #205、#206、#207、#202）继续留在 `[TASK]` 流程，不迁移。

## 1. 上游贡献规则

向 ACT4 提交改动前，必须先了解上游的规则：

- **先 Issue 后 PR**：先在上游创建 Issue，说明“要做什么、为什么、怎么做”，获得维护者同意后再提交 PR。一个 PR 只对应一个 Issue。
- **从 `act4` 分支开发**：所有改动基于上游 `act4` 分支，不从 `main` 派生。
- **重新生成产物**：测试类改动需要重新生成 `tests/` 与 `coverpoints/`，不要手改生成文件。
- **双模型验证**：至少运行 `EXTENSIONS=<suite> make sail spike`，并尽量用第二个模型（如 Spike 对照）复核结果。
- **覆盖率**：涉及覆盖目标的任务运行 `make coverage`，确认命中预期 bin。
- **代码质量**：运行 `prek`（含 Ruff、Pyright）并通过。
- **许可证与 DCO**：新增文件带 SPDX 头；每个 commit 带 `Signed-off-by`，并完成 GitHub Verified 签名。
- **AI 披露**：如果使用 AI 工具，在 PR 描述中说明工具、生成范围和人工复核方式；人类提交者对每一行负责。

上游的 `CONTRIBUTING.md` 与 `AGENTS.md` 是最终依据；本流程不替代上游审查。

## 2. 任务类型与交付形式

发布任务时先选择**任务类型**（内容分类）：

- 非特权测试
- 特权测试
- 框架与工具
- DUT 问题修复

再选择**交付形式**（决定完成标准和后续流程）：

| 交付形式 | 完成标准 | 完成后流程 |
| --- | --- | --- |
| 上游 PR（关联 PR 全部合并后完成） | 内部审核 2 票（发 40%）+ 登记的上游 PR 全部 merged（发 60%） | `/upstream` 登记 PR，机器人定期同步，全部合并后发放剩余积分并自动关闭 |
| 上游 Issue（提交 Issue，上游认可后完成） | 内部审核 2 票（发 40%）+ 提交上游 Issue 并获维护者确认（发 60%） | 维护者 `/recognize <上游 Issue 链接>` 确认后发放剩余积分并自动关闭，打 `act4/completed` 标签 |

上游 Issue 类任务包括评审报告、缺口分析、文档整理、本地工具改进等不产生上游 PR 的工作，最终交付物是提交到 `riscv/riscv-arch-test` 的上游 Issue。它们仍然使用同一套认领、DDL、交付和审查机制；发布时不需要 `上游准入状态`、`上游提交方式` 和 `贡献者 Git 身份`（选择“不适用”或留空），`上游 Issue 链接` 可在 Issue 创建后补充。第二阶段由维护者根据上游 Issue 链接手动确认上游认可。

## 3. 发布任务

维护者（见 `.github/act4-maintainers.json`）使用 [ACT4 任务发布](../.github/ISSUE_TEMPLATE/act4_task.yml) 模板创建 Issue。

主要字段：

| 字段 | 说明 |
| --- | --- |
| 任务类型 | 测试、框架或 DUT 问题修复 |
| 交付形式 | 上游 PR 或上游 Issue |
| ACT4 范围 | suite / extension / 组件，例如 `Zicfiss`、`testgen` |
| 上游 Issue 链接 | PR 类必填，必须是开工前已获维护者同意的上游 Issue；上游 Issue 类可填写交付 Issue，未创建可留空并在 `/recognize` 时提供 |
| 上游准入状态 | PR 类须为“维护者已同意”或 `status: ready-to-work`；上游 Issue 类选择“不适用（上游 Issue 任务）” |
| 规范依据 | 规范章节、normative rule 或文档链接 |
| 问题描述与缺口 | 缺失 bin、失败用例、DUT 现象及证据 |
| 任务背景与目标 | 为什么做、预期结果 |
| 交付清单 | 可勾选清单，`/complete` 前必须全部勾选 |
| 验证要求 | 必须运行的命令与预期结果 |
| 任务难度 / 预估工时 / 质押积分 | 工时用于计算 DDL；质押积分按 40% / 60% 两阶段发放 |
| 上游提交方式 | 团队统一账号提交（贡献者署名）或贡献者本人账号提交；上游 Issue 类选择“不适用（上游 Issue 任务）” |
| 贡献者 Git 身份 | 团队统一账号提交时必填，格式 `姓名 <邮箱>`；上游 Issue 类可留空 |
| 协作者 Co-authored-by | 可选，逗号分隔 |
| AI 使用声明 | 工具、生成范围、人工复核方式 |
| 发布者确认 | 6 项全部勾选 |

模板检测由 `act4-issue-template-check.yml` 在 Issue 打开/编辑/重开时执行，结果以置顶评论原地更新。检测不通过时 Issue 保留，修正后自动重新检测。

## 4. 生命周期与命令

```mermaid
stateDiagram-v2
    [*] --> 待认领: 发布 [ACT4 TASK]
    待认领 --> 待确认: /assign
    待确认 --> 进行中: 发布者 /confirm（记录 DDL）
    进行中 --> 审查中: 执行人 /complete（交付清单全勾选）
    审查中 --> 审查中: /approve（每人一票）
    审查中 --> 待改: /request-changes
    待改 --> 审查中: 维护者重新 /approve
    审查中 --> 待上游: 2 票（发放 40%）+ PR 类
    审查中 --> 待认可: 2 票（发放 40%）+ 上游 Issue 类
    待上游 --> 上游待合并: /upstream 登记 PR
    上游待合并 --> 已完成: 全部 PR merged（发放 60%，自动关闭）
    上游待合并 --> 上游异常: 有 PR 关闭未合并
    待认可 --> 已完成: 提交上游 Issue 并获维护者认可（发放 60%）
    待认领 --> 已放弃: /abandon
    进行中 --> 待认领: /unclaim
```

### 命令与权限

| 命令 | 谁可以执行 | 行为 |
| --- | --- | --- |
| `/assign` | 任何评论者 | 登记待确认认领；已有确认认领、已交付或已登记上游时拒绝 |
| `/confirm` | Issue 发布者或维护者 | 校验预估工时，尝试设置 Assignee；失败时回退为评论记录；写入 DDL |
| `/unclaim` | 当前执行人（`/complete` 前） | 取消认领，尽力移除 Assignee |
| `/complete` | 当前执行人 | 要求交付清单全部勾选；记录是否超 DDL，停止提醒 |
| `/approve` | 允许列表维护者，且不是执行人 | 统计 `/complete` 之后、最近一次 `/request-changes` 之后的票；每人一票 |
| `/request-changes <原因>` | 允许列表维护者，且不是执行人 | 作废此前所有批准；执行人修改后维护者重新批准 |
| `/upstream <PR 链接...>` | 发布者或维护者 | PR 类专用；要求 2 票；登记 1..N 个上游 PR 并立即同步 |
| `/recognize <上游 Issue 链接> [说明]` | 允许列表维护者，且不是执行人 | 上游 Issue 类专用；要求 2 票；需提供已提交的 riscv/riscv-arch-test Issue 链接，确认上游认可后发放第二阶段 60% 并关闭 |
| `/abandon <原因>` | 发布者或维护者 | 记录原因并以 `not_planned` 关闭 |

- 内部审查固定需要 **2 名不同的维护者**批准；执行人自己的票不计，重复票不计。
- 批准票只统计 `/complete` 之后、最近一次有效 `/request-changes` 之后的评论。
- 第二票通过时发放第一阶段 40% 积分；PR 类仍需 `/upstream` 登记，上游 Issue 类等待提交上游 Issue 后由维护者 `/recognize <上游 Issue 链接>` 确认第二阶段。
- 评论编辑不会重新触发命令；请重新评论，而不是修改旧评论。

### DDL

- 从 `/confirm` 的评论时间开始计时，以**预估工时**为工作量。
- 每个工作日按 8 小时计算，跳过周末和 `.github/task-calendar.json` 中的休息日。
- DDL 只覆盖交付物完成，不包含上游审查和合并等待时间。
- `/complete` 停止计时；超期会在完成评论和记录中标注 `late` 与延迟小时数。
- 定时任务在 DDL 前 2 小时提醒执行人；评论模式认领同样会收到提醒。

### 两阶段积分

任务的积分总额取自模板中的**质押积分**，分两阶段发放：

| 阶段 | 触发条件 | 比例 | 记录方式 |
| --- | --- | --- | --- |
| 第一阶段 | 内部审查 2 票通过 | 40% | `/approve` 第 2 票时自动记录并评论 |
| 第二阶段（PR 类） | 登记的上游 PR 全部 merged | 60% | 定时同步发现全部合并时自动记录 |
| 第二阶段（上游 Issue 类） | 提交上游 Issue 并获维护者确认认可 | 60% | 维护者回复 `/recognize <上游 Issue 链接>` 后记录 |

- 金额按百分比计算并保留两位小数，第二阶段取总额减去第一阶段，保证两阶段之和等于质押积分。例如质押 10 分：第一阶段 4 分，第二阶段 6 分；质押 7 分：第一阶段 2.8 分，第二阶段 4.2 分。
- 每次发放都会写入 `act4-points` marker，包含阶段、总额、本阶段积分、执行人、确认人（如适用）、证据、触发方式和时间，便于审计。
- 第一阶段发放后，若继续 `/request-changes`，已发放积分不会自动回收；如需追回由维护者人工处理。
- 机器人只负责在 Issue 中记录发放结果；与现有 `[TASK]` 流程一样，积分账本仍由维护者人工结算，不自动写入 `ledger/`。

### Assignee 回退

社区账号可能无法被加入 Assignee（GitHub 返回 403/422）。此时 `/confirm` 不会失败，而是：

1. 用机器人评论记录确认认领；
2. 在确认评论中说明“已用评论记录认领”；
3. 后续 DDL、提醒、`/complete` 都读取该记录，不依赖 Assignee。

若 Issue 已被分配给其他用户，`/confirm` 会拒绝，避免覆盖。限流、权限以外的 API 错误会明确报错并且不启动 DDL。

### 放弃与关闭

- `/abandon <原因>` 用于上游 Issue 取消、需求变化或任务无法继续；会记录原因并允许关闭。
- 人工关闭 ACT4 Issue 时，`guard-close` 会检查：存在放弃记录、第二阶段积分记录，或上游 PR 全部合并；否则重新打开并说明规则。
- 上游 Issue 任务只有在提交上游 Issue 并由维护者 `/recognize` 发放第二阶段积分后才允许关闭。
- 上游 PR 被关闭且未合并时，任务保持打开并打 `act4/upstream-closed` 标签；发布者需要重新登记新的 PR 集合。

## 5. 团队统一账号提交规范

团队统一账号 `xyz517` 用于集中发起上游 PR，但贡献归属仍然是社区贡献者：

- **commit author** 使用贡献者本人：`姓名 <邮箱>`；
- **Signed-off-by** 与 author 一致，满足 DCO；
- 如有协作，使用 `Co-authored-by: 姓名 <邮箱>` 列出协作者；
- PR 由统一账号发起，但 PR 描述应写明贡献者；
- 发起人必须理解每一行改动，并对上游审查意见负责；
- 使用 AI 工具时按上游要求披露。

个人账号提交的任务由贡献者自行完成签名与 DCO，不需要团队账号介入。

## 6. 内部审查清单

维护者 `/approve` 前至少确认：

- [ ] 交付物对应 Issue 中描述的范围，没有夹带无关改动；
- [ ] 规范依据正确，测试覆盖目标行为；
- [ ] `tests/` 与 `coverpoints/` 由工具重新生成，未手改生成文件；
- [ ] Sail 验证通过，并有第二个模型或人工复核证据；
- [ ] 覆盖率命中预期 bin（如适用）；
- [ ] `prek`、Ruff、Pyright 通过；
- [ ] SPDX 头、DCO `Signed-off-by`、提交签名齐全；
- [ ] PR 描述包含规范依据与 AI 使用声明；
- [ ] 团队统一账号提交时，author 与 `Co-authored-by` 正确。

审查意见用 `/request-changes <原因>` 记录，修改完成后重新批准即可，无需重新 `/complete`。

## 7. 上游 PR 登记与同步

- PR 类任务在获得 2 票后，由发布者或维护者执行 `/upstream`，一次可登记多个 `https://github.com/riscv/riscv-arch-test/pull/<n>`。
- 只接受该仓库的 PR 链接；重复链接自动去重；已合并的 PR 在重新登记时会被保留。
- 上游 Issue 任务不使用 `/upstream`，而是提交上游 Issue 后由维护者执行 `/recognize <上游 Issue 链接>`。
- 机器人每 30 分钟检查一次（也可手动触发 `act4-upstream-sync.yml`），原地更新状态评论：
  - 全部 merged：打 `act4/upstream-merged`，发放第二阶段 60% 积分，评论并自动关闭；
  - 有 PR 关闭未合并：打 `act4/upstream-closed`，保持打开并提示；
  - PR 不存在或 API 限流：只记录提示，不误判状态，下一轮重试。
- 可选配置仓库 Secret `ACT4_UPSTREAM_TOKEN` 提高 API 限额；未配置时使用匿名请求。

## 8. 标签

| 标签 | 含义 |
| --- | --- |
| `act4` / `act4/task` | ACT4 任务 |
| `act4/in-progress` | 已确认认领，DDL 计时中 |
| `act4/review` | 已交付，内部审查中 |
| `act4/ready-for-upstream` | 内部审查通过，等待登记上游 PR |
| `act4/awaiting-recognition` | 上游 Issue 任务内部审核通过（已发 40%），等待提交上游 Issue 并获认可 |
| `act4/upstream-pending` | 已登记上游 PR，等待合并 |
| `act4/upstream-merged` | 上游 PR 全部合并 |
| `act4/upstream-closed` | 有上游 PR 关闭未合并 |
| `act4/completed` | 上游 Issue 任务完成（已发 60%） |
| `act4/abandoned` | 任务已放弃 |

首次使用前，由维护者手动运行 `ACT4 Labels` workflow 创建标签。

## 9. 维护者列表

发布、`/confirm`、`/approve`、`/upstream`、`/abandon` 都使用 `.github/act4-maintainers.json` 中的允许列表，而不是 `author_association`（团队账号的关联状态是 `NONE`）。新增或移除维护者请通过 PR 修改该文件。

允许列表至少需要 3 人，以保证执行人之外仍有 2 名审查者。
