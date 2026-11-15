已获产品负责人确认，执行目录分类及Windows双击启动（一张任务）。背景：v1=面试展示+受控试用；主项目D盘已验收cddd3f7；当前执行副本5c364b1，稀疏副本缺少内部数据/生成件，不代表主项目没有。
目标布局（根目录）：
运行文件/{demo,tools,skills,data}，内部沿用英文目录以减少路径错误。
测试文件/tests及测试说明.md。
资料文件/SDLC（原SDLC全部迁移）；资料文件/开发任务与验收记录（根TASK-*.md迁移）；资料文件/参考资料（根image*.png，只有主项目有）。
AI合同审查工作台_面试作品集：只保留README、01–05、docs、assets；原demo/示例合同.md迁至本作品集assets/示例合同.md（主项目侧由负责人处理）；不保留第二份运行代码。
交付包/：旧根同名zip移入，由负责人重建可独立展示运行包。
根保留README.md(新总入口)、HANDOFF.md、.gitignore、.git、.local；原始Workflow-law_check-draft-5848和公司制度PDF目录不移动不改不读，仅资料索引指向。

允许：
1 将当前副本的作品集demo/tools/skills迁至运行文件下同名目录；tests迁至测试文件/tests。改被迁代码的路径/导入/测试定位，业务规则/契约不变。
2 SDLC全目录移入资料文件/SDLC，根TASK-*.md移入资料文件/开发任务与验收记录；修现行Markdown链接（历史验收命令可保留并标历史路径）。HANDOFF更新现行入口，历史不伪造重跑。
3 新建运行文件/双击启动.cmd、双击查看演示.cmd及可选PowerShell辅助启动脚本，README说明、测试说明、资料索引、根README、更新作品集README、.gitignore。
4 新增资料文件/整理工具/migrate_local_extras.py，供Codex在D盘执行，默认--dry-run，必须显式--apply。只处理稀疏副本未包含的主项目额外文件：
原作品集/data ->运行文件/data(整个目录字节不变)；
原作品集/tools/contract_review_policy_tool.py及.json与README.md ->运行文件/tools同名；
原作品集/skills/合同评审流程指引 ->运行文件/skills同名；
旧SDLC剩余未迁稿 ->资料文件/SDLC；原rootTASK剩余 ->资料文件/开发任务与验收记录；
原demo/示例合同.md ->作品集assets/示例合同.md；
rootimage*.png->资料文件/参考资料；
rootzip->交付包；
作品集docs/assets/01–05留原位，文档生成脚本docs/_build_docs.py仍在原位置。
脚本仅对明确映射执行，输出源目标计划；不删除/覆盖，不递归删除；严格resolve所有源目标均在给定项目root内，目标已存在则拒绝，任何冲突在移动前全量预检。禁止动.git/.local/原始工作流/PDF。读取内部数据内容不允许；数据仅文件移动，hash由Codex验证。不要复制出制度数据，不改生成件、不自动打包上传。
禁止其他业务改动、删除任何文件、修改结果契约/规则/模型提示词；不得安装依赖、联网调用、读配置凭据或data、访问D盘项目内容、Git提交/推送。使用当前副本人工fixture；不要为测试复制内部数据。

启动规格：
.cmd可在Windows资源管理器双击，路径支持中文/空格、工作目录与脚本目录无关（%~dp0，正确引用）。启动前检查node可用，保持错误可见。PowerShell优先pwsh无则系统PowerShell，兼容5.1隐藏输入Read-Host -AsSecureString，密钥只当前进程不写文件/不回显/不进命令行/不放浏览器；允许不输入密钥启动服务演示。不得持久修改执行策略/安装依赖；必要进程级Bypass有说明。
默认127.0.0.1:8765，支持现有REVIEW_PORT。服务就绪后自动打开URL。重复启动要检查healthz确认为本应用且上游配置状态等字段合理，再提示复用；未知占用拒绝，不能冒充成功或kill他人进程。服务前台可Ctrl+C；如果开服务新窗口后台必须Hidden，尽量不新增隐藏服务，用同终端node、轻量就绪等待辅助开浏览器，结束清理辅助进程不能误杀。不要启动需用户操作可见窗口以外无关程序。
离线.cmd直接打开运行文件/demo/合同审查工作台.html，无key无网络。页面自身仍是原本同源确认机制，不重复API，不把本地服务描述成离线推理。

测试：
node --check 运行文件/tools/local_contract_review_server.mjs
node --check 运行文件/tools/deepseek_review_provider.mjs
node --test --test-isolation=none 测试文件/tests/contract_review_local.test.mjs 测试文件/tests/contract_review_result.test.mjs 测试文件/tests/local_contract_review_server.test.mjs 测试文件/tests/contract_review_policy_integration.test.mjs
原86测试保留断言内容，只调整路径；新增少量有意义的迁移/启动边界测试可行，但不要靠删断言过关。git diff --check；检查Markdown相对链接。启动/浏览器无法运行如实说，不声称已双击。迁移脚本dry-run于临时虚构目录验证防越界/冲突，全程临时文件在已有.local小型文件或D盘由Codex做。不做真实API测试。
交付：文件迁移映射、额外文件脚本与dry-run说明、启动与密钥生命周期、实际命令退出码、未验证事项、Git diff统计；不提交。Codex最多退回两轮后独立验证D盘/浏览器/zip并推送GitHub。
