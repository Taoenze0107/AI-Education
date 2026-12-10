# Version 1.2.0

- 公开部署默认要求教师注册码（`TEACHER_INVITE_CODE` 与 `REQUIRE_TEACHER_INVITE`）。自己的电脑不设置这两项时，仍可直接注册教师。学生加入班级继续使用 8 位班级邀请码。
- 重新加载知识库仅已登录的教师账号可以调用。
- 未设置 `ENABLE_LLM` 时默认为关闭，与示例配置、Docker 和 Render 说明一致。
- `/docs`、`/redoc`、`/openapi.json` 可配置。本机默认开启；Docker 与 Render 默认关闭。页面里的 API 文档链接默认隐藏，只有健康检查报告文档开启时才显示。
- 浏览器流程在重新加载知识库前先注册教师账号。
- Docker 镜像包含异常检测模型、`standards/`，并保留 `app/data`。
- 粘贴伏安法读数时，电流表头为 A 会换算为 mA，与文件导入一致。
- 2026-10-19 对六门实验单位提示的文案修改是有意的，验证摘要已按当前目录更新。
- 删除仓库根目录不再提供页面的旧前端副本。
- 版本号统一为 1.2.0，本地默认端口统一为 8000。
- `requirements.txt` 与开发依赖改为精确版本，并在 Python 3.11 上复测。
- 增加 GitHub Actions：推送或拉取请求到 `main` 时运行 pytest 与 `tests/*.cjs` 状态脚本。

# Version 1.1.0 — accessible revision

- Added guided evidence entry with optional advanced JSON, matching examples for all three experiments, and custom experiment selection.
- Connected every existing API operation to the interface, including explicit session creation, session browsing/pagination, detailed histories, outcome recording, knowledge browsing/search/reload, and service status.
- Added direct access to all four teaching hints and the full explanation, without requiring extra attempts.
- Added complete session JSON export and restoration after a browser refresh. Earlier attempts remain available for inspection and outcome recording.
- Added keyboard navigation, visible focus, a skip link, labelled controls, grouped inputs, linked validation errors, live status messages, responsive layouts, and reduced-motion/forced-colors styles.
- Added session-list and knowledge-document API endpoints, finite-number and whitespace validation, and safer knowledge reloads that preserve the last valid library on failure.
- Added macOS, Linux, and Windows launchers; rule-based operation requires no API key. Improved package data and Docker persistence configuration.
- Included backend and browser regression tests, setup instructions, and verification notes.

The original project folder is separate from this revised copy. The interface and teaching content remain in Chinese, with English quick-start instructions.
