# 香山 RTL 场景分析｜FADD.S 的结果装箱与输入检查

**范围**：[上游 PR #2618](https://github.com/riscv/riscv-arch-test/pull/2618) 中 `D-fadd.s-00.S` 的[两条用例（评审版本）](https://github.com/riscv/riscv-arch-test/blob/5e3c745b8fb490babcc964a83e594a90d0d41e29/tests/rv64i/D/D-fadd.s-00.S#L33-L57)，对照[修改前版本](https://github.com/riscv/riscv-arch-test/blob/8a5fb0f3cdacde19c4d0f3ece6205d999719fe50/tests/rv64i/D/D-fadd.s-00.S#L33-L56)。第一条看结果的高 32 位是否全写成 1，第二条看第一个源操作数装箱非法时能否被单独识别。

**验证状态：静态分析，DUT 未实测。** 采用[较新版 ACT4 的运行说明](https://github.com/riscv/riscv-arch-test/blob/019bdb6c0f78f13fd4908090f79bf35cfc90dd5a/config/cores/xiangshan/README.md)指定的 `xiangshan-kmhv2` 配置作为参考：`KunminghuV2Config`，香山 `e7bab53e66dfb3c4a1d11cf9519b0396f8576cae`，其 `yunsuan` 子模块为 `955921186e34bb8915806582a238181a6dc3435c`。本次未构建、运行这组历史用例，没有波形或周期记录。下表是复核计划，信号名为 Chisel 源码中的名称。

## 场景一：旧的 f19 高位能否残留？

评审版先用双精度加载把 `f19` 设为 `0x0123456789abcdef`。基线没有这一步；如果旧高位碰巧全为 1，保留旧高位的错误可能漏检。随后 `fadd.s f19, f29, f5` 只读取 `f29` 和 `f5`。在香山上应分别跟踪预写和加法的物理目的寄存器，不能假设两次写 `f19` 使用同一物理寄存器。预写建立的是可复核的**架构初值**，不能保证任意物理寄存器残留错误都会暴露。

## 场景二：只漏掉 f9 的装箱检查，会发生什么？

`fadd.s f12, f9, f17` 的 `f9 = 0xffffefff00000000`，高 32 位有一位为 0。按单精度运算规则，它应被当作规范 NaN，不能直接使用低位的 `+0`。基线的 `f17 = 0x68f8e11b7698b702` 也装箱非法；即使漏检 `f9`，`f17` 仍可使结果为 NaN。评审版改用装箱合法的 `+1.0`。若仅漏检 `f9`，错误结果会变成 `0xffffffff3f800000`，与预期的 NaN 不同。这个反例靠**结果位模式**区分，两种情况下 `fflags` 都可能为零。

## 复核步骤与判据

从测试 ELF 的反汇编定位评审版第 41、54 行标签对应的 PC，分别跟踪两个动态指令的 `robIdx` 和 `pdest`，以最终提交实例为准，排除冲刷和重放。按 RV64、FLEN=64、[框架初始化 `fcsr=0`](https://github.com/riscv/riscv-arch-test/blob/5e3c745b8fb490babcc964a83e594a90d0d41e29/tests/env/rvtest_setup.h#L1493-L1504) 推导。两条用例各自先执行 `fsflagsi 0`，复核时另查实际舍入模式为 RNE。

| 关键事件与源码 | 场景一：结果装箱 | 场景二：首个源装箱非法 |
|---|---|---|
| [译码](https://github.com/OpenXiangShan/XiangShan/blob/e7bab53e66dfb3c4a1d11cf9519b0396f8576cae/src/main/scala/xiangshan/backend/decode/VecDecoder.scala#L489)后，在 [FAlu](https://github.com/OpenXiangShan/XiangShan/blob/e7bab53e66dfb3c4a1d11cf9519b0396f8576cae/src/main/scala/xiangshan/backend/fu/wrapper/FALU.scala#L17-L42) 输入有效时查看 `fp_fmt`、`src0`、`src1` 和 `falu.io.round_mode` | `e32`；`0xffffffff1ebc6848`、`0xffffffff78d5bb49`；`000` | `e32`；`0xffffefff00000000`、`0xffffffff3f800000`；`000` |
| FAlu 对高 32 位做归约与，观察 `fp_aIsFpCanonicalNAN`、`fp_bIsFpCanonicalNAN` 及[加法器分类](https://github.com/OpenXiangShan/YunSuan/blob/955921186e34bb8915806582a238181a6dc3435c/src/main/scala/yunsuan/fpu/FloatAdder.scala#L180-L225) | 两标志为 `(0,0)`，进入有限数加法 | 评审版 `(1,0)`，基线 `(1,1)`；`fp_a_is_NAN=1`、`fp_a_is_SNAN=0`，选择规范 NaN |
| [结果装箱](https://github.com/OpenXiangShan/YunSuan/blob/955921186e34bb8915806582a238181a6dc3435c/src/main/scala/yunsuan/fpu/FloatAdder.scala#L71-L115)与[执行单元输出](https://github.com/OpenXiangShan/XiangShan/blob/e7bab53e66dfb3c4a1d11cf9519b0396f8576cae/src/main/scala/xiangshan/backend/exu/ExeUnit.scala#L367-L381)：查 `resultNeedBox=1`，在有效写回时核对 `robIdx`、`pdest`、`fpWen`、`data`、`fflags` | `f19 = 0xffffffff78d5bb49`；小加数不足半个 ULP，舍入后数值不变但不精确，`fflags=0x01`（NX） | `f12 = 0xffffffff7fc00000`；`fflags=0x00`，不置 NV |
| [ROB 提交](https://github.com/OpenXiangShan/XiangShan/blob/e7bab53e66dfb3c4a1d11cf9519b0396f8576cae/src/main/scala/xiangshan/backend/rob/Rob.scala#L709-L719)与 [CSR 累积](https://github.com/OpenXiangShan/XiangShan/blob/e7bab53e66dfb3c4a1d11cf9519b0396f8576cae/src/main/scala/xiangshan/backend/fu/NewCSR/Unprivileged.scala#L45-L57)：先看目标提交槽的 `commitValid`、`wflags`、`fflagsDataRead`，再查 `robCommit.fflags` 和 CSR 读回 | 清零后只应累积 NX，读回 `0x01` | 前一条的 NX 应已清除，读回 `0x00` |

ROB 会对同拍多个提交槽的标志按位或，不能从合并值单独归因。最后核对 `RVTEST_SIGUPD_F` 的[完整结果位比较](https://github.com/riscv/riscv-arch-test/blob/5e3c745b8fb490babcc964a83e594a90d0d41e29/tests/env/signature.h#L250-L282)和[标志比较](https://github.com/riscv/riscv-arch-test/blob/5e3c745b8fb490babcc964a83e594a90d0d41e29/tests/env/signature.h#L141-L162)：启用 `RVTEST_SELFCHECK` 时，两次比较均应通过；未启用时只写签名，须另行核对。测试能判断最终位模式和标志是否匹配，不能仅凭签名断言内部走过哪条路径。

规范依据：《RISC-V 非特权架构手册》卷 I，§21.2–21.3（PDF 第 132–134 页，舍入模式、累积标志及 NaN 结果），§22.2（PDF 第 140 页，窄值装箱与非法装箱输入的处理）。
