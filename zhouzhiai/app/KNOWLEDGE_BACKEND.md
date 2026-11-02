# 供应商资料后端

当前范围：SQLite 后端数据层，原件、来源、版本、正文提取、处理状态和备份。现已提供工作台入口及已登录用户的聚合准备状态接口；未开放资料目录索引、检索、问答、向量库或自动 WPS 同步。

数据库为 `TONGZHOU_DATA_DIR/knowledge/knowledge.sqlite3`，原件继续保存在外盘归档目录。数据库保存相对路径和 SHA256，不把 2 GB 原件重复写入数据库。数据目录必须已存在，不会在外盘不可用时回落到内置盘。

使用部署的 Node 24 执行：

```sh
node scripts/knowledge-backend.mjs import --data /指定外盘数据目录 --snapshot knowledge-data/supplier-manuals/指定快照
node scripts/knowledge-backend.mjs extract --data /指定外盘数据目录 --python /受控Python路径 --concurrency 2
node scripts/knowledge-backend.mjs status --data /指定外盘数据目录
node scripts/knowledge-backend.mjs verify --data /指定外盘数据目录
node scripts/knowledge-backend.mjs backup --data /指定外盘数据目录
```

PDF 本地工具通过 `ZHOUZHI_PDFTOTEXT_BIN`、`ZHOUZHI_PDFINFO_BIN` 指定。提取不联网、不调用 AI、不执行 Office 宏或公式。大型 PPT 只读取 ZIP 中必要 XML，保留页序，不受对话上传的 30 MB 限制。

`collections` 是资料集合；`imports/import_items` 保留快照成员；`documents/document_versions` 保留逻辑文件及版本；`blobs/blob_locations` 按内容去重；`extractions/extraction_attempts/content_units/processing_issues` 保存提取历史、租约、真实页码或工作表及待处理原因。重复导入不会增加版本，内容变化新增版本，不覆盖旧版。后台读取正文须同时给出集合与版本 ID。

状态含 `pending/running/text_ready/partial/needs_ocr/media_only/failed`。文字层就绪不等于图像、图表或工程事实已经全面核验。PDF 低文字页、图片标为待 OCR；视频仅登记原件，未转写。Excel 保留单元格地址、缓存值与公式，不重算或推断日期；原始样式及完整对象仍在原件中。

数据库启用 WAL、外键和完整同步，处理按文件提交，超时租约可恢复。备份使用 SQLite 在线备份 API；恢复时必须同时保留备份引用的外盘原件及其来源清单。未来接前端或问答前，需另外实现用户权限、索引、引用定位和接口审计，不能直接公开数据库文件或本地路径。

## 扫描页与图片 OCR

数据库迁移到版本 2，增加 `ocr_jobs/ocr_results`，按原件 SHA256、真实页码／图片／幻灯片及引擎版本关联。OCR 文字、坐标与复核标记单独保存；`content_units.text` 原文字层和原件不被覆盖，后台 `units()` 返回独立的 `ocr` 字段。任务有租约，可在中断后继续，重复排队不会重复创建结果。

Mac 使用本机 Vision 离线识别，受控 Python 只渲染获准的 PDF 单页或读取 PPT 和表格内嵌栅格图片，不执行宏或嵌入对象。原始视频仍未转写。识别评分只用于标记疑点，不能当作事实准确率；工程参数和单位需对照原件复核。

```sh
node scripts/knowledge-ocr.mjs --data /指定外盘数据目录 --python /受控Python路径 --binary /受控本机OCR程序 --concurrency 2
```

`GET /api/knowledge/status` 只返回已收录数量和 OCR 准备进度；须经过现有管理员或客户端登录验证，不返回资料正文、文件路径、来源链接、识别引擎或服务配置，也不开放写操作。该入口与膜预算平台的八个账号授权相互独立。

## 管理员 AI 与共享资料读取（2026-10-30）

- 资料数量、OCR 进度和复核统计只向管理员返回。普通账号的知识库页面暂为待开放提示，不提供后台状态、资料管理或 AI 抽检接口。
- 管理员可手动发起资料抽检：选定资料最多 8 个片段；轮换抽样最多 8 份资料、每份最多 2 个片段。调用现有 AI，保留输入摘要、当前版本、页码、原文与 OCR 分离的证据和结果，记录在外盘 `knowledge/ai-reviews.json`。不修改原文、OCR、识别疑点或源数据库。
- 抽检不是全库审核。引用必须匹配本次提供的来源 ID。服务重启后的运行中记录标为中断；可重新发起。调用不设八分钟总时限，可停止。
- 智能工作助理与桌面智能体共用 `zhouzhi_knowledge` 只读能力。成员进程由父服务提供固定的组织资料根目录，只查询共享手册数据库，不能提交任意路径或读取其他成员工作区。按需关键词查询当前版本片段，未建立前端或全文/向量索引，不代表语义全覆盖。简单闲聊不要求查库。
- 后续专用前端问答复用同一策略：资料优先；未覆盖时允许 AI 通用补充，明确标注“AI 补充说明”；具体设备参数、安全操作、兼容性及认证缺证据则待确认。OCR 疑点不自动认定为厂家要求。公开资料补充需获准联网并保留真实来源。专用索引与问答页面仍未开放。
- 桌面智能体沿用已有发送/鉴权/完成提醒链路，本次不改变动作素材、激活状态或客户端安装文件。后端更新即可让其发送的设备问题按需使用共享资料。
- 仅更新 Mac mini；不更新云服务。

### 待机知识气泡

- AI 抽检仅提出最多 3 条原文摘句，12～110 字；逐字验证来自本轮片段，低置信 OCR 不可用于摘句。管理员核对适用范围后手动发布/停用，保存于外盘 `knowledge/idle-tips.json`。
- `/api/knowledge/tips` 对已登录成员只返回已发布、仍对应当前资料版本的短句和资料名/页码；不返回后台状态、AI 分析、路径或完整原文。资料版本变化后旧短句自动停止展示。
- 桌面端通过可信工作台 IPC 接收气泡内容，不自行连接外部网络。闲置至少两分钟、两次提示至少间隔十分钟、同次运行不重复；输入、处理任务、休息或隐藏形象时不弹。可关闭知识小贴士。知识气泡直接说明适用物料或部件，“再讲讲”在气泡内展开，“出处”按需查看，不自动填入或发送问题。
- 此项涉及客户端内置形象脚本，已有安装包需要更新一次；设备授权沿用，不需要重新激活。云端不更新。
