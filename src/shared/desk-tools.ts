export type LocalAction = 'upscale' | 'desub' | 'split_av' | 'frame_cut' | 'last' | 'first' | 'frame';
export type EditRequest = {
  project: string;
  source: string;
  action: LocalAction;
  seconds?: number;
};
export type WorkshopFile = {
  rel: string;
  url: string;
  kind: 'video' | 'image' | 'audio';
  label: string;
  duration?: number;
  width?: number;
  height?: number;
};
export type Voice = { name: string; culture: string; gender: string };
export type VoiceRequest = { project: string; voice: string; rate: number; text: string };
export type MediaCopy = { project: string; source: string; label: string };
export type MediaInspection = { ffmpeg: boolean; ffprobe: boolean; voices: Voice[] };

export type VideoToolAction = 'check' | 'install' | 'help';
export type VideoTools = { ready: boolean; canInstall: boolean; cancelled?: boolean };
