# 合同评审流程指引单文档审核任务

# 05合同评审流程指引：单文档审核修订
日期2026-11-19，用户已确认本轮计划。你是执行工程师，Codex审查/最终验证。主项目/私有GitHub基线15dc8f3d50e98090e9616c966cab6bfd1f2a1925，02方案e688e82、PRD163c07c、需求0d5c571、spec47b87de、核心代码c14430e。执行副本HEAD f27ef4d只作本次文本基线。
## 背景
05为2026-11-08旧说明，把第0步写成未来、自动类别推荐/Agent部署写成已采用；原数据敏感性与准确性、100%引用/0编造/30秒及计划存在无依据承诺。需逐节讲清当前功能、规则来源与推导、两页区别、Skill/Tool实际落地边界和未验证。第一版“面试作品展示＋受控试用”，未标记v1.0；下一版日常真实审查未立项，不新增功能/人员/样本/日期承诺。
## 允许改的文件
唯一：AI合同审查工作台_面试作品集/05_合同评审流程指引_功能说明.md。
可只读已审01/02/03/04、资料文件/SDLC/spec/历史审查、开发任务与验收记录、运行源码和测试。
## 禁止
其他文件任何变更（HANDOFF/README/代码/测试/Schema/源PDF/制度data/原始工作流/Skill/Tool/json/图片/zip/WordPDF），不新建项目文件/依赖/检查脚本；不联网/API，不读凭据/.local/data/真实合同，不访问D盘，不Git提交推送。执行副本缺本地制度/Skill/Tool/构建文件不代表主项目缺失，不为链接复制资料。
## 负责人本轮只读证据（可引用“负责人核对”，不声称你亲自读D或跑库）
A SQLite以mode=ro读取：8表；clauses16、review_checklist9、process_steps9、responsibility_matrix38、roles10、faq9；category_no恰为0..37。没读PDF逐条审查或重新生成，不证明脱敏彻底、数据有效性/授权。保护data生成脚本/JS/JSON/SQLite、PythonTool/schema/Skill的哈希已本地留存，本轮不改。
B D盘有运行文件/tools/contract_review_policy_tool.py/json、运行文件/skills/合同评审流程指引/SKILL.md，执行副本/当前Git可能未跟踪，使用纯文本路径说明，不做执行副本假链接。这是本地参考实现/指令/工具描述，不是已安装全局Skill或已注册MCP/扣子/Claude工具。
Python仅标准库：get_guidance(category_no, category_name=None,is_major=False,involves_guarantee=False,report_level='none',method_preference='auto',db_path=None)，CLI guidance/search，payload参数或stdin；DB_PATH为运行文件/data/合同评审制度库.sqlite。类别0..37及report/method枚举ValueError，缺库FileNotFoundError，CLI INVALID_JSON退出2、ValueError/FileNotFoundError→TOOL_ERROR退出1；不直接返回schema声明的CATEGORY_NOT_FOUND/DATA_UNAVAILABLE；未封装超时/重试/HTTP鉴权，其他异常不全捕获；没有通用JSONschema运行时校验。category_name用于输出元信息，不验证其与编号匹配。布尔类型等严格校验不足，不虚构强校验。SQL仅SELECT但sqlite3.connect并未设置强制只读URI；不要把“代码只执行读取”写成底层强制只读权限保证。
Python规则meeting=method_preference=='meeting' or (review_default=='meeting_required' or is_major or involves_guarantee)；report只追加审批节点并影响8/9步；不上报查step<=8，上报全步；固定7级审批基序+report节点；固定12条引用ID；read_rules从SQLite读取；search按article/topic/text/tags字符串包含，支持article/tags过滤，limit1..20，并非语义检索。
Tool JSON只是描述参数/返回/部署选项，接口描述与Python错码/部分字段/类型约束不完全一致，不写成已注册工具或已通过全量契约验收。meta实现含category_no/category/report_level/method_preference/is_major/involves_guarantee，JSONmeta只列policy_version/desensitized/generated_at；允许不复制全契约，只列差异及以实际实现为准，不改json。
Skill为参考编排指令，包含自然语言映射/追问、不确定时用0/默认false/上报有提醒等，与主第0步显式人工选择不是同一运行机制。工具不可用时旧Skill仍提供“所有合同须评审/9项通用清单”的兜底指令；未确认制度版本适用性时不能把这当跨组织通用事实。没有Agent真实运行/自然语言映射评测/可靠解释证据。记录不确定类别/上报指令冲突或默认边界，不顺带修Skill。
## 必须修订的内容
1 元数据：当前文档版本/日期/待Codex技术审查，发布标签分开；读者路线/资料范围、当前三条路径引用02/spec，不把law_check描述为当前可用。明确本地已实现独立指引页+主工作台第0步+共享JS；Python/Skill描述是本地参考产物，Agent部署/识别能力未实现。脱敏不等于授权/可外发或可公开；Git不含data，本地包/主项目有数据，clone不完整。不新增原PDF内容或37类完整责任矩阵；用原05中已有少量例子+引用解释，避免复制制度全文。
2 区分数据条款原文（实为脱敏摘录，非逐字正式原文）、数据结构、确定性代码推导、UI解释文案；12条引用为预置相关条款集合，非为每条结论动态证明/100%覆盖。共享core内仍硬编码审批7级/12引用ID/默认3天/上报第9步及解释文案，不写全部规则来自DB“改数据即可”；制度变更需同时核查数据、核心、两页固定文案、Tool/Skill、测试/生成物。DB可用只验证matrix基本形状，不保证完整库/授权/版本有效；缺引用/流程/清单返回warnings，部分字段默认值不能代替核对。
3 规则精确：trigger=类别meeting_required OR major===true OR guarantee===true；meeting=method meeting OR trigger（有效枚举），online与trigger冲突按会议。report不是会议升级条件，仅显式选择none/company/group，追加审批/8或9步；不会从合同主体/投资/担保自动判上报，无“none冲突检测第三种”。meeting_if_major与online在算法上都不单独触发，只要major/guarantee仍触发；分类UI担保默认不等于core强制（显式guarantee false可取消）。core非法report/method回none/auto，与Python拒绝不同。用户主动选meeting只输出原因文案，不证明有权批准额外会议。类别空拒绝、0必须显式选，不默认0不推荐类别。担保履约保函例外仅UI说明/人工确认，core不读合同识别。
4 两页状态和能力必须明确对照：
- 主第0步：开始前validateReviewForm通过才进入；类别空、major/guarantee false、report none、method auto，无预览；按类别guarantee_default仅UI预勾可取消；人工条件→生成预览→确认或跳过；任一条件变化旧预览/确认失效；返回重置会话。预览含结论/原因/类别/牵头/方式/上报/审批/时限/12相关引用/8或9流程/免责声明/数据warnings；**不展示独立页6项准备、9项勾选清单/全文库检索/归档全部卡片/指引复制下载打印按钮**，不要把core有checklist等同主页面已渲染。main不做自动分类/标题推制度类别；合同类型控件与制度类别不同，不发真实类型/extra D01。
- 确认/跳过再次校验当前合同/立场/重点，再startReview。真实模式随后另弹外发DeepSeek确认，取消零审查POST，接受才发正文/立场/重点；制度库和第0步条件不发模型，不写result_json/合同审查Markdown/服务端记录（D03）。确认不是审批、跳过不等同免评审。快速示例仅演示模式绕过第0步，非示例不保证9/9/9；真实模式仍发送确认/API，参照02/03。
- 独立页：初始类别5首屏自动生成，快捷5/6/28；类别改变只syncCategoryMeta（担保默认），其他条件改变不自动重算、**旧结果不失效**，需再次生成；reset回类别5、major false/report none/method auto，清空结果，不像main空类别会话；再生成重建勾选清单，进度清零，勾选只页面内存不当完成审批；导出模板始终[ ]不保存勾选状态（但当前导出有下列缺陷）。
- 独立页展示6项准备、9清单、流程8/9、会议/线上规则、归档上报问责卡片、12相关脱敏依据、16条关键词全文检索。引用/流程数量仅在本地这版完整数据下，非通用硬保证。规则core共用不等于两页state/UI/output一致。
5 新观察缺口必须记录唯一POL-01：独立页compute()直接返回CORE.computePolicy，其结果字段category；buildMarkdown(g)及下载文件名却读取g.c.category，未见c别名。静态调用链推断：复制的try/catch会提示复制失败，下载buildMarkdown可能抛错无法产物。**本轮未点按钮/未运行复现，不宣称已修复或成功导出**。将“提供按钮/设计模板/旧历史验证”与当前可用性分开，不能保证复制下载可用或已成功导出免责。打印用window.print且CSS隐藏输入/library/actions等，不等于独立PDF生成器/已验排版，浏览器存PDF待人工复核。不要改代码，只在05/交付报告记新缺口，其他文档不动。
独立页旧结果滞留记POL-02（与main已失效不同，不编已解决）；Tool描述/Python错误码/字段/强校验差异记POL-03；Skill未部署及不确定0/default/兜底的适用边界可POL-04，避免冒用03既有D/G/N编号。A-01专属02无引用条目提示词冲突不要重用。
6 降级区分：
- main core/DB缺失或isDbUsable不通过→原因/禁用类别/预览不可生成，可跳过；core只浅校验matrix，任意不完整库不一定安全降级。
- 独立页 !DB/!CORE直接整页替换错误说明，不能说可跳过继续审查；存在但字段缺失可能抛错，不保证统一错误/安全兜底。
- JS computePolicy DATA_UNAVAILABLE/CATEGORY_REQUIRED/CATEGORY_NOT_FOUND，session PREVIEW_REQUIRED；不是Python错码，也非真实HTTP模型error。不可用/不适用不凭记忆输出“所有合同必审”之类跨组织规则。
7 原文“材料不提前3天导致会议无效”“金额比例等不敏感”“Tool决定什么是真的/数据库就准确”“纯JS更快更便宜”“每结论100%条款/测试集0编造”收回或标缺证；不加法律有效性/数据合规建议。制度指引只是特定版本特定组织条件下准备提示，不替代审批/法律意见。37类映射原概括可能不完整（未列36/37），避免用精简表冒充全矩阵；主页面必须人工选，不说自动类别映射准确。
8 原T-01～10编号唯一保留，按原2026-11-08历史自述、后续P1-1/整理记录可支持部分、当前静态观察、新缺口与本轮未重跑区分；不是一概原记录无效，也不能依据旧通过推断新导出/全路径可用。T09原9步当前none基础8/report9；T10 8审批节点≠9流程步；T05 Python仅参考、主JS显式布尔；T08仅历史390px不扩展375/Safari/跨浏览器。86工程/1368有效输入规则对照只是历史、不是100%全部输入/完整schema/自然语言/质量/制度适用性；不说本轮跑过。
9 旧30秒/90%/85%/退回降30%/100%/0编造表全部标未批准历史目标或撤无来源“当前”数，不设新样本3-5人/20-30标题/日期/阈值。旧“下一步”区分第0步已接（人工不自动）、材料模板/类别推荐/部署/埋点/版本diff多角色未实施未批准，不重排P2、不恢复扣子，未来另立项不承诺。
10 文件/复现换新路径运行文件/data、demo、tools、skills；作品集docs构建是AI合同审查工作台_面试作品集/docs/_build_docs.py（主项目有、执行副本可能无）。数据生成会写制度数据，本轮禁跑；展示为获授权隔离副本维护命令而非推荐改正式数据。给只读Tool CLI从项目根可复制PowerShell命令（Python前置可用、库需本地获准），guidance/search/stdin实际参数，不声称本轮执行。生成/Tool/Skill/json/数据路径不做缺文件假链接，用纯文本。主页面双击入口运行文件/双击查看演示.cmd或双击启动.cmd，独立页可在资料齐全时直接打开或同源服务/顶栏入口；不是单个HTML完整自包含。
11 网络/安全：纯规则计算不发审查POST/模型调用；HTTP模式加载JS/制度资源是同源本地GET，不笼统说零网络；制度不发模型不代表后续真实正文不出机。数据/合同外发边界引用02/spec，不引入新供应商承诺。No token。
12 面试30秒/2分钟稿保留但诚实区分本人已做/参考设计/历史测试/新观察未修，不吹“30秒效果/AI不记错/Tool准确/Agent跑通”；作品集源文档已更新而旧WordPDF/PNG/60文件zip仍旧，本轮不构建不更新包。保持标准“AI 初审辅助，不构成法律意见”，还要具体流程不替代正式制度/审批的说明。
## 验收命令
git diff --check；git -c core.quotepath=false diff --name-only仅05；内联Node/PowerShell检查相对链接/标题或HTML锚点/表格列数，10个T编号保留唯一，POL01..04如采用编号唯一不碰现D编号。全文人工核对“制度数据/推导/展示/Agent参考、两页状态、历史/本轮”。不得新增检查脚本，不读.local，不跑86/1368/浏览器/API/数据生成/Tool CLI/zip/WordPDF构建。
## 交付
按节原问题→修订→依据；两页功能差异与POL静态缺口摘要；实际命令/退出码；未验证/风险/待决策；唯一改动文件且未提交推送。QUOTA如实结束不编造，最多两轮退回。正文聚焦功能说明，不复制01/02/03/spec全表或写大量重复任务过程；命令验证详情放交付回复，由负责人留正式审查记录。


