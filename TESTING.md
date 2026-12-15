# ACT4 工作流测试仓库

本仓库是 `XiangShanLab` 分支 `act4-task-workflow` 的最小部署快照，只保留 ACT4 工作流、Issue 模板和相关文档，不包含课程大文件。

## 首次使用

1. 打开 **Actions**，确认工作流已启用。
2. 手动运行 **ACT4 Labels** 工作流，创建 `act4/*` 标签。
3. 如需提高上游 PR 状态查询限额，可在 **Settings → Secrets and variables → Actions** 添加 `ACT4_UPSTREAM_TOKEN`；不配置也能运行。

## 测试用维护者

`.github/act4-maintainers.json` 在本测试仓库中额外加入了 `PsyGH`，用于验证 `/approve` 和 `/recognize`。这份修改只用于测试，不属于上游正式配置。

## 建议的验证路径

1. 用 **ACT4 任务发布** 模板新建 Issue。
2. 让执行人评论 `/assign`，发布者（`PsyGH`）评论 `/confirm`。
3. 执行人勾选交付清单后评论 `/complete`。
4. 两名维护者分别 `/approve`，第二票后应发放第一阶段 40%。
5. 按交付形式继续：
   - 上游 PR 类：`/upstream <PR 链接>`，等待同步任务确认全部 merged 后发放 60%。
   - 上游 Issue 类：先提交 `riscv/riscv-arch-test` 的上游 Issue，再由维护者 `/recognize <上游 Issue 链接>`，发放第二阶段 60% 并关闭。
6. 验证提前关闭会被 `guard-close` 重新打开。
