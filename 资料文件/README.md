# 资料文件索引

这里是项目资料，不是运行代码。历史文档保留当时的路径、命令和验证边界；新入口以根目录 `README.md` 和 `HANDOFF.md` 顶部当前段为准。

## SDLC

- [项目基线](SDLC/PROJECT-BASELINE.md)：全项目事实、能力边界、里程碑、六阶段索引。
- [第一版意图](SDLC/intent.md)：为什么做、为谁做、成功标准。
- [剩余计划](SDLC/plan.md)：依赖、关卡、责任、阻塞。
- [计划审查记录](SDLC/PLAN-REVIEW-20261114.md)：本轮审查结论。

主项目还可能包含 `spec.md`、`DOCUMENT-REVIEW.md`、`SIX-STAGE-REVIEW.md` 等旧稿；Git clone 或稀疏执行副本可能未包含，不代表 D 盘主项目缺失。迁移脚本会把旧 `SDLC/` 中尚未迁走的文件按相对路径移入本目录。

## 开发任务与验收记录

- [记录索引与历史路径说明](开发任务与验收记录/README.md)
- 原根目录 `TASK-P0-1-local.md`、`TASK-P0-2-local.md`、`TASK-P0-3-local.md`、`TASK-P1-1.md`、`TASK-V1-PLAN-DOCS.md`。

## 参考资料

- [说明](参考资料/README.md)
- 根目录 `image*.png` 仅主项目有；迁移后在 `参考资料/`，不进入 Git。

## 整理工具

- [migrate_local_extras.py](整理工具/migrate_local_extras.py) 与 [使用说明](整理工具/README.md)：默认 dry-run，显式 `--apply` 才移动；只处理明确映射，不读取文件内容，不删除、不覆盖，严格限制在项目根内。

## 不移动、不改、不读

- 原始工作流：`Workflow-law_check-draft-5848/`
- 公司制度 PDF：`公司制度/`

这两处只在索引中指向，不参与迁移、打包或 Git。内部数据与 PDF 的读取边界按项目既有规则执行。
