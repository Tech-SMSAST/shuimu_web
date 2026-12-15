# 清华大学水木书院学生科学技术协会 官网（架构占位版）

水木书院科协官方网站。**内容架构**参照电子系科协文档站（[eesast/docs](https://github.com/eesast/docs)），
**视觉与语言风格**严格遵循[水木书院官网](https://smc.tsinghua.edu.cn/)（清华紫 `#660874`（PANTONE 259C）门户风格，渐变辅助玫红 `#D93379`：
中文主标题 + 英文副标题、“更多”链接、正式书院语体）。

当前版本：**首页为轮播 + 新闻公告；四个资料板块页为占位页，关于我们页承载科协简介**（书院主页 + 编程语言介绍/开发工具/Web开发/学校资源/关于我们），内容待科协成员按下方指引补充。
已上线**账号体系**：普通用户注册/登录 + 头像上传（`site/user/` + `/api/user`，注册仅需账号密码；页头登录后为头像+悬停下拉菜单，支持圆形裁剪上传 JPG/JPEG/PNG）与管理员登录（`site/administrator/` + `/api/administrator`，两套体系核心类完全独立、会话分文件存储，防提权）。

> **架构总纲**：全站采用「静态门户 + 后端 API + 渐进业务」架构，部署于自建服务器
>（Nginx 同域反代，阶段2起提供报名等业务接口）。总体设计、演进路线与各阶段验收
> 要求见 **[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)**（活文档，改架构先改它）；
> 前端门户契约见 [docs/PHASE1-架构设计.md](docs/PHASE1-架构设计.md)。

## 本地预览

前端行为脚本以 **TypeScript 源码**入库（`site/assets/js/**/*.ts`），编译产物 `.js` 不入库，
本地预览前需先构建一次（需 Node.js）：

```bash
npm install          # 首次：安装 TypeScript（仓库根目录）
npm run build:site   # 编译 site/ 下全部 .ts → 同名 .js（原位生成）
```

构建完成后两种方式任选：

1. 从仓库根目录起静态服务：`python -m http.server 8123`，访问
   `http://localhost:8123/site/index/index.html`；
2. 从 `site/` 起静态服务：`cd site && python -m http.server 8080`，访问
   `http://localhost:8080/index/index.html`。

`file://` 只适合纯静态浏览：账号类请求在部分浏览器会被 CORS（Origin: null）拦截，
建议始终用本地 HTTP 服务预览。

改任何 `.ts` 后重新执行 `npm run build:site` 并刷新页面；推送时 `hooks/pre-push`
钩子会自动做全量类型检查（详见 [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) §5）。

> **账号类功能需后端在跑**：登录/注册/头像/轮播管理都调用 `/api`。前端由
> `site/assets/js/infrastructure/api.ts` 统一判断：线上同域；`http://localhost` /
> `127.0.0.1` 且端口不是 3000 时自动指向 `http://localhost:3000`。因此另开终端
> `cd server && npm run dev` 即可，无论静态服务起在 8080 还是 8123。纯浏览门户页面
> 则无需后端。

纯函数自测页：浏览器打开 `tests/selftest.html`，全部用例应显示 PASS（自测加载的也是
编译产物，同样需先构建）。自动化测试：`npm test`（前端纯函数 + 后端服务/仓储）。

**轮播内容管理（管理员入口）**：

```bash
# 1) 启动后端（首次先 cd server && npm install）
cd server && npm run dev        # 端口 3000；首次启动创建 server/runtime_data/
                                # （user/、admin/、banners.json，均不入库）
# 2) 浏览器打开 http://localhost:8123/site/admin/ 或 http://localhost:8080/admin/
#    未登录会自动跳转 ../administrator/ 管理员登录页
# 3) 首次启动的管理员由 ADMIN_INITIAL_PASSWORD 指定；未指定时服务端生成随机口令，
#    写入 server/runtime_data/admin/initial-admin-password.txt（首次登录后请立即在
#    “账号管理”里修改口令，并删除该文件）。系统不再内置 admin/admin123456。
# 4) 保存轮播写入 server/runtime_data/banners.json（不再改写 site/ 源码），
#    首页每次加载经 GET /api/banners 读取。
```

管理员登录页也可从普通登录页（`site/user/signin.html`）底部的「管理员登录」入口进入。
线上（服务器部署后）直接访问 `https://域名/admin/`，无需启动任何本地进程；
部署方式见 `server/deploy/`（Docker Compose + Nginx + TLS 终止）。

## 目录结构

```
shuimu-web/
├── agent.md                       # 开发主协议（先读，再动代码）
├── README.md                      # 本文件
├── package.json                   # 根工作区：TypeScript 依赖与 typecheck/build 脚本
├── hooks/pre-push                 # Git 钩子：推送前类型检查硬门禁（core.hooksPath=hooks）
├── .gitattributes                 # 钩子脚本强制 LF（防 CRLF 破坏 sh 解析）
├── docs/
│   ├── ARCHITECTURE.md            # 总体架构设计（活文档：后端/部署/演进路线/TS 工具链）
│   └── PHASE1-架构设计.md          # 前端门户接口契约
├── tests/selftest.html            # 纯函数自测页（浏览器原生断言）
├── server/                        # 后端：NestJS，按 API 板块组织（src/api/）
│   ├── src/                       #   入口 / 配置 / 公共层 / 业务板块
│   ├── test/                      #   Node 原生 test + tsx 单元/服务测试
│   ├── deploy/                    #   nginx.conf / docker-compose.yml / build-deploy.mjs
│   ├── Dockerfile                 #   后端镜像（上下文=仓库根）
│   ├── .env.example               #   环境变量示例（生产首次启动必须设置初始管理员口令）
│   ├── runtime_data/              #   运行时数据（账号哈希、会话、banners.json，不入库）
│   └── assets-library/            #   素材库（约 200MB，已移出 site/ 部署单元）
└── site/                          # 前端源码（构建产物见 server/build/site）
    ├── index/                     # 首页板块（书院主页，自包含：页面+专属脚本+专属数据）
    │   ├── index.html             #   首页
    │   ├── assets/banner.service.ts  #   首页专属脚本：轮播服务（产物 .js 不入库）
    │   └── data/banners.js        #   首页静态兜底数据（运行时数据在 server/runtime_data/banners.json）
    ├── user/                      # 用户板块（登录/注册页，自包含）
    │   ├── signin.html            #   账号登录页（卡片底部挂管理员登录入口）
    │   ├── signup.html            #   注册页（账号+密码+确认密码+隐私同意）
    │   └── assets/                #   auth.service.ts（全站页头登录态）+ avatar.service.ts（头像：
    │                              #     悬停菜单/拖拽缩放圆形裁剪/上传）+ signin/signup.ts（表单）
    ├── administrator/             # 管理员登录页（深色控制台风格，独立工具页）
    │   ├── index.html
    │   └── assets/administrator.ts
    ├── admin/                     # 轮播管理页（需管理员登录；Cookie + CSRF → PUT /api/banners）
    │   ├── index.html
    │   └── assets/admin.ts        # 管理页脚本源码（编译产物 admin.js 不入库）
    ├── profile/                   # 个人信息设置页（资料 / 改密 / 导出 / 注销）
    │   ├── index.html             #   头像卡 + 资料表单 + 账户安全区
    │   └── assets/profile.ts      #   资料与账户脚本（产物 .js 不入库）
    ├── languages/index.html       # 编程语言介绍（占位页）
    ├── tools/index.html           # 开发工具（占位页）
    ├── web/index.html             # Web 开发（占位页）
    ├── school-resources/index.html  # 学校资源 School Resources（占位页）
    ├── about/index.html           # 关于我们（科协简介，自首页迁入）
    ├── privacy/index.html         # 隐私说明（注册勾选入口；含导出/注销说明）
    ├── tsconfig.json              # 前端 TS 编译配置（strict 全开，原位产出 .js）
    └── assets/                    # 全站共享资源（各板块如需图片，放各自文件夹内）
        ├── img/                   # 在用的少量图片
        │   ├── logo/                  # 品牌标识（页头/页脚/内页 logo、题字、印章标题）
        │   ├── icons/{arrow,func}/    # 箭头 / 功能图标
        │   ├── qrcode/ texture/ deco/ bg/  # 二维码 / 背景纹理 / 装饰 / 横幅底图
        │   └── thu-logo.png           # 页头清华徽标（在用）
        ├── 说明.md                # 素材库说明（完整素材库已移至 server/assets-library/）
        ├── css/                   # 样式层（板块同名文件夹 + common 公用）
        │   ├── common/            #   公用：base / layout / footer / subpage（子页横幅占位卡）
        │   ├── index/             #   首页板块：index.css（轮播/新闻公告）
        │   ├── languages/         #   编程语言介绍板块：languages.css（空占位）
        │   ├── tools/             #   开发工具板块：tools.css（空占位）
        │   ├── web/               #   Web 开发板块：web.css（空占位）
        │   ├── school-resources/  #   学校资源板块：横幅/占位区背景接线
        │   ├── about/             #   关于我们板块：about.css（简介双栏/统计卡）
        │   ├── user/              #   用户板块：user.css（登录/注册极简卡片）
        │   ├── administrator/     #   管理员板块：administrator.css（深色控制台登录卡）
        │   └── admin/             #   管理页板块：admin.css（自内联抽出）
        └── js/                    # 全站公用行为层（TS 源码入库，编译 .js 不入库）
            ├── types.d.ts             # 类型层：window.SMSK 命名空间与共享契约
            ├── config/site.config.ts  # 配置层：站点唯一配置源
            ├── infrastructure/        # 基础设施层：errors / dom / logger / api
            ├── services/             # 业务行为层：nav / nav-collapse / topbar / backtop
            └── main.ts               # 组装根：读配置 → 装配服务（加载顺序见其头注）
```

**板块目录约定**：每个板块一个文件夹（如 `site/languages/`），`index.html` 为该板块入口。
今后为板块补充图片、子页面等资源时，一律放在该板块自己的文件夹内；通用素材放 `server/assets-library/`，不要放回 `site/` 部署路径。

## 如何补充内容

| 要补充的内容 | 位置 |
| :--- | :--- |
| 首页轮播内容（管理员入口） | 登录 `site/admin/` 编辑；运行时写入 `server/runtime_data/banners.json`。`site/index/data/banners.js` 仅作 API 不可用时的静态兜底 |
| 科协简介正文与统计数字 | `site/about/index.html`（关于我们页，2026-09-28 自首页迁入） |
| 新闻 / 公告条目 | `site/index/index.html` 的 `.news-flex` 双栏面板 |
| 板块页正式内容 | 对应 `site/<板块>/index.html` 的 `.placeholder-zone` 区域 |
| 板块主题标签（子主题入口） | 对应 `site/<板块>/index.html` 的 `.topic-list` |
| 板块图片/附件 | 放在对应板块文件夹内（如 `site/languages/images/`），页内相对引用 |
| 联系方式 / 版权 / 友情链接 | 内容页的 `.footer`（同一份标记，改时全局替换；user 登录/注册为裸页，admin/administrator 为独立工具页，均无页脚） |
| 站点参数（轮播间隔、日志级别等） | `site/assets/js/config/site.config.ts`（唯一配置源，改后需重新编译） |
| 配色 / 字号 / 间距 | `site/assets/css/common/base.css` 的 CSS 变量（全站令牌） |

注意：新增板块页面时，建立 `site/<板块名>/index.html`，在 `body` 上写
`data-page="板块id"`，并在 `#nav-list` 增加对应 `<li data-page>`，`nav.service.ts`
会自动完成当前页高亮。

## 账号、安全与数据

- 会话：登录成功后服务端签发不透明令牌，写入 **HttpOnly + SameSite=Strict Cookie**
  （用户 `smsk_user_session` / 管理员 `smsk_admin_session`，7 天有效，生产环境 `Secure`）；
  浏览器 JS 读不到令牌，也不再写入 localStorage（localStorage 只缓存账号名用于首屏）。
- CSRF：配套下发非 HttpOnly 的 `smsk_user_csrf` / `smsk_admin_csrf` Cookie；前端
  `authFetch` 对 POST/PUT/DELETE 自动附加 `X-CSRF-Token`，服务端常数时间比对；
  写请求同时做 Origin 同源校验。已有令牌的服务端集成仍可用 `Authorization: Bearer`
  （免 CSRF）；浏览器登录响应不再返回令牌。
- 口令：Node `scrypt` 加盐哈希（异步，不阻塞事件循环）；账号不存在时执行等价哈希，
  避免时序枚举；登录/注册有 IP + 账号维度限流与失败锁定（5 次失败锁 15 分钟）。
- 数据：`server/runtime_data/`（0600 文件 / 0700 目录，写入保留 `.bak`，损坏自动回退）。
  账号、资料、头像、轮播均在 Web 文档根之外。
- 用户权利：个人信息页支持修改口令、导出 JSON 数据、注销账号；注册页要求勾选
  《隐私说明》（`site/privacy/index.html`）。管理员可在后台重置用户口令。
- 管理员：首次启动由 `ADMIN_INITIAL_PASSWORD` 指定口令（未指定则生成随机口令到
  `runtime_data/admin/initial-admin-password.txt`）；登录后可在“账号管理”改密、新建管理员。

## 部署

```bash
npm run build:deploy                 # 编译 .ts + 生成 server/build/site 部署单元（剔除源码/素材库）
cp server/.env.example server/deploy/.env
# 编辑 .env：至少设置 ADMIN_INITIAL_PASSWORD
cd server/deploy && docker compose up -d --build
```

Nginx 配置见 `server/deploy/nginx.conf`：静态站 + `/api` 反代 + CSP/HSTS/缓存规则；
后端容器以非 root 运行，数据挂载到命名卷 `/data`。详见 `docs/ARCHITECTURE.md`。

## 开发协议

本仓库开发遵循 `agent.md` 主协议（契约先行两阶段法、文档注释基线、架构分层、
无行数上限（不为拆而拆）、统一日志、禁 console.log、延迟提交等）。改动前请先阅读。

## 风格参考

- 视觉规范来源：[水木书院官网](https://smc.tsinghua.edu.cn/)（主色清华紫 `#660874`（辅助玫红 `#D93379`），
  中文主标题+英文副标题版式，页脚含书院门户式信息栏）
- 内容架构来源：[电子系科协文档站](https://docs.eesast.com/)
  （Languages / Tools / Game / Web / Machine Learning / Contests 板块划分）
