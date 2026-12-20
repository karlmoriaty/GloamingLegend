# 名称查重记录

> 查询日期：2026-12-18。结果随网络与注册状态变化，发布日需复查。
> 本文件只记录实际查询结果，不伪造未执行的查询。

| 项目 | 查询方式 | 结果 | 结论 |
| --- | --- | --- | --- |
| GitHub 仓库 | `gh repo view` | `PUBLIC` · github.com/karlmoriaty/GloamingLegend | 本项目占用 |
| npm 包 `@gloaminglegend/runtime` | registry GET | HTTP **404** | 未发布；scope 待确认 |
| npm 网页 | npmjs.com GET | HTTP **403**（反爬） | 以 registry 为准 |
| NuGet `GloamingLegend.SceneModel` | flatcontainer GET | HTTP **404**（跟随重定向） | 未占用 |
| NuGet `GloamingLegend` | flatcontainer GET | HTTP **404** | 未占用 |
| 域名 `gloaminglegend.dev` | `curl https://gloaminglegend.dev` | HTTP **000**（DNS 未解析） | 当前未注册/未解析；发布前复查 |
| 商标 | 专业检索 | **未执行** | 由作者委托检索并记录 |

## 发布日复查命令

```powershell
curl.exe -s -o NUL -w "%{http_code}`n" https://registry.npmjs.org/@gloaminglegend%2Fruntime
curl.exe -s -L -o NUL -w "%{http_code}`n" https://api.nuget.org/v3-flatcontainer/gloaminglegend.scenemodel/index.json
gh repo view karlmoriaty/GloamingLegend --json visibility,url
```

若任一包名/域名被占用，发布前由作者决定改名或购买；不得带冲突发布。