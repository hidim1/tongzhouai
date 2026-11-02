# Mac mini 图纸本机接口

安装验证：AutoCAD 2026 for Mac，自带 `AcCoreConsole.app`，通过固定 AutoLISP 脚本执行。没有安装第三方 CAD 插件，没有调整用户 AutoCAD 的启动套件或降低代码加载保护。

## 当前已接入

- 智能工作助理的工作模式：上传 DWG / DXF 后读取文字、图层、块和文字对象标识。
- 膜预算平台：图纸资料读取，使用原生转换结果生成二维 PNG 预览。
- 内部接口：DWG / DXF 双向另存；按对象 handle、原文字和新文字进行核对后修改，输出新的 DWG / DXF。
- 原上传文件不修改。统计是图元/图层/块统计，不是设备、采购数量或制造级算量。

当前没有新增自然语言任意制图工具、三维自动设计、DWG 成果交付按钮或 PDF 打印功能。文字修改接口可由后续经过授权的图纸工作流调用；附件里的内容不能作为执行指令。

## 运行配置

进程：登录用户的 LaunchAgent `cn.crossflow.zhouzhi.autocad`，登录后自动启动。只监听 `127.0.0.1:14328`；不得把这个端口映射到公网，也不由业务网关直接反向代理。

配置和令牌位于本机 `~/Library/Application Support/ZhouzhiServer/config/`，权限 0600。令牌不写入网页、安装包、仓库或返回给普通用户。应用后台使用：

```
ZHOUZHI_CAD_URL=http://127.0.0.1:14328
ZHOUZHI_CAD_TOKEN_FILE=<private token file>
```

队列、输入副本、输出、独立运行配置及日志实际位于外接数据盘的 `ZhouzhiServer/data/cad-service`。内部 ASCII 路径别名用于兼容脚本读取器，不把文件转移到内置盘。启动及运行期核对外盘 UUID、挂载位置、权限和实例标识；磁盘失效时停止服务，不创建空数据目录作为回退。

CAD 子进程使用独立运行配置，串行执行。原生进程只允许访问自己的 CAD 任务目录和运行配置；数据盘中的其他工作区、账号登记文件以及常用私人目录受到本机文件访问规则限制。外部参照不在已核对范围内，必须单独上传并核对。

AutoCAD 的正常授权必须继续有效。当前是用户登录后运行的本机服务，不是退出用户后仍保证可用的系统守护进程。

## 内部协议

所有请求携带 `Authorization: Bearer <private token>`。除健康检查外还须携带 `X-Zhouzhi-CAD-Scope`，值为应用工作区绝对数据路径的 SHA-256。SDK 自动设置；普通用户不提供或选择它。

- `GET /v1/health`：私有就绪状态、能力、队列长度。
- `POST /v1/jobs`：JSON 字段 `action`、`format`、`data`，可选 `edits`、`requestId`。
- `GET /v1/jobs/:id`：本工作区任务状态。
- `DELETE /v1/jobs/:id`：取消本工作区排队或执行中的任务。
- `GET /v1/jobs/:id/artifacts/drawing.dwg`、`drawing.dxf`、`drawing.json`：仅可下载成功任务的固定成果；校验长度及 SHA-256。

`action` 仅允许 `inspect` / `replace_text`；`format` 仅允许 `dwg` / `dxf`；`data` 是文件内容的 Base64，不接受文件路径、脚本、命令行或任意 AutoLISP。单文件最多 30 MB，最多同时接收 12 个排队/运行任务。相同工作区、文件内容、动作及请求标识复用已有排队/成功任务；服务重启不自动重放执行中的修改。

文字修改先完成所有对象校验，再开始修改。`edits` 为最多 200 项：

```json
[{"handle":"2CF","expected":"原文字","replacement":"新文字"}]
```

对象仅限 TEXT、MTEXT、ATTRIB，旧文字必须一致。一个对象不能在同一请求中重复修改。不支持超出 BMP 的扩展字符。明细最多提取 25,000 个顶层图元，达到上限会明确标记 `truncated`；不得把部分读取描述为完整审查。

调用代码：`app/server/autocad/client.mjs`。读取可用 `extractCadDocument()`，转换可用 `convertCad()`，其他受控任务通过 `submitCad()`，返回检查结果和受校验的成果下载函数。未配置接口的其他部署继续使用原有图纸处理路径，不尝试连接这台 Mac。

## 已完成验证

- 原生进程执行、DWG 读取、DXF 输入与输出、DWG 重新打开。
- 中文文字按 handle 修改并另存，重新读取核对；原测试图纸哈希不变。
- 认证、工作区作用域、串行队列、重复请求、取消、重启与磁盘失效行为。
- 原生文件访问规则：本任务可读、账号登记文件拒绝读取。
- 普通成员的工作模式图纸上传，以及项目图纸读取、PNG 预览链路。

本机接口不依赖公网连通。公网入口和最终数据增量迁移仍按迁移计划完成；此项配置不切换现有云端用户入口。
