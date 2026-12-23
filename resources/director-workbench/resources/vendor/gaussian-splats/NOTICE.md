# 三维高斯渲染依赖

- `@mkkellogg/gaussian-splats-3d` 0.4.7，MIT License，Copyright (c) 2023 Mark Kellogg。许可证见同目录 LICENSE。
- Three.js 0.170.0，MIT License，Copyright Three.js Authors。许可证见 THREE-LICENSE。
- 下载来源：https://cdn.jsdelivr.net/npm/@mkkellogg/gaussian-splats-3d@0.4.7/build/gaussian-splats-3d.module.js 和 https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js 。
- 对高斯库的本地修改：将文件开头两处 `from 'three'` 改为 `from './three.module.js'`，以独立加载固定版本的本地依赖；其他库内容未改。
- 高斯文件校验、坐标处理、工作台交互、生成服务接口及原创示例位于本项目 modules，不属于上游演示场景。
- 未捆绑 Apple SHARP 模型权重、模型派生物或其示例场景。兼容某种文件格式不表示该文件内容已获商用授权。
