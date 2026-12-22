# ACT4 任务交付目录

Issue、PR、Review 三类任务均通过 PR 向 [XiangShanLab 的 `master` 分支](https://github.com/OpenXiangShan/XiangShanLab/tree/master/ACT4-Contribution)交付，一张任务 Issue 对应一个交付 PR。**演练只向 [PsyGH/XiangshanLab-test](https://github.com/PsyGH/XiangshanLab-test) 的 `master` 分支提交。**

```text
ACT4-Contribution/
├── Issue/
├── PR/<上游 PR 号>/
└── Review/<上游 PR 号>/
```

PR 和 Review 以 **上游 PR 号**作为第二级目录，只写数字。未拆分时直接在该目录交付；拆分时由发布人从 `0` 起分配序号，每项任务使用自己的数字子目录。

| Review 任务示例 | 交付目录 | 交付 PR 正文引用 |
| --- | --- | --- |
| 整个上游 PR，未拆分 | `ACT4-Contribution/Review/2618/` | `Refs #<任务号>` |
| 演练 #1 · FMUL.S | `ACT4-Contribution/Review/2618/0/` | `Refs #1` |
| 演练 #2 · FADD.S | `ACT4-Contribution/Review/2618/1/` | `Refs #2` |

按[交付指南](../XiangShanLab-user-guide/ACT4-user-guide/templates/review/00-ACT4三份交付物写作指南.md)准备 Review 材料。提交后在任务 Issue 评论 `/complete #<交付PR号>` 申请验收。
