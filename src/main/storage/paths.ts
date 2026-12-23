import path from 'node:path';
import os from 'node:os';
import { BRAND } from '@shared/brand';

export interface ResolvedAppPaths {
  installResourcesDir: string;
  builtinSkillsDir: string;
  assetsDir: string;
  userDataDir: string;
  defaultProjectsDir: string;
  settingsFile: string;
  providersFile: string;
  credentialsFile: string;
  workflowFile: string;
  promptLibraryFile: string;
  windowStateFile: string;
  userSkillsDir: string;
  userSkillsHistoryDir: string;
  skillRegistryFile: string;
  logsDir: string;
  legacyWorkbenchProjectsDir: string;
}

export interface PathResolverOptions {
  userDataDir: string;
  documentsDir: string;
  installResourcesDir: string;
}

/**
 * 参照 AI漫剧工作台的三层路径规范（支持单元测试自定义根目录注入）
 */
export function resolveAppPaths(opts: PathResolverOptions): ResolvedAppPaths {
  const userDataDir = path.resolve(opts.userDataDir);
  const installResourcesDir = path.resolve(opts.installResourcesDir);
  const documentsDir = path.resolve(opts.documentsDir);

  return {
    installResourcesDir,
    builtinSkillsDir: path.join(installResourcesDir, 'skills-builtin'),
    assetsDir: path.join(installResourcesDir, 'assets'),
    userDataDir,
    defaultProjectsDir: path.join(documentsDir, BRAND.defaultProjectsDirName),
    settingsFile: path.join(userDataDir, 'settings.json'),
    providersFile: path.join(userDataDir, 'providers.json'),
    credentialsFile: path.join(userDataDir, 'credentials.enc'),
    workflowFile: path.join(userDataDir, 'workflow.json'),
    promptLibraryFile: path.join(userDataDir, 'prompt-library.json'),
    windowStateFile: path.join(userDataDir, 'window-state.json'),
    userSkillsDir: path.join(userDataDir, 'skills'),
    userSkillsHistoryDir: path.join(userDataDir, 'skills', '.history'),
    skillRegistryFile: path.join(userDataDir, 'skills-registry.json'),
    logsDir: path.join(userDataDir, 'logs'),
    legacyWorkbenchProjectsDir: path.join(documentsDir, BRAND.legacyWorkbenchProjectsDirName),
  };
}

export function getDefaultDocumentsDir(): string {
  return path.join(os.homedir(), 'Documents');
}
