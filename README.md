# 云室粒子轨迹实验台

```sh
npm ci
npm run dev
npm run typecheck
npm run build
```

```sh
docker compose up --build
```

Docker 启动后打开 http://127.0.0.1:8020 。

## 三维闭合磁通场（layout = `volume`）

在原有「均匀场 / 反向区 / 关闭」之外新增「三维场」。场在 9×7×5 的交错（MAC）网格上构造：

- **面元法向磁通是未知量，节点矢量是可锁定箭头**。锁定箭头只能加在两个不同深度切片
  （k=1、k=3）上，点击成像区节点可循环锁定 X / Y / Z 分量或解锁。
- 求解在**通量空间**做带权最小二乘（正规方程 + Cholesky），把每个小盒六面通量之和强制为 0
  （div B = 0），因此盒内不会凭空出现源；这不同于逐切片做二维平滑再拼接。
- 约束分三级：锁定与每盒闭合是硬约束；外框三对净通量在可行时强制、冲突时自动软化，
  因此「保住已锁条件」始终成立，六面通量分配表展示锁定不变时各面的剩余分配。
- 平滑度通过邻面通量差分惩罚的权重控制，0–95% 可调。
- `diagnoseFeasibility` 用等式约束最小二乘做一致性核验，列出无法同时成立的锁定箭头与外框通量。

探针粒子（首个粒子）从主平面（z=2）按可调深度偏移与离面发射角出发，做真三维 Lorentz
积分；成像联合显示实算路径（亮实线）、主平面下投影（蓝虚线）与首个偏离切片（红色标记）。

成像筛选与实验保存共用同一个由配置确定性求解出的有效场（见 `experimentKey` 与 `App.tsx`
中的 `solved` memo）。旧的二维记录没有 `volume` 字段，重开后按原布局与原场继续推进。

### 独立核验脚本

脚本位于仓库外的 `/workspace/scripts`，用 esbuild 打包后以 Node 运行（不污染应用依赖）：

```sh
node_modules/.bin/esbuild /workspace/scripts/verify-volume.ts  --bundle --platform=node --format=esm --outfile=/tmp/vv.mjs && node /tmp/vv.mjs
node_modules/.bin/esbuild /workspace/scripts/verify-records.ts --bundle --platform=node --format=esm --outfile=/tmp/vr.mjs && node /tmp/vr.mjs
```

前者覆盖闭合磁通、锁定硬约束、可行/冲突诊断、外框松弛、平滑度与三维积分；后者覆盖三维记录
往返与旧二维记录兼容。
