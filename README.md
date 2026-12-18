# preparation

我的经历库：把实习、项目、奖项、科研、实践都记在一个地方。每件事有「详情」「数据库」（截图、表格、随手记），还可以按投递方向加不同的描述版本（产品版、咨询版、英文版……），一键复制纯文本粘进简历。

- 网页地址：https://yyhg707.github.io/preparation/
- 谁都可以用。每个人的数据存在**自己的 GitHub 私有仓库**里，互相看不到；这个仓库（公开）只放软件代码，不放任何人的数据。
- 一个人的电脑、手机、平板都读写同一个数据仓库，所以能同步。

## 第一次使用

需要一个 GitHub 账号（免费，https://github.com/signup ）。下面的步骤在电脑浏览器上做一次就行，大约 5 分钟。

### 1. 建一个私有的数据仓库

1. 打开 https://github.com/new
2. **Repository name** 填 `preparation-data`（别的名字也行，后面填一样的就好）。
3. 一定选 **Private**（私有）。公开仓库网页会拒绝连接，因为任何人都能看到里面的内容。
4. 其他选项不用动，点 **Create repository**。

### 2. 获取访问密钥

这个密钥只能读写上面那一个仓库，碰不到你的其他仓库。

1. 打开这个链接，名称、有效期（366 天）和 Contents 读写权限都已经预先填好：
   https://github.com/settings/personal-access-tokens/new?name=preparation&description=preparation+app&expires_in=366&contents=write
2. **Repository access** 选 **Only select repositories**，下拉里只勾刚才建的 `preparation-data`。
3. 往下看 **Permissions**，确认 **Repository** 一栏里有 **Contents: Read and write**（Metadata: Read-only 会自动出现）。**一定要有 Contents**：只勾仓库、不加权限的密钥什么都访问不了，网页会提示"找不到这个仓库，或者密钥没有它的权限"。没有的话，在 Permissions 右边的搜索框输入 `Contents` 添加，并把权限改成 Read and write。
4. 点最下面的 **Generate token**，复制以 `github_pat_` 开头的那串字符。GitHub 只显示这一次，建议存进密码管理器或手机备忘录（不要发到聊天里，也不要发给别人）。

### 3. 登录

打开网页，「数据仓库」填 `你的用户名/preparation-data`（例如 `yyhg707/preparation-data`），「访问密钥」粘贴刚才那串，点连接。其他设备也一样，各登录一次。

密钥丢了或泄露了：到 https://github.com/settings/personal-access-tokens 把旧的删掉，重新生成一个，各设备在「设置 → 更换仓库或密钥」里重填。

### 想长期用，建议复制一份软件

直接用上面的网页地址，软件跟着这个仓库更新：这里改了，你那边也会变；这个仓库哪天删了，网页也就打不开了（你的数据还在你自己的仓库里，不会丢）。

想要一份自己的、不受影响的：在本仓库页面右上角点 **Fork**，复制到自己账号下，然后在你那份的 **Settings → Pages** 里，Source 选 **Deploy from a branch**、分支选 `main`、目录选 `/ (root)`，保存。一两分钟后用 `https://你的用户名.github.io/preparation/` 打开。

## 装成 App

- **Windows（Edge / Chrome）**：打开网页，地址栏右侧点「安装」图标（或菜单 → 应用 → 将此站点作为应用安装）。之后在开始菜单里就能找到。
- **iPhone / iPad（Safari）**：分享按钮 → 添加到主屏幕。
- **三星平板（Chrome 或三星浏览器）**：菜单 → 添加到主屏幕 / 安装应用。

## 同步怎么工作

- 打字时内容先存在本机，停下约 3 秒自动同步到云端；`Ctrl+S` 立即同步。左下角显示同步状态。
- 打开或切回 App 时会拉取别的设备上的修改，之后每 2 分钟再拉一次。
- 同一件事在两台设备上同时改了，会提示冲突，让你选「用云端版本」或「保留本机版本」，不会悄悄覆盖。
- 没网时可以看、也可以改文字，联网后自动补同步；上传和删除截图需要联网。
- 每次保存都是数据仓库里的一次提交，GitHub 上能看到全部历史，误删了可以从历史里找回。

数据仓库里的结构：

```
events/<事件id>.json        一件事的全部文字内容
images/<事件id>/<图片id>.jpg  截图（上传时压缩到长边 1600px）
```

## 在 Windows 上改代码（维护者）

1. 安装 [GitHub Desktop](https://desktop.github.com/)，用 yyhg707 登录。
2. File → Clone repository → 选 `yyhg707/preparation` → Clone。
3. 用任意编辑器改文件。想在本地先看效果：在仓库目录打开终端运行 `python -m http.server 8000`，浏览器打开 http://localhost:8000 。
4. 回到 GitHub Desktop，左下角写一句改了什么 → **Commit to main** → **Push origin**。
5. 一两分钟后网页自动更新。已安装的 App 关掉重开就是新版本。

代码结构：

```
index.html            页面骨架
css/app.css           全部样式
js/app.js             界面：列表、事件页、编辑器、数据库
js/sync.js            本机缓存和云端同步
js/github.js          GitHub 接口
js/richtext.js        富文本清理、复制纯文本
js/ui.js              弹窗、菜单、提示
js/images.js          截图压缩
js/idb.js             本机数据库
sw.js                 离线缓存
```

## 许可证

[MIT](LICENSE)：可以自由使用、修改、再发布，保留原许可证声明即可。

logo 字体 `fonts/prep-logo.woff2` 是 Righteous（Brian J. Bonislawsky / Astigmatic）只保留 logo 字母的子集，按 [SIL Open Font License 1.1](fonts/OFL.txt) 使用，改名为 PrepLogo。
