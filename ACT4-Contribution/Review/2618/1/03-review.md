# ACT4 上游评审意见｜PR #2618 的两条 FADD.S 用例

## 一、评审概况

**评审对象与范围**　对照 [PR #2618 评审版本的汇编第 33–57 行](https://github.com/riscv/riscv-arch-test/blob/5e3c745b8fb490babcc964a83e594a90d0d41e29/tests/rv64i/D/D-fadd.s-00.S#L33-L57)与[基线第 33–56 行](https://github.com/riscv/riscv-arch-test/blob/8a5fb0f3cdacde19c4d0f3ece6205d999719fe50/tests/rv64i/D/D-fadd.s-00.S#L33-L56)。范围仅限 RV64、FLEN=64 下的 `cp_NaNBox_D_S.NaNBox` 和 `cp_fs1_badNB_D_S.pos0`。

**总体结论**　两处改动分别让“保留旧目的高位”和“只漏检第一个源的装箱”产生可观察的错误结果。在这两条用例内未发现阻塞问题。以下结论来自源码对照；未在 DUT 上执行，也未测量覆盖率。

| 评审方向 | 检查范围、结论与依据 |
|---|---|
| ISA 规范一致性 | 依据非特权手册 §21.2、§21.3、§21.6、§22.2，按 RNE 推导，两条结果分别为 `0xffffffff78d5bb49`（NX）和 `0xffffffff7fc00000`（无异常标志）。详见 [02 的推导](02-test-description.md)。 |
| Test Plan（测试计划） | [D.csv 第 35 行](https://github.com/riscv/riscv-arch-test/blob/5e3c745b8fb490babcc964a83e594a90d0d41e29/testplans/D.csv#L35)列出了结果和源操作数的装箱检查。本单的两条用例分别对应结果和第一源；不推断其余 bins 或第二源均已验证。 |
| Coverpoint（覆盖点） | [覆盖组第 134–143 行](https://github.com/riscv/riscv-arch-test/blob/5e3c745b8fb490babcc964a83e594a90d0d41e29/coverpoints/unpriv/D_coverage.svh#L134-L143)在无陷阱时采样。前者只看结果高位，后者只看第一源位模式；命中不能证明写前值、另一源及结果检查均正确。 |
| Test Generator（测试生成器） | [结果生成逻辑](https://github.com/riscv/riscv-arch-test/blob/5e3c745b8fb490babcc964a83e594a90d0d41e29/generators/testgen/src/testgen/coverpoints/cp_fp_NaNBox.py#L33-L45)在目的与源不重叠时预写目的。[非法装箱生成逻辑](https://github.com/riscv/riscv-arch-test/blob/5e3c745b8fb490babcc964a83e594a90d0d41e29/generators/testgen/src/testgen/coverpoints/cp_fp_badNB.py#L29-L90)为本条加法的另一源构造合法装箱的 `+1.0`。两者均与生成的汇编一致。 |
| Assembly Test（汇编用例） | 两次加法前分别清除标志，之后调用 [RVTEST_SIGUPD_F](https://github.com/riscv/riscv-arch-test/blob/5e3c745b8fb490babcc964a83e594a90d0d41e29/tests/env/signature.h#L250-L282)。自检模式比较完整结果和[异常标志](https://github.com/riscv/riscv-arch-test/blob/5e3c745b8fb490babcc964a83e594a90d0d41e29/tests/env/signature.h#L141-L162)，仅输出签名时尚需外部比对。 |
| 香山 DUT 验证 | 未实测。本次仅有源码分析，未构建与历史用例对应的昆明湖 V2 仿真环境。[01](01-rtl-analysis.md)列出拟观察的译码、操作数分类、写回和提交信号及判据。 |
| PR 回归验证 | 只做基线静态对照。基线中 `f19` 的高位已全为 1，`f17` 也装箱非法，分别可能掩盖上述两种错误。修改后两种假设故障均会改变签名中的结果位。未运行故障注入或完整回归。 |

## 二、上游评审意见（演练草稿）

I reviewed the two RV64 FADD.S cases in `tests/rv64i/D/D-fadd.s-00.S:33–57` against the previous version. I found no blocking issue in these two cases.

- Preloading `f19` with `0x0123456789abcdef` makes a write that preserves the old upper half distinguishable from a correctly boxed result. The full-width result check is essential here.
- In the first `cp_fs1_badNB_D_S` case, the previous `f17` was also improperly boxed. It could mask a missing check on `f9`. With a properly boxed `+1.0` in `f17`, a faulty implementation using only the low 32 bits of `f9` would return `+1.0` instead of canonical NaN. Both paths can leave `fflags` clear, so the result comparison distinguishes them.

This is a static review of the generated assembly, generator logic and signature checks. I did not run a XiangShan simulation, collect coverage or inject faults.
