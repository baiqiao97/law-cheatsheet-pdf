# 法学期末复习资料下载站

期末复习资料的公开下载站：站点源码与全部资料托管在本仓库，站点由 GitHub Pages 直接发布本仓库 `main` 分支根目录。

| 项目 | 地址 |
| --- | --- |
| 在线站点 | <https://baiqiao97.github.io/law-cheatsheet-pdf/> |
| 资料下载 | 站点「全部资料」清单，每项均可直接下载，PDF 支持在线预览 |
| 大部头资料 | [Release v1.0](https://github.com/baiqiao97/law-cheatsheet-pdf/releases/tag/v1.0)（美育讲义、经济法学第三版、荣国权讲义、经济法课件全量包） |
| 源码打包 | <https://github.com/baiqiao97/law-cheatsheet-pdf/archive/refs/heads/main.zip> |

## 资料构成

共 24 份资料 / 约 1.37 GB（其中 20 份在仓库 `files/` 中，另 4 份大部头通过 Release v1.0 提供），按四个分类组织：

| 分类 | 内容 |
| --- | --- |
| 法学 | 物权与侵权责任法与经济法、刑法分论、民事诉讼法五科背诵册与复习讲义，自学册与预测题 |
| 经济法 | 荣国权《经济法学讲义》、2026经济法课后作业汇编及答案 |
| 经济法课件 | 经济法全套授课版 PPT 与课后作业打包、期末主观题核对原件打包 |
| 美育美学 | 叶朗《美学原理》、大学美育教学参考书 |

超出 GitHub 仓库单文件上限或体量过大的资料（美育讲义 201 MB、《经济法学》第三版 233 MB、荣国权讲义 41 MB、经济法课件全量包 809 MB / 2157 个文件）改用 Release 附件提供。

## 仓库结构

```
index.html                    站点页面（搜索、分类与格式筛选、在线预览）
assets/styles.css             站点样式
assets/app.js                 搜索 / 筛选 / 预览弹窗逻辑
assets/preview.js             通用预览引擎（ZIP、PPTX/DOCX/XLSX、老式 PPT/DOC 文字提取等）
files/                        资料原件，按分类分目录存放
  法学/  经济法/  经济法课件/  美育美学/
template.html                 页面模板（由脚本填充资料清单后生成 index.html）
```

页面与 PDF 同源发布，`index.html` 中的相对路径在任何子路径部署下均可用。

## 本地预览

```bash
python -m http.server 8080
# 或
npx serve .
```

随后访问 <http://localhost:8080> 即可看到与线上相同的下载站。

## 使用声明

本站与仓库内的全部内容仅供个人学习使用，著作权归原作者与出版社所有。
本站所有文件由gpt6.3 astra操刀整理。
