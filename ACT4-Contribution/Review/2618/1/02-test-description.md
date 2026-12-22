# ACT4 测试形式化描述｜FADD.S 的两条 NaN-boxing 用例

**范围**：[PR #2618](https://github.com/riscv/riscv-arch-test/pull/2618) 的[评审版 `D-fadd.s-00.S:33–57`](https://github.com/riscv/riscv-arch-test/blob/5e3c745b8fb490babcc964a83e594a90d0d41e29/tests/rv64i/D/D-fadd.s-00.S#L33-L57)与[基线第 33–56 行](https://github.com/riscv/riscv-arch-test/blob/8a5fb0f3cdacde19c4d0f3ece6205d999719fe50/tests/rv64i/D/D-fadd.s-00.S#L33-L56)。以下是源码推导，未实测 DUT，也未运行故障注入。

## 测试目标与前提

[测试计划 `D.csv:35`](https://github.com/riscv/riscv-arch-test/blob/5e3c745b8fb490babcc964a83e594a90d0d41e29/testplans/D.csv#L35)为 `fadd.s` 指定了结果装箱及两个源操作数的非法装箱检查。本单只看[覆盖组 `D_fadd_s_cg` 的前两个覆盖点](https://github.com/riscv/riscv-arch-test/blob/5e3c745b8fb490babcc964a83e594a90d0d41e29/coverpoints/unpriv/D_coverage.svh#L134-L143)，均以 `ins.trap == 0` 为采样条件。

假设 RV64、小端、F/D 已启用、FLEN=64、访存正常。[初始化代码](https://github.com/riscv/riscv-arch-test/blob/5e3c745b8fb490babcc964a83e594a90d0d41e29/tests/env/rvtest_setup.h#L1493-L1504)清零 `fcsr`，按 RNE 舍入；每次加法前 `fsflagsi 0` 单独清零 `fflags`。依《RISC-V 非特权架构手册》卷 I §21.2–21.3（PDF 第 132–134 页）、§21.6（PDF 第 135 页，浮点加法）、§22.2（PDF 第 140 页）：

- `box(x)`：高 32 位全为 1，低 32 位为单精度位模式 `x`。
- `readS(r)`：若 `r[63:32] = 0xffffffff`，取其低 32 位；否则按单精度规范 NaN 处理。
- `FADD.S` 对两个 `readS` 值求和，向目的寄存器写入装箱后的单精度结果，`fflags` 累积本次异常标志。

## ① `cp_NaNBox_D_S.NaNBox`：结果能否覆盖旧高位？

基线在[初始化第 1598 行](https://github.com/riscv/riscv-arch-test/blob/8a5fb0f3cdacde19c4d0f3ece6205d999719fe50/tests/env/rvtest_setup.h#L1575-L1599)执行 `fmv.w.x f19, x3`，按窄值传入规则，`f19` 的高 32 位已经全为 1。评审版在加法前用 `fld` 写入 `0x0123456789abcdef`，随后用 `flw` 读取两个源。按[加载宏](https://github.com/riscv/riscv-arch-test/blob/5e3c745b8fb490babcc964a83e594a90d0d41e29/tests/env/utils.h#L266-L272)和[数据区](https://github.com/riscv/riscv-arch-test/blob/5e3c745b8fb490babcc964a83e594a90d0d41e29/tests/rv64i/D/D-fadd.s-00.S#L312-L317)，`flw` 只取各数据槽的低 32 位并装箱。

`fadd.s f19, f29, f5` 的两个正数位模式为 `0x1ebc6848` 和 `0x78d5bb49`，无偏指数为 −66 和 114。较小值小于 `2^-65`，远小于较大值的半个 ULP（`2^90`）。因此 RNE 保留较大值，但精确和与舍入值不同：**`f19 = 0xffffffff78d5bb49`，`fflags = 0x01`（NX）**。

假设故障只更新目的低 32 位并保留原架构高位：基线仍得到正确位模式；评审版得到 `0x0123456778d5bb49`，全宽比较会失败。`NaNBox` 只采样 `fd_val[63:32]` 是否全为 1，不检查低位、NX 或写前值。因此覆盖命中本身不能证明这次写回正确。

## ② `cp_fs1_badNB_D_S.pos0`：能否单独发现漏检第一个源？

两版都用 `fld` 保留 `f9 = 0xffffefff00000000` 的全部位。`pos0` 描述的是低位模式；由于高位不是全 1，`readS(f9)` 应为规范 NaN。对 `fadd.s f12, f9, f17`，两版的正确结果均为 **`f12 = 0xffffffff7fc00000`，`fflags = 0x00`**。非法装箱本身不触发 NV。

| 版本 | `f17` 原始位模式及有效值 | 若只漏检 `f9` 的装箱，把它当作 `+0` |
|---|---|---|
| [基线](https://github.com/riscv/riscv-arch-test/blob/8a5fb0f3cdacde19c4d0f3ece6205d999719fe50/tests/rv64i/D/D-fadd.s-00.S#L312-L315) | `0x68f8e11b7698b702`，也按规范 NaN 处理 | `+0 + NaN` 仍为规范 NaN，标志也相同，漏检 |
| 评审版 | `0xffffffff3f800000`，合法的 `+1.0` | `+0 + 1.0` 得 `0xffffffff3f800000`，结果比较失败，标志仍为零 |

`pos0` 只匹配 `fs1_val[63:0]`，两版都满足输入条件。它不约束 `f17`，也不能证明硬件正确处理了 `f9`。评审版提高了对上述故障的检出能力，单凭这一条仍无法排除始终返回规范 NaN 的错误。

## 实际检查

在本配置下，[存取宏](https://github.com/riscv/riscv-arch-test/blob/5e3c745b8fb490babcc964a83e594a90d0d41e29/tests/env/utils.h#L141-L169)将 `FSREG`、`FP_LREG` 分别展开为 `fsd`、`ld`。[`RVTEST_SIGUPD_F`](https://github.com/riscv/riscv-arch-test/blob/5e3c745b8fb490babcc964a83e594a90d0d41e29/tests/env/signature.h#L250-L282)通过临时内存读回完整 64 位结果，再调用 [`RVTEST_SIGUPD_FFLAGS`](https://github.com/riscv/riscv-arch-test/blob/5e3c745b8fb490babcc964a83e594a90d0d41e29/tests/env/signature.h#L141-L162)读取标志。启用 `RVTEST_SELFCHECK` 且参考签名正确时，结果与标志须逐项相等；未启用时仅记录签名，须另行比较。上述检出结论指完成比较后的预期，不代表已经采得覆盖率或实测通过。
