# 研发资料库与标准优先的 Agent

研发资料独立于源码保存，不把 ZIP、原始图纸、报价、采购数据或知识数据库提交 Git。GitHub 上提供导入程序、Agent 工具、策略与虚构数据测试；其他机器需要自行导入获授权资料。

## 本地导入

需要 Node.js 24、Python 3、Poppler (`pdfinfo` / `pdftotext`)；DWG 文字提取还需要 LibreDWG `dwgread`。可通过 `ZHOUZHI_PDFINFO_BIN`、`ZHOUZHI_PDFTOTEXT_BIN`、`ZHOUZHI_DWGREAD_BIN` 指定本机程序，不接受模型指定的执行路径。

在 `zhouzhiai/app` 运行：

```sh
node scripts/knowledge-import-archive.mjs \
  --archive /本地资料/研发设备资料.zip \
  --data /已存在的应用数据目录 \
  --python /受控Python路径 --concurrency 2
```

`--data` 应为服务使用的 `TONGZHOU_DATA_DIR`（本地默认 `app/data`），或通过 `ZHOUZHI_KNOWLEDGE_DATA` 指定的组织共享资料根目录。成员进程沿用现有账号权限，不读取其他成员工作区。

- ZIP 支持 UTF-8、GB18030 及 Unicode 路径扩展；校验路径、软链接、大小、重复名称和文件类型。只接受 PDF、XLSX、DOC/DOCX、PPTX、PNG、DWG，不执行文档里的宏、外链、公式或命令。
- 原件保存在 `knowledge/archives/<ZIP SHA256>/原始资料/`，附来源与逐文件 SHA256 清单。写库前再次校验全部原件；重复导入不重复建版本，内容变化保留历史版本。
- 仅处理本次快照的文件，不顺带重试其他集合。错误记录在本地 `导入报告.json`，存在解析失败或未完成项时命令返回非零；不以空结果冒充成功。
- Excel 保留原工作表、单元格、公式和缓存，不重算，不将历史预算价格写入当前采购价库。DWG 仅提取带实体句柄的文字与属性，不认定空间连接、设备数量或施工正确性。
- `text_ready` 只表示文字层已提取；`partial` / `needs_ocr` 表示仍有扫描页、空白页或图片。即使文字层存在，也不保证曲线、图表和内嵌图像已经覆盖。

## 扫描件 OCR

macOS 可使用现有本地 Vision OCR 流程。Python 需安装 `pypdfium2` 和 Pillow；原图不发往模型服务：

```sh
swiftc -O scripts/knowledge_ocr.swift -o /本地工具/knowledge-ocr
node scripts/knowledge-ocr.mjs --data /应用数据目录 \
  --python /受控Python路径 --binary /本地工具/knowledge-ocr --concurrency 2
# OCR 完成后再次执行同一 ZIP 导入命令，幂等重建索引，不重写原件。
node scripts/knowledge-backend.mjs verify --data /应用数据目录
```

OCR 的原文、真实页码、识别内容和复核标记独立保存。导入报告中的状态仍指**原文字层**；目录另列 OCR 完成、待处理和失败数量。识别完成不代表参数或工程条件已确认。

服务端自动 OCR 使用 `ZHOUZHI_PYTHON` 和 `ZHOUZHI_OCR_BIN`，部署时须指向上述同一套运行时。程序会在领取页面前检查依赖；配置缺失只报告一次运行时错误，不把整库待识别页批量标成失败。

## Agent 如何选资料

普通膜预算与招投标 Agent 每次运行有独立资料选择记录：

1. `membrane_reference_catalog`：先看候选目录，企业准则排在历史案例之前。分类仅按标题/目录提示，不自动赋予审签或认证效力；导入修订次数不是标准发布版本。
2. `membrane_research`：Agent 自行按工况、主题和指定文件版本查询。优先查适用准则，再找型号手册、核算表和案例；检索排名本身不是标准优先级。
3. `membrane_read_reference`：回读实际采用/对照的原页或工作表，支持分段继续和公式缓存查看。仅开放本轮目录/检索中出现的版本，不接受任意文件路径。
4. `membrane_record_basis`：记录采用、对照或排除的资料、具体位置、适用条件、理由、标准检查结果和资料缺口。目录和摘要不算原文读取；没采用标准、OCR 疑点、外链缓存或图纸文字边界须保留待确认说明。
5. `membrane_validate_result`：校验来源读取回执、选择记录、版本与内容是否变化，以及已有业务校验。新查询/读取后须重新记录依据，不能沿用过期选择。详细检查点私有；任务状态仅显示准则引用数量和脱敏后的待确认事项，不泄露原文或内部版本标识。即使业务结果只能返回数字/映射，资料缺口也能在任务状态里看到。

**优先适用标准，不是强行套标准：**压力驱动与电驱动准则不能混用；企业准则不自动等同国家/行业标准；型号参数须核厂家范围。项目采用清单与强制要求或厂家极限冲突时列为待确认，不覆盖清单，也不将冲突隐藏。缺少标准或工况就留空/报告缺口，不编造编号、参数或审批。

绘图条件判断和同版图数量核对仍只使用已核实的本版项目证据，不在这些阶段重新选型。资料选择记录不是工程审签，程序也不能证明模型写出的适用性理由必然正确。

## 验证

```sh
node --test tests/knowledge-archive.test.mjs tests/membrane-reference-basis.test.mjs
node scripts/test-source.mjs
npm run build
node scripts/build-member.mjs
```

新增测试用虚构资料覆盖 ZIP 编码、路径和完整性、重复导入、版本保留、隔离解析、解析失败、公式缓存、DWG 边界、标准候选排序、真实回读、OCR 待确认、版本失效、权限与 Agent 工具闭环。模拟模型传输的测试不等同于真实模型工程验收；真实任务仍需配置有效的 AI 连接。