## 退回修订

第一次退回，背景/唯一允许文件05/禁止范围/验收沿用首单。其他文件、代码、Skill/Tool/data/原资料/图片/zip不改；不读.local/D盘/凭据，不网络/API/运行测试/新建项目脚本，不提交推送。
请修正：
1 缺定位基线：元数据/依据用简短一段给主项目15dc8f3d50e98090e9616c966cab6bfd1f2a1925、代码c14430e、已审02 e688e82/spec47b87de引用。无需长SHA表。
2 原05把第0步和“模型推荐类别”均放在未来计划；不能在修订记录、§14.2等说旧稿把自动类别推荐写成已采用。旧稿确实选择了Skill+Tool设计，但部署未验证；写“设计选择/未来设想与当前落地需区分”，不把没说过的话归给原稿。旧“材料不提前3天→会议无效或返工”为过强推断已收回合理。
3 §8.1 isDbUsable不通过，独立页“同左，整页错误”不实：只有!DB或!CORE在脚本开头替换整个body；DB/CORE存在但矩阵不可用时，若init/renderClauseLibrary等先行路径能走通，renderResult取到!g.ok只替换#result显示“无法生成评审指引”；其余字段异常可能在到达这里前抛错。改成条件性、精确的路径，不保证整页错误。main仍禁用类别/可跳过。
4 T07混淆两套检索：页面filterClauses实际article+topic+text串中包含，**不含tags**；Python search_clauses才含article/topic/text/tags且支持精确article和tags过滤。全文检索描述各归属正确。
5 §6.4“历史版本曾做过相关验证”和§6.1“旧历史没有覆盖此路径”都不能写为全面已知：目前可引用的是旧05 T01..10自述及P1/整理历史记录，未见独立页复制/下载成功的明确证据，别拿主工作台合同审查导出记录替代独立指引导出。改成“未见能证明当前独立页复制/下载成功的对应记录”，保持静态推断/本轮未点未复现界限。
6 §8.2不要把上游401/429/408等原状态和本地HTTP状态、安全错误码放同一串。本文不需抄HTTP错码表，直接引用spec并举本地403/504与UPSTREAM_INVALID安全码分层说明即可；第0步/Python/模型HTTP三者仍分开。
7 精简执行过程话语：§0.4“不读.local/D/不改HANDOFF/不提交”是DeepSeek任务边界不是产品说明；元数据资料范围的“不读D”与负责人只读核对会自相矛盾。限定“执行工程师未读D；负责人只读核对见0.3”，正文只保留本轮不改代码/数据/不运行验证的必要说明；完整任务禁令放交付回复，不需原样重复。
8 规则解释补一句：review_default=online与meeting_if_major在当前trigger公式中均不单独触发；显式major/guarantee仍触发，主动method meeting仍会议。不要说保函例外已被软件识别/审定。
9 状态和免责声明：采用唯一文档技术待审状态，保留“AI 初审辅助，不构成法律意见”和流程不替代正式制度/审批；最终由负责人更新状态。POL-01..04保留各1个定义，10个T编号唯一定义；保持正文读者可独立理解，不依赖聊天交付回复才能找到功能事实。
验收只git diff--check/name-only及内联静态链接/锚点/表格/编号。交付逐点修订、实际命令/退出码和未验证项，唯一05文件。


## 实际交付与负责人终审

执行状态、退回情况及负责人验证详见资料文件/SDLC/GUIDANCE-REVIEW-20261119.md。
