# 物权与侵权责任法、经济法 期末背诵册

《物权与侵权责任法、经济法 期末背诵册》PDF 的公开托管仓库：文件本体与下载站点同仓存放，可克隆、可打包下载。

| 项目 | 说明 |
| --- | --- |
| 在线站点 | <https://baiqiao97.github.io/law-cheatsheet-pdf/> |
| 文件下载 | [`files/property-law-econ-law-cheatsheet.pdf`](files/property-law-econ-law-cheatsheet.pdf) |
| 原始直链 | <https://raw.githubusercontent.com/baiqiao97/law-cheatsheet-pdf/main/files/property-law-econ-law-cheatsheet.pdf> |
| 源码打包 | <https://github.com/baiqiao97/law-cheatsheet-pdf/archive/refs/heads/main.zip> |
| 文件规格 | PDF 1.7 · 12 页 · 1,337,054 字节（1.33 MB） · 文本可选中，非扫描件 |

## 内容结构

**物权与侵权责任法（第 1—4 页）** — 必背 01—02（过错责任原则、精神损害赔偿）、两道比较题（用益物权与担保物权、善意占有与恶意占有）、选择题补充 A—E（物权变动与所有权、无权处分与善意取得、共有与相邻关系、担保物权与清偿顺位）。

**经济法（第 5—12 页）** — 简答 01—14（法律部门、不正当竞争、消费者权利、税法要素、公共财政、垄断协议、经营者集中、市场支配地位、商业秘密、经济法基本原则、立法因素、行政垄断、竞争法特征、网络不正当竞争）、论述 15—17（反垄断法理论基础、反不正当竞争法定位、经济法的经济性与规制性）、案例 18—19（网络消费纠纷、货币政策工具的作用与传导）。

## 仓库结构

```
index.html                              站点页面（下载页 + 在线预览 + 内容导览）
assets/styles.css                       站点样式
assets/app.js                           直链复制与按需载入 PDF 预览
files/property-law-econ-law-cheatsheet.pdf   PDF 原件
.nojekyll                               关闭 Jekyll 处理，静态原样发布
```

站点由 GitHub Pages 直接发布本仓库 `main` 分支根目录，因此页面与 PDF 同源，`index.html` 中的相对路径在任何子路径部署下均可用。

## 本地预览

```bash
# 任选其一，在仓库根目录起一个静态服务器
python -m http.server 8080
npx serve .
```

随后访问 <http://localhost:8080> 即可看到与线上相同的下载页。

## 使用声明

本站与仓库内的全部内容仅供个人学习使用，著作权归原作者所有。
