# 实验学习助手 · 教师班级版

面向大学物理实验的学习与教学工具。学生按“记录 → 计算 → 反馈”三个主步骤完成实验；教师建立班级、发布任务、查看提交版本和修改过程，并汇总班级共性问题。

## 功能

- 128 个实验主题，504 组教学模拟数据，1512 道练习，393 条知识库资料。
- 原始数据输入和表格导入、图线展示、单位与公式核查、分级学习提示。
- 本地数学公式排版，支持手机宽度浏览。
- 教师/学生账号、班级邀请码、作业要求和截止时间、版本化提交、教师反馈。
- 提交进度、待批阅和需修改筛选、常见问题分布、CSV 名册导出。
- 按账号或浏览器隔离记录。教师只能查看本班学生主动提交的作业版本。

示例数据均为教学模拟数据，不能当作真实仪器测量。

## 学生的三步流程

1. **记录 `/data`**：选择实验、录入或导入数据。记录代号自动生成并在当前浏览器记住；可展开设置修改。
2. **计算 `/calculation`**：先写自己的计算结果与步骤；观察、条件核查及参考结果按需展开，未核实的项目保留待确认。
3. **反馈 `/diagnosis`**：查看依据，在同页记录修改与验证，再返回计算更新结果。

旧链接继续可用：`/experiment` 打开记录页，`/review`、`/observations`、`/checks` 打开计算页对应区域，`/revision` 打开反馈页的修改记录。现有记录格式继续兼容；旧的单份草稿会按原来的实验迁移。

## 本轮体验更新（2026-11-30）

- 各实验分别保存当前标签页的草稿，切回时恢复读数、自己的计算、导入来源及修改记录。账号、记录代号与课程之间保持隔离；浏览器存储不足时会说明刷新前需复制内容。
- 计算页始终展示结果、单位与步骤；公式、参考和高级输入按需展开，空计算不会被伪装成已完成证据。
- 伏安法采用成对读数表，支持从 Excel 复制粘贴、中文表头识别和替换撤销。CSV/XLSX 继续支持原字段名，中文单位表头也可直接导入。
- 计算旁显示本次读数和明确单位；手机可展开查看。未写入的新读数、缺测和高级 JSON 内容分别如实显示。
- 输入错误只出现在对应步骤，返回后仍能处理；已修正的读数会清除对应问题。切换实验后，旧实验的自动检查结论立即撤下。
- 载入样例或清空已有内容前确认；旧确认不会作用到之后切换的实验。自动分析保留学生自己的答案、步骤和单位。

草稿保存在当前标签页的浏览器存储中，不等同于跨设备备份；已提交的历史记录继续保存在后端数据库。原始上传文件过大、浏览器存储关闭或空间不足时，页面会说明仅能保留当前页面内存中的内容。

## 本地启动

需要 Python 3.11 或更新版本。

```sh
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.txt
cp .env.example .env
python -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```

打开 http://127.0.0.1:8000/；班级空间位于 `/classroom`。创建教师账号后建立班级，再邀请学生使用各自的学生账号加入。

`start.sh`、`start.cmd` 和 macOS 启动器的默认端口也是 8000。端口被占用时，可先设置 `TUTOR_PORT` 再启动，例如 `TUTOR_PORT=8001 sh start.sh`。

默认不启用外部大模型。需要使用时，在本机或托管平台设置 `OPENAI_API_KEY` 与 `ENABLE_LLM=true`，不要将真实密钥提交到仓库。未设置 `ENABLE_LLM` 时视为关闭。

在自己的电脑上可以直接注册教师账号。公开部署必须设置 `REQUIRE_TEACHER_INVITE=true`，并单独设置只有管理者知道的 `TEACHER_INVITE_CODE`。学生加入班级仍使用老师生成的 8 位班级邀请码，与教师注册码不是同一个码。不要把真实教师注册码写进仓库。

本机默认提供 `/docs`、`/redoc` 和 `/openapi.json`。公开部署请设置 `ENABLE_API_DOCS=false`；Dockerfile 与 `render.yaml` 已经默认关闭。

`POST /api/v1/knowledge/reload` 会重新读取服务器上的知识库文件，只有已登录的教师账号可以调用。

## 数据和配置

- `app/data/`：项目自带的实验资料、教材对照及知识库，应随源码保留。
- `data/`：运行时 SQLite 数据库，由程序初始化。该目录不上传 GitHub。
- `.env`：本机配置，不上传 GitHub；仓库只提供空白配置示例 `.env.example`。
- 班级提交保留提交当时的完整过程。之后的私人修改不会改变已交版本，再次提交会形成新版本。
- 截止后仍允许提交并标记迟交；教师可结束或重新开放收集。

详见 [教师班级版使用说明](教师班级版使用说明.md)、[快速启动说明](QUICKSTART.md) 和 [知识来源](KNOWLEDGE_SOURCES.md)。

## 验证

```sh
python -m pip install '.[dev]'
python -m pytest -q
node tests/session_input_state.cjs
node tests/experiment_drafts_state.cjs
node tests/paired_readings_state.cjs
node tests/validation_state.cjs
node tests/task_integrity_state.cjs
```

本轮运行了 216 项相关 Python 测试（含 52 个子测试）与五组前端状态回归；旧文案断言更新后单项复测通过。浏览器以本地模拟数据验证了粘贴与刷新后撤销、实验切回与刷新恢复、25 Ω 错误反馈到 250 Ω 修正复验，以及 320/375 像素宽度。未使用真实学生记录或付费模型回答。

## 部署

这是包含 Python 后端的应用。部署时运行 `uvicorn app.main:app --host 0.0.0.0 --port "$PORT"`，配置 HTTPS、持久数据库目录和数据库备份。GitHub 用于保存与更新源码；在 Render 中部署时保留现有环境变量和持久数据库配置，并补上下面列出的新变量。源码包更新不会自动修改托管服务配置。

公开部署需要在 Render 的 Environment 中设置：

| 变量 | 建议 |
| --- | --- |
| `REQUIRE_TEACHER_INVITE` | `true` |
| `TEACHER_INVITE_CODE` | 自定一串只有管理者知道的注册码，不要提交到 GitHub |
| `ENABLE_API_DOCS` | `false` |
| `ENABLE_LLM` | 继续保持 `false`，除非准备好了密钥 |

Docker 镜像会带上 `app/data`、`models/`、`standards/` 和 `anomaly_module/models/`，异常检测才能读到模型与实验标准。

仓库不包含真实学生记录、账号数据库、登录 Cookie 或本机 API 密钥。
