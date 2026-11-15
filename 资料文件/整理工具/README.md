# migrate_local_extras.py

供 Codex 在 D 盘主项目根目录执行，只迁移当前稀疏副本没有、但主项目额外存在的文件。默认 **dry-run**，必须显式 `--apply` 才移动。

## 用法

```powershell
python 资料文件\整理工具\migrate_local_extras.py --root "D:\Ai-workspace\AI合同审查工作台"
python 资料文件\整理工具\migrate_local_extras.py --root "D:\Ai-workspace\AI合同审查工作台" --apply
```

`--root` 必填且必须已存在。脚本先打印完整计划；`--apply` 在移动前再次检查目标，不删除、不覆盖、不递归删除。退出码：`0` 完成/无待迁移，`1` 预检或移动失败，`2` 根目录不可用。

## 明确映射

| 源（相对项目根） | 目标（相对项目根） | 类型 |
|---|---|---|
| `AI合同审查工作台_面试作品集/data/` | `运行文件/data/` | 整目录移动，字节不变 |
| `AI合同审查工作台_面试作品集/tools/contract_review_policy_tool.py` | `运行文件/tools/` 同名文件 | 文件 |
| `AI合同审查工作台_面试作品集/tools/contract_review_policy_tool.json` | `运行文件/tools/` 同名文件 | 文件 |
| `AI合同审查工作台_面试作品集/tools/README.md` | `运行文件/tools/` 同名文件 | 文件 |
| `AI合同审查工作台_面试作品集/skills/合同评审流程指引/` | `运行文件/skills/合同评审流程指引/` | 整目录 |
| 根 `SDLC/` 中剩余未迁稿 | `资料文件/SDLC/` 同相对路径 | 文件 |
| 根 `TASK-*.md` 剩余未迁稿 | `资料文件/开发任务与验收记录/` 同名文件 | 文件 |
| `AI合同审查工作台_面试作品集/demo/示例合同.md` | `AI合同审查工作台_面试作品集/assets/示例合同.md` | 文件 |
| 根 `image*.png` | `资料文件/参考资料/` 同名文件 | 文件 |
| 根 `*.zip` | `交付包/` 同名文件 | 文件 |

作品集 `docs/`、`assets/`、`01`–`05` 和 `docs/_build_docs.py` 留在原位，不由本脚本处理。

## 安全边界

- 所有源/目标在移动前 `resolve` 并校验位于给定 `--root` 内；符号链接/联接和越界路径拒绝。
- 目标已存在、目标父路径不是目录、多个源映射到同一目标均拒绝；这些检查在移动前完成。
- 不进入 `.git`、`.local`、`Workflow-law_check-draft-5848`、`公司制度`；不遍历或读取内部数据内容，`data/` 只做整目录移动。
- 只使用 `os.rename` 移动，不做复制、不删除、不覆盖、不递归删除；跨卷失败会报错而不是退化为复制。
- 不做 hash、打包、上传或生成件修改。数据 hash 由 Codex 独立核验。

## 本轮验证限制

当前执行环境没有 Python 解释器，脚本只做了静态审查，未实际跑 dry-run。Codex 在 D 盘应先跑第一次命令核对计划，再 `--apply`；并用临时虚构目录补测目标冲突和越界（临时文件放 `.local` 或 D 盘临时目录）。
