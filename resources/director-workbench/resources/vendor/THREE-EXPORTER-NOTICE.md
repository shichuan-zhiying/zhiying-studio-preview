# Three.js r160 导出依赖

本轮加入 `GLTFExporter.js`、`TextureUtils.js`，来源为 Three.js 官方 r160，使用 MIT 许可，完整许可保存在同目录 `THREE-LICENSE`。

- https://github.com/mrdoob/three.js/blob/r160/examples/jsm/exporters/GLTFExporter.js
- https://github.com/mrdoob/three.js/blob/r160/examples/jsm/utils/TextureUtils.js
- https://github.com/mrdoob/three.js/blob/r160/LICENSE

本机适配修改：将包名与相对依赖导入改为本目录文件。未声称这些依赖为项目原创。导演台使用 r160；高斯查看器自带另一版本 Three.js，两者通过数字矩阵、PLY/GLB 数据交换，不混用运行时对象。
