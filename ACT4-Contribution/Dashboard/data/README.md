# 看板数据

本目录保存需要 Git 版本管理和代码评审的数据。

- `plans/<PR号>.json` 是实际任务规划的权威来源。一个 PR 对应一个文件，支持整单或拆分任务。
- `review-outlines.json` 保存人工整理的辅助检查点，只用于拆分分析，不代表已决定发布的任务。
- `plan.schema.json` 说明规划文件格式。服务端在测试和构建时还会执行更严格的跨字段校验。

修改规划时应提交对应 JSON 文件。已发布子任务的编号不可删除、改变或复用；上游 PR 更新后，应重新核对内容并更新 `reviewedSha`。XiangShanLab Issue 状态和上游 PR 状态来自 GitHub，不在这里手工修改。

`public/state.json` 和 `dist/` 是 Actions 生成的部署产物，不是数据源。
