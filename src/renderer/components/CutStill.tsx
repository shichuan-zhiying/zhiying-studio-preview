import { memo, useEffect, useRef, useState } from 'react';
import { Film, ImageOff } from 'lucide-react';
import type { CanvasFlowNode, TimelineClipItem } from '@shared/canvas-types';

// Decoding is bounded and transient. Thumbnails are painted locally, never serialized into a project.
type DecodeTask = (done: () => void) => () => void;
let running = 0;
const pending = new Set<() => void>();
function pump() {
  while (running < 2 && pending.size) {
    const job = pending.values().next().value!;
    pending.delete(job);
    job();
  }
}
function schedule(work: DecodeTask) {
  let cancel: (() => void) | undefined;
  const run = () => {
    running++;
    cancel = work(() => {
      running--;
      pump();
    });
  };
  pending.add(run);
  pump();
  return () => {
    pending.delete(run);
    cancel?.();
  };
}

function VideoStill({ url, at }: { url: string; at: number }) {
  const target = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = target.current!;
    canvas.hidden = true;
    let stop: (() => void) | undefined;
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting)) return;
        observer.disconnect();
        stop = schedule((done) => {
          let finished = false,
            requested = at;
          const vid = document.createElement('video');
          vid.muted = true;
          vid.preload = 'metadata';
          vid.playsInline = true;
          const timer = window.setTimeout(finish, 6000);
          function finish() {
            if (finished) return;
            finished = true;
            window.clearTimeout(timer);
            vid.onseeked = vid.onloadedmetadata = vid.onloadeddata = vid.onerror = null;
            vid.removeAttribute('src');
            vid.load();
            done();
          }
          function paint() {
            if (
              finished ||
              vid.seeking ||
              !vid.videoWidth ||
              vid.readyState < 2 ||
              Math.abs(vid.currentTime - requested) > 0.05
            )
              return;
            try {
              const scale = Math.min(1, 280 / vid.videoWidth, 200 / vid.videoHeight);
              canvas.width = Math.max(1, Math.round(vid.videoWidth * scale));
              canvas.height = Math.max(1, Math.round(vid.videoHeight * scale));
              const ctx = canvas.getContext('2d');
              if (ctx) {
                ctx.drawImage(vid, 0, 0, canvas.width, canvas.height);
                canvas.hidden = false;
              }
            } catch {
              /* Retain the existing poster on a decode failure. */
            }
            finish();
          }
          vid.onloadedmetadata = () => {
            requested = Math.max(0, Math.min(at, Number.isFinite(vid.duration) ? vid.duration - 0.04 : at));
            try {
              vid.currentTime = requested;
            } catch {
              finish();
            }
          };
          vid.onloadeddata = vid.onseeked = paint;
          vid.onerror = finish;
          vid.src = url;
          return finish;
        });
      },
      { rootMargin: '120px' }
    );
    observer.observe(canvas.parentElement!);
    return () => {
      observer.disconnect();
      stop?.();
    };
  }, [url, at]);
  return <canvas ref={target} aria-hidden="true" />;
}

type Props = {
  node?: CanvasFlowNode;
  clip: TimelineClipItem;
  offset?: number;
  samples?: number;
};
export const CutStill = memo(function CutStill({ node, clip, offset = 0, samples = 1 }: Props) {
  const url = node?.data.previewVideoUrl;
  const cover = node?.data.previewImageUrl || clip.thumb;
  const [bad, fail] = useState('');
  const poster = cover && cover !== bad ? cover : undefined;
  const count = url ? samples : 1;
  return (
    <span className="cut-stills" aria-hidden="true">
      {Array.from({ length: count }, (_, i) => {
        const point = (clip.startSec || 0) + offset + (i / count) * clip.durationSec;
        return (
          <span className="cut-still" key={i}>
            {poster ? (
              <img alt="" draggable={false} loading="lazy" src={poster} onError={() => fail(poster)} />
            ) : url ? (
              <Film size={15} />
            ) : (
              <ImageOff size={15} />
            )}
            {url && <VideoStill url={url} at={point} />}
          </span>
        );
      })}
    </span>
  );
});
