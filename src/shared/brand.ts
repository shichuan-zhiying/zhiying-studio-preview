/**
 * 集中品牌配置文件（一键改名唯一真源）
 * 后期确定正式商品名称时，只需修改此处常量并把旧名加入 legacyDataDirNames，
 * 应用启动时会自动识别旧数据目录并支持平滑迁移。
 */
export const BRAND = {
  appId: 'com.zhiying.studio.preview02',
  internalSlug: 'zhiying-studio',
  displayName: '智影画布工作室 0.2 预览版',
  shortName: '智影综合工作台',
  editionLabel: '工作室预览版',
  version: '0.2.0-beta.4',
  /** 存于 %APPDATA%\<dataDirName>\（参照 AI漫剧工作台规范） */
  dataDirName: '智影画布工作室 0.2 预览版',
  /** 默认项目根目录：%USERPROFILE%\Documents\<defaultProjectsDirName>\ */
  defaultProjectsDirName: '智影画布工作室 0.2 预览版',
  /** 未来正式改名后，将旧测试版目录名列于此以支持平滑迁移 */
  legacyDataDirNames: [] as string[],
  /** 兼容一键导入的旧软件默认目录名 */
  legacyWorkbenchProjectsDirName: 'AI漫剧工作台',
  /** Electron 自定义受控媒体协议 */
  mediaProtocol: 'zy-media',
} as const;
