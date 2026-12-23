# 内置素材与第三方组件来源表 / Asset Provenance

> 本表用于商用发布前的知识产权核验。**状态为「待核实」或「商用前必须替换」的条目，不得直接用于正式商业分发**。
> This register supports IP due diligence before commercial release. Entries marked "Unverified" or "Must replace before commercial use" must not ship in a commercial distribution.

## 一、第三方代码与模型（已具备许可文件）

| 组件 | 版本 / 来源 | 许可 | 许可文件位置 | 备注 |
|---|---|---|---|---|
| three.js | r160 / r170 | MIT | `resources/director-workbench/resources/licenses/three-r160-LICENSE.txt`、`resources/vendor/THREE-LICENSE`、`resources/vendor/gaussian-splats/THREE-LICENSE` | 保留版权声明 |
| qrcode-generator | 2.0.4（Kazuhiko Arase） | MIT | `resources/director-workbench/resources/licenses/qrcode-generator-MIT.txt` | — |
| @mkkellogg/gaussian-splats-3d | 0.4.7（Mark Kellogg） | MIT | `resources/vendor/gaussian-splats/LICENSE`、`NOTICE.md` | 仅修改两处 `from 'three'` 导入路径，已在 NOTICE 说明 |
| Mediabunny | 1.65.2（Vanilagy） | **MPL-2.0** | `resources/vendor/mediabunny/package/LICENSE`、`NOTICE.md` | 文件级弱著佐权；未修改库文件，分发须同时提供完整对应源码包 `mediabunny-1.65.2.tgz` 与许可 |
| MediaPipe Tasks Vision + BlazeFace / BlazePose 模型 | 0.10.14（Google LLC） | **Apache-2.0** | `resources/vendor/mediapipe/LICENSE`、`NOTICE.md` | 保留上游 NOTICE 与模型卡声明 |
| video-shotcraft-camera | 内置技能包 | **Apache-2.0** | `resources/director-workbench/resources/skills/video-shotcraft-camera/LICENSE` | 保留 NOTICE / ATTRIBUTION |
| OpenStreetMap 园区数据 | `resources/dongjiao/osm-map.xml`、`park.json`（way/259715485） | **ODbL 1.0** | 文件内 `copyright`/`attribution` 属性；`园区全景.js` 页面署名 | 分发须保留 **© OpenStreetMap contributors** 与 ODbL 链接；衍生数据库须遵守 ODbL 共享条款 |
| suno-engineer | 开源 CC0 技能（2026-11-27 收录） | **CC0-1.0** | `resources/skills-builtin/suno-engineer/来源与许可.txt` | 已本地化修改，保留来源说明 |
| drama-evaluator | MIT（宫凡） | MIT | `resources/skills-builtin/drama-evaluator/LICENSE` | 保留原作者署名 |
| short-drama-director | MIT（Short-Drama Director Suite contributors） | MIT | `resources/skills-builtin/short-drama-director/LICENSE` | 保留原作者署名 |
| short-drama-review | MIT（drama-skills contributors） | MIT | `resources/skills-builtin/short-drama-review/LICENSE` | 保留原作者署名 |
| viral-video-decomposer | MIT（sharon-laicc） | MIT | `resources/skills-builtin/viral-video-decomposer/LICENSE`、`来源说明.md` | 保留原作者署名 |
| viral-video-deconstructor | MIT（Morikawa） | MIT | `resources/skills-builtin/viral-video-deconstructor/LICENSE`、`来源说明.md` | 保留原作者署名 |
| npm 依赖 | 详见 `THIRD-PARTY-NOTICES.txt` | 以 MIT 为主 | `THIRD-PARTY-NOTICES.txt` | 随 `npm run notice` 更新 |

## 二、二进制素材与待核实项

| 路径 | 内容 | 当前状态 | 处置要求 |
|---|---|---|---|
| `resources/director-workbench/resources/pose-gallery/`（73 张 JPG）+ `poses.json` | 姿势参考库，来源标注 `ai-pose-gallery-zh (anhao)`；源码注释称参考图由程序化渲染生成、非复制原图 | **商用前必须替换** | 源码 `pose-gallery-data.js` 已自标「若原数据受版权保护，商用分发前须核实原仓库许可，必要时替换为自建数据」。正式商用前须取得原仓库许可或替换为自建/程序化生成图库 |
| `resources/director-workbench/modules/ad-director.js` | 注释标注源自「用户提供的 Higgsfield 技能包（归档(1).zip）」 | **待核实** | 核实技能包来源与再分发授权；确认改写后的表达为独立原创 |
| `resources/director-workbench/modules/parallax-studio.js` | 注释标注「lan_parallax 版权归属待确认」 | **待核实** | 确认未复用该库源码；如需复用须取得授权 |
| `resources/director-workbench/resources/vendor/Xbot.glb` | 3D 角色模型 | **待核实** | 补充原始来源、作者与许可（如 Mixamo 等需核对再分发条款） |
| `resources/director-workbench/resources/vendor/quaternius-character.glb` | 3D 角色模型，`app.js` 注释标注 Quaternius / CC0 可商用 | **基本可用，需补署名** | 补充 Quaternius 官方来源链接与 CC0 说明 |
| `resources/director-workbench/resources/capture-example/` | 示例扫描房间 `.ply` 与照片 | **待核实** | 核实拍摄者/权利人授权与肖像权 |
| `resources/assets/*`、`src/renderer/assets/*`、`resources/assets/storm.wav` | 图标、示例图、音效、预览视频 | **待核实** | 逐项登记为自产或取得授权；不得含未授权第三方作品 |
| `resources/director-workbench/resources/dongjiao/park.json` 引用的「两张有署名许可的照片」 | 局部深度参考照片 | **待核实** | 确认产品界面中完整展示原作者署名与许可 |

## 三、核验流程

每次发版前按 `RELEASE-CHECKLIST.md` 第 3 节逐项复核本表；新增第三方代码或素材必须先登记来源与许可，再合并入主分支。
