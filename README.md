# 法学期末复习资料下载站

期末复习资料的公开下载站：站点源码与全部资料托管在本仓库，站点由 GitHub Pages 直接发布本仓库 `main` 分支根目录。

| 项目 | 地址 |
| --- | --- |
| 在线站点 | <https://baiqiao97.github.io/law-cheatsheet-pdf/> |
| 资料下载 | 站点「全部资料」清单，每项均可直接下载，PDF / ZIP 等支持在线预览 |
| 大部头资料 | [Release v1.0](https://github.com/baiqiao97/law-cheatsheet-pdf/releases/tag/v1.0)（美育讲义、经济法学第三版、荣国权讲义、经济法课件全量包） |
| 源码打包 | <https://github.com/baiqiao97/law-cheatsheet-pdf/archive/refs/heads/main.zip> |

## 资料构成

共 36 份资料 / 约 1.39 GB（其中 32 份在仓库 `files/` 中，另 4 份大部头通过 Release v1.0 提供），按四个分类组织。

[物权与侵权责任法、经济法期末背诵册（课堂重点分题版）](files/property-law-econ-law-cheatsheet.pdf) 共 22 页。第 18 页收录 26 道课堂判断题，第 19 页提供答案与改错理由，第 20 页练习变换限定词。

[刑事诉讼法_复习课照片核对版.pdf](files/%E6%B3%95%E5%AD%A6/%E5%88%91%E4%BA%8B%E8%AF%89%E8%AE%BC%E6%B3%95_%E5%A4%8D%E4%B9%A0%E8%AF%BE%E7%85%A7%E7%89%87%E6%A0%B8%E5%AF%B9%E7%89%88.pdf) 共 6 页。已打印 12 月 29 日复习课四页版的同学，只需补印第 5、6 页。

| 分类 | 内容 |
| --- | --- |
| 法学 | 物权与侵权责任法、经济法、刑法分论、民诉与刑诉复习资料，含刑法案例、课件原题及配套答案、五科交互讲义 |
| 经济法 | 荣国权《经济法学讲义》、2026经济法课后作业汇编及答案、105 题核对表 |
| 经济法课件 | 经济法全套授课版 PPT 与课后作业打包、期末主观题核对原件打包 |
| 美育美学 | 叶朗《美学原理》、大学美育教学参考书、期末参考卷与提纲答题册（6页）、考试提纲速查、旧题与迁移、三书合编 |

超出 GitHub 仓库单文件上限或体量过大的资料（美育讲义 201 MB、《经济法学》第三版 233 MB、荣国权讲义 41 MB、经济法课件全量包 809 MB / 2157 个文件）改用 Release 附件提供。

## 仓库结构

```
index.html                    站点页面（搜索、分类与格式筛选、在线预览）
assets/styles.css             站点样式
assets/app.js                 搜索 / 筛选 / 预览弹窗逻辑
assets/preview.js             通用预览引擎（ZIP、PPTX/DOCX/XLSX、老式 PPT/DOC 文字提取等）
files/                        资料原件，按分类分目录存放
  法学/  经济法/  经济法课件/  美育美学/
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
